// 채팅 위젯 · 가상 쇼핑몰을 실제 Chrome으로(순서 B4 · 판정 표 W1 – W4 · V4 · V5 · V7 · S1 · S2)
// 출처 셋(README N16 — Chrome으로 잰 값): 서버 http://localhost:4332 · 쇼핑몰 A http://shop-a.localhost:4333 · B …:4334 · 목록 밖 C …:4335
// 기다림은 조건이 설 때까지 다시 봄(until.mjs) · 화면 글은 문구 파일 값으로 단언(T-144)
// 서버가 다시 뜨는 시험(T-49 · 준비 중)은 같은 포트로 서버를 바꾸므로 파일 끝에 둔다
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, describe, it } from "node:test"
import { COPY } from "../../src/copy.js"
import seedData from "../../src/server/seed-data.json" with { type: "json" }
import { startServer } from "../helpers/server.mjs"
import { startShops } from "../helpers/shop.mjs"
import { until } from "../helpers/until.mjs"
import { launch, openPage } from "./browser.mjs"
import { screenProblems } from "./render.mjs"

const PORT = 4332
const SERVER = `http://localhost:${PORT}`
const W = COPY.widget
const WA = seedData.widgets.a
const KEY_A = `scs:${WA}`
const SHOPS = [
  { key: /** @type {const} */ ("a"), port: 4333 },
  { key: /** @type {const} */ ("b"), port: 4334 },
  { key: /** @type {const} */ ("c"), port: 4335 },
]
const SHOP_ENV = {
  APP_ORIGIN: SERVER,
  SHOP_ORIGINS_A: "http://shop-a.localhost:4333",
  SHOP_ORIGINS_B: "http://shop-b.localhost:4334",
}

/** @type {Awaited<ReturnType<typeof startServer>>} */
let s
/** @type {Awaited<ReturnType<typeof startShops>>} */
let shops
/** @type {import("puppeteer").Browser} */
let browser
before(async () => {
  s = await startServer({ port: PORT, env: SHOP_ENV })
  await s.waitEvent("boot.api_open")
  shops = await startShops({ server: SERVER, shops: SHOPS })
  browser = await launch()
})
after(async () => {
  await browser?.close()
  await shops?.stop()
  await s?.stop()
})

/**
 * 새 쪽(쇼핑몰) — 콘솔 오류 · 쪽 오류를 모아 둠(위젯 프레임 것도 — 같은 쪽의 프레임)
 * @param {{ width?: number, height?: number, theme?: "light" | "dark", context?: import("puppeteer").BrowserContext | import("puppeteer").Browser }} [o]
 */
async function newPage(o = {}) {
  const page = await openPage(/** @type {any} */ (o.context ?? browser))
  /** @type {string[]} */
  const errors = []
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().startsWith("Failed to load resource"))
      errors.push(m.text())
  })
  page.on("pageerror", (e) => errors.push(String(e)))
  await page.setViewport({ width: o.width ?? 1280, height: o.height ?? 800 })
  await page.emulateMediaFeatures([
    { name: "prefers-color-scheme", value: o.theme ?? "light" },
  ])
  return { page, errors }
}

/** 쇼핑몰을 열고 위젯이 준비될 때까지(여는 단추가 켜짐) @param {import("puppeteer").Page} page @param {"a" | "b" | "c"} [key] */
async function openShop(page, key = "a") {
  await page.goto(`${shops.url[key]}/`)
  await until(() => page.$(".s-prod"), { what: "쇼핑몰 그림" })
  return widgetFrame(page)
}

/** 위젯 프레임(준비됨) @param {import("puppeteer").Page} page */
async function widgetFrame(page) {
  const frame = await until(
    async () => {
      const el = await page.$("iframe")
      const f = await el?.contentFrame()
      return f && (await f.$(".a-launch:not([disabled])").catch(() => null))
        ? f
        : null
    },
    { what: "위젯 준비" },
  )
  await settled(frame)
  return frame
}

/**
 * 위젯 크기가 맞춰질 때까지 — 바깥 iframe 크기 = 위젯이 원한 크기(바깥 화면 안으로 줄인 값) = 안쪽 창 크기
 * iframe은 다른 프로세스라 바깥이 크기를 바꾼 뒤 안쪽 레이아웃이 늦게 따라온다 — 그 사이에 누르거나 재면 옛 자리를 봄
 * (2026-12-24 CI: 연 직후 · 새로고침 직후 누른 클릭이 빗나감 — 크기 걸기를 늦춘 주입으로 재현)
 * @param {import("puppeteer").Frame} f
 */
async function settled(f) {
  const page = f.page()
  await until(
    async () => {
      const [fw, fh, vw, vh] = await page.$eval("iframe", (fr) => [
        Number(fr.width),
        Number(fr.height),
        document.documentElement.clientWidth,
        innerHeight,
      ])
      const [iw, ih, pw, ph] = await f.evaluate(() => {
        const st = document
          .querySelector(".a-widget")
          ?.getAttribute("data-state")
        const p = document
          .querySelector(`.a-probe[data-state='${st}']`)
          ?.getBoundingClientRect()
        return [
          innerWidth,
          innerHeight,
          Math.round(p?.width ?? -1),
          Math.round(p?.height ?? -1),
        ]
      })
      const [ww, wh] = pw > vw ? [vw, vh] : [pw, Math.min(ph, vh)]
      return fw === ww && fh === wh && iw === fw && ih === fh
    },
    { what: "위젯 크기 맞춤" },
  )
}

/**
 * 누른 자리 기록 — 안쪽 · 바깥 문서에 pointerdown을 받는 대로 적어 둠(실패하면 오류 글에 실어 클릭이 어디에 떨어졌는지 남김)
 * @param {import("puppeteer").Page | import("puppeteer").Frame} f
 */
const recordHits = (f) =>
  f.evaluate(() => {
    const w = /** @type {any} */ (window)
    w.__hits = []
    if (w.__hitsOn) return
    w.__hitsOn = true
    addEventListener(
      "pointerdown",
      (e) => {
        const t = /** @type {Element} */ (e.target)
        w.__hits.push(
          `${e.clientX},${e.clientY} ${t.tagName}.${t.getAttribute("class") ?? ""}`,
        )
      },
      { capture: true },
    )
  })

/**
 * 여는 단추를 눌러 상태를 바꿈 — 바뀌지 않으면 누른 자리 · 단추 · iframe 자리를 오류 글에
 * 누르기 전 두 조건: ① 크기 맞춤(settled — DOM) ② 입력 경로가 새 자리를 앎 — 단추 가운데로 마우스를 옮겨 안쪽이 받은
 * pointermove의 대상이 여는 단추일 때까지 다시 옮김. 브라우저는 마지막으로 그린 화면의 hit-test 자료로 iframe 안 좌표를 바꾸므로
 * DOM 크기가 맞아도 한동안 옛 iframe 원점으로 바꿀 수 있다(2026-12-24 CI 증거: 닫기 클릭이 안 56,56 = 단추 쪽 좌표 − 옛 112 iframe 원점에 떨어짐)
 * @param {import("puppeteer").Frame} f @param {"open" | "closed"} want
 */
async function pressLauncher(f, want) {
  const page = f.page()
  await settled(f)
  const box = await (await f.$(".a-launch"))?.boundingBox()
  assert.ok(box, "여는 단추 자리")
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await f.evaluate(() => {
    const w = /** @type {any} */ (window)
    w.__over = false
    if (w.__overOn) return
    w.__overOn = true
    addEventListener(
      "pointermove",
      (e) => {
        w.__over = !!(/** @type {Element} */ (e.target).closest(".a-launch"))
      },
      { capture: true },
    )
  })
  let nudge = 0
  await until(
    async () => {
      await page.mouse.move(x + (nudge++ % 2), y)
      return f.evaluate(() => /** @type {any} */ (window).__over === true)
    },
    { what: "마우스가 여는 단추에 닿음(입력 경로가 새 자리를 앎)" },
  )
  await recordHits(f)
  await recordHits(page)
  await page.mouse.click(x, y)
  try {
    await until(() => f.$(`.a-widget[data-state='${want}']`), {
      what: want === "open" ? "위젯 열림" : "닫힘",
    })
  } catch (e) {
    const inner = await f.evaluate(() => {
      const r = document.querySelector(".a-launch")?.getBoundingClientRect()
      const w = document.querySelector(".a-widget")
      return {
        hits: /** @type {any} */ (window).__hits,
        launch: r && [r.x, r.y, r.width, r.height].map(Math.round).join(","),
        size: `${innerWidth}×${innerHeight}`,
        state: w?.getAttribute("data-state"),
        fit: w?.getAttribute("data-fit"),
      }
    })
    const outer = await page.evaluate(() => {
      const r = document.querySelector("iframe")?.getBoundingClientRect()
      return {
        hits: /** @type {any} */ (window).__hits,
        frame: r && [r.x, r.y, r.width, r.height].map(Math.round).join(","),
      }
    })
    throw new Error(
      `${/** @type {Error} */ (e).message} — 안 ${JSON.stringify(inner)} · 바깥 ${JSON.stringify(outer)}`,
      { cause: e },
    )
  }
  await settled(f)
}

/** 위젯 열기(단추 — 크기가 맞춰진 뒤 누름) @param {import("puppeteer").Frame} f */
async function openWidget(f) {
  await settled(f)
  await pressLauncher(f, "open")
}

/** 위젯 닫기(단추 — 크기가 맞춰진 뒤 누름) @param {import("puppeteer").Frame} f */
async function closeWidget(f) {
  await settled(f)
  await pressLauncher(f, "closed")
}

/** 입력 칸에 쓰고 Enter @param {import("puppeteer").Frame} f @param {string} text */
async function send(f, text) {
  await f.focus("textarea")
  await f.type("textarea", text)
  await f.page().keyboard.press("Enter")
}

/** 메시지 줄의 글 @param {import("puppeteer").Frame} f */
const bubbles = (f) =>
  f.$$eval(".a-msgs .s-msg:not([data-pending]) .s-bub", (es) =>
    es.map((e) => /** @type {HTMLElement} */ (e).innerText.trim()),
  )

/** 그 글이 서버 메시지로 붙을 때까지 @param {import("puppeteer").Frame} f @param {string} text */
const seen = (f, text) =>
  until(async () => (await bubbles(f)).includes(text), {
    what: `메시지 「${text.slice(0, 20)}」`,
  })

/** 위젯 저장소의 토큰 · 대화 @param {import("puppeteer").Frame} f @returns {Promise<{ token: string, conversationId: string }>} */
const authOf = (f) =>
  until(
    () =>
      f.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "null"), KEY_A),
    { what: "저장소 토큰" },
  )

/** 상담원 답(인박스 API) @param {string} conversationId @param {string} body */
async function agentReply(conversationId, body) {
  const login = await fetch(`${SERVER}/api/session`, {
    method: "POST",
    headers: { origin: SERVER, "content-type": "application/json" },
    body: JSON.stringify({ account: "agent-a" }),
  })
  const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0]
  const r = await fetch(
    `${SERVER}/api/inbox/conversations/${conversationId}/messages`,
    {
      method: "POST",
      headers: { origin: SERVER, "content-type": "application/json", cookie },
      body: JSON.stringify({ body, clientId: crypto.randomUUID() }),
    },
  )
  assert.equal(r.status, 201)
}

/** iframe 크기 @param {import("puppeteer").Page} page */
const frameSize = (page) =>
  page.$eval("iframe", (f) => [Number(f.width), Number(f.height)])

describe("제3자 쿠키를 막은 Chrome — 새로고침 · 저장소 지워짐(T-46 – T-48)", () => {
  it("T-46 T-47 T-48 막은 Chrome에서 보내고 받음 · 새로고침 · 새 쪽 → 같은 대화 · 저장소가 지워져도 되찾기 쿠키로 같은 대화", async () => {
    const blocked = await launch({ blockThirdPartyCookies: true })
    try {
      const { page, errors } = await newPage({ context: blocked })
      let f = await openShop(page)
      await openWidget(f)
      await send(f, "막은 Chrome에서 보냅니다")
      await seen(f, "막은 Chrome에서 보냅니다")
      const first = await authOf(f)
      await agentReply(first.conversationId, "막은 Chrome 답입니다")
      await seen(f, "막은 Chrome 답입니다")

      // T-47 새로고침 → 같은 대화(저장소의 토큰 · 스트림 스냅샷)
      await page.reload()
      f = await widgetFrame(page)
      await openWidget(f)
      await seen(f, "막은 Chrome 답입니다")
      assert.equal((await authOf(f)).conversationId, first.conversationId)

      // T-48 저장소가 지워짐(사파리 앱을 껐다 켬 꼴) → 열면 되찾기 쿠키로 같은 대화 · 새 토큰
      await f.evaluate(() => localStorage.clear())
      await page.close()
      const again = await newPage({ context: blocked })
      f = await openShop(again.page)
      await openWidget(f)
      await seen(f, "막은 Chrome 답입니다")
      const back = await authOf(f)
      assert.equal(back.conversationId, first.conversationId)
      assert.notEqual(back.token, first.token)
      assert.deepEqual([...errors, ...again.errors], [])
    } finally {
      await blocked.close()
    }
  })
})

describe("붙기 · 격리 · 메시지(T-30 – T-37)", () => {
  it("T-30 T-143 쇼핑몰 A 스크립트 한 줄 → iframe · 보내기 · 상담원 답이 바로 · 데모 표시 · 닫고 다시 열기", async () => {
    const { page, errors } = await newPage()
    const f = await openShop(page)
    assert.ok(
      (await page.$eval("body", (b) => b.innerText)).includes(COPY.shop.band),
    )
    const [w0, h0] = await frameSize(page)
    await openWidget(f)
    const [w1, h1] = await frameSize(page)
    assert.ok(w1 > w0 && h1 > h0, `열면 커짐 ${w0}×${h0} → ${w1}×${h1}`)
    const win = await f.$eval(
      ".a-win",
      (e) => /** @type {HTMLElement} */ (e).innerText,
    )
    assert.ok(win.includes(COPY.tenants.a))
    assert.ok(win.includes(COPY.demo.badge))
    assert.ok(win.includes(W.greeting), "첫 방문 안내")
    await send(f, "니트가 언제 오나요?")
    await seen(f, "니트가 언제 오나요?")
    assert.equal(
      await f.$eval(".s-empty", (e) => /** @type {HTMLElement} */ (e).hidden),
      true,
    )
    const { conversationId } = await authOf(f)
    await agentReply(conversationId, "내일 도착합니다")
    await seen(f, "내일 도착합니다")
    await closeWidget(f)
    await until(async () => (await frameSize(page))[0] === w0, {
      what: "닫힌 크기",
    })
    // 열자마자(바깥이 iframe 크기를 바꾸기 전 — 같은 작업 안에서는 끼어들 수 없음) 여는 단추가 숨지 않음
    // 닫힘 폭을 「바깥 화면이 좁음」으로 잘못 보면 화면 전체 꼴이 되어 단추가 사라졌다 나타남(2026-12-24 CI에서 찾음)
    const shownAtOpen = await f.evaluate(() => {
      const b = /** @type {HTMLElement} */ (document.querySelector(".a-launch"))
      b.click()
      return [
        document.querySelector(".a-widget")?.getAttribute("data-state"),
        getComputedStyle(b).display,
      ]
    })
    assert.equal(shownAtOpen[0], "open")
    assert.notEqual(shownAtOpen[1], "none", "연 직후 여는 단추")
    await settled(f)
    await seen(f, "내일 도착합니다")
    assert.deepEqual(errors, [])
  })

  it("T-31 T-32 바깥 CSS · 스크립트가 iframe 안에 닿지 못함 · iframe은 바깥 DOM · 최상위 이동 · 팝업을 못 함", async () => {
    const { page } = await newPage()
    const f = await openShop(page)
    // 바깥: 모든 단추를 숨기는 스타일 · iframe 문서에 손대기
    const outer = await page.evaluate(() => {
      const sheet = new CSSStyleSheet()
      sheet.replaceSync(
        "button, main, section { display: none !important; visibility: hidden !important }",
      )
      document.adoptedStyleSheets = [sheet]
      const fr = /** @type {HTMLIFrameElement} */ (
        document.querySelector("iframe")
      )
      let reach
      try {
        reach = String(/** @type {any} */ (fr.contentWindow)?.document?.body)
      } catch {
        reach = "blocked"
      }
      return { doc: fr.contentDocument === null, reach }
    })
    assert.deepEqual(outer, { doc: true, reach: "blocked" })
    const launcher = await f.$eval(".a-launch", (e) => {
      const st = getComputedStyle(e)
      return [st.display, st.visibility]
    })
    assert.deepEqual(launcher, ["grid", "visible"])

    // 안: 바깥 DOM · 최상위 이동 · 팝업
    const before = page.url()
    const inner = await f.evaluate(() => {
      const out = { dom: "", top: "", popup: "" }
      try {
        out.dom = String(window.parent.document.title)
      } catch {
        out.dom = "blocked"
      }
      try {
        window.top?.location.assign("http://evil.test/")
        out.top = "tried"
      } catch {
        out.top = "blocked"
      }
      out.popup =
        window.open("http://evil.test/") === null ? "blocked" : "opened"
      return out
    })
    assert.equal(inner.dom, "blocked")
    assert.equal(inner.popup, "blocked")
    // 이동을 시도했어도(막혔거나 오류) 쇼핑몰 쪽 주소는 그대로 · 위젯도 그대로
    await until(async () => (await f.$(".a-launch")) !== null, {
      what: "위젯 그대로",
    })
    assert.equal(page.url(), before)
    assert.equal(
      (await browser.pages()).filter((p) => p.url().includes("evil.test"))
        .length,
      0,
    )
  })

  it("T-33 T-34 T-35 T-36 위젯: 출처 · 보낸 창 · 꼴이 틀린 메시지는 버리고 · 허용 안 한 동작은 없음 · 보내는 쪽 출처는 정확(`*` 없음)", async () => {
    const { page } = await newPage()
    const f = await openShop(page)
    const outerOrigin = shops.url.a
    /** 위젯 문서에 합성 메시지를 보내고 열렸는지 @param {unknown} data @param {string} origin @param {"parent" | "self"} source */
    const opens = (data, origin, source) =>
      f.evaluate(
        (d, o, src) => {
          // 열려 있으면 먼저 닫음(단추)
          if (
            document.querySelector(".a-widget")?.getAttribute("data-state") ===
            "open"
          )
            /** @type {HTMLElement} */ (
              document.querySelector(".a-launch")
            ).click()
          window.dispatchEvent(
            new MessageEvent("message", {
              data: d,
              origin: o,
              source: src === "parent" ? window.parent : window,
            }),
          )
          return document.querySelector(".a-widget")?.getAttribute("data-state")
        },
        /** @type {any} */ (data),
        origin,
        source,
      )
    const open = { v: 1, type: "scs:open" }
    assert.equal(
      await opens(open, "http://shop-b.localhost:4334", "parent"),
      "closed",
      "T-33 다른 출처",
    )
    assert.equal(
      await opens(open, SERVER, "parent"),
      "closed",
      "T-33 서버 출처",
    )
    assert.equal(
      await opens(open, outerOrigin, "self"),
      "closed",
      "T-34 다른 창",
    )
    for (const bad of [
      { v: 2, type: "scs:open" },
      { v: 1, type: "scs:open", x: 1 },
      { type: "scs:open" },
      ["scs:open"],
      "scs:open",
      { v: 1, type: "scs:token" },
      { v: 1, type: "scs:widget", widget: "w_b3n6p9r1" },
      { v: 1, type: "scs:navigate", url: "http://evil.test/" },
    ])
      assert.equal(
        await opens(bad, outerOrigin, "parent"),
        "closed",
        `T-35 T-36 ${JSON.stringify(bad)}`,
      )
    // 대조: 맞는 메시지는 열림
    assert.equal(
      await opens(open, outerOrigin, "parent"),
      "open",
      "맞는 메시지",
    )

    // 실제 바깥 → iframe(postMessage) — 맞는 것만 듣고 · 위젯이 바깥으로 보내는 메시지는 표의 종류 · 칸만 · 토큰 없음
    await page.evaluate(() => {
      const got = /** @type {any[]} */ ([])
      ;/** @type {any} */ (window).__got = got
      window.addEventListener("message", (e) =>
        got.push({ origin: e.origin, data: e.data }),
      )
    })
    await closeWidget(f)
    await page.evaluate((server) => {
      const fr = /** @type {HTMLIFrameElement} */ (
        document.querySelector("iframe")
      )
      fr.contentWindow?.postMessage(
        { v: 1, type: "scs:open", extra: true },
        server,
      )
      fr.contentWindow?.postMessage({ v: 1, type: "scs:open" }, server)
    }, SERVER)
    await until(() => f.$(".a-widget[data-state='open']"), {
      what: "바깥 메시지로 열림",
    })
    await settled(f)
    const got = /** @type {any[]} */ (
      await until(
        () =>
          page.evaluate(
            () =>
              /** @type {any} */ (window).__got.length &&
              /** @type {any} */ (window).__got,
          ),
        {
          what: "위젯이 보낸 메시지",
        },
      )
    )
    const { token } = await authOf(f).catch(() => ({ token: "" }))
    for (const m of got) {
      assert.equal(m.origin, SERVER)
      assert.ok(
        ["scs:resize", "scs:unread", "scs:ready"].includes(m.data.type),
        JSON.stringify(m),
      )
      if (token) assert.ok(!JSON.stringify(m.data).includes(token))
    }

    // T-36 보내는 쪽 출처 — 위젯이 postMessage에 적는 받는 쪽 출처를 기록(parent는 [Replaceable]이라 바꿔 끼울 수 있음)
    const targets = await f.evaluate(async () => {
      const real = window.parent
      const seen = /** @type {string[]} */ ([])
      Object.defineProperty(window, "parent", {
        configurable: true,
        value: {
          postMessage: (/** @type {any} */ m, /** @type {any} */ o) => {
            seen.push(typeof o === "string" ? o : JSON.stringify(o))
            real.postMessage(m, o)
          },
        },
      })
      const b = /** @type {HTMLButtonElement} */ (
        document.querySelector(".a-launch")
      )
      b.click()
      b.click()
      return seen
    })
    await settled(f)
    assert.ok(targets.length >= 2, JSON.stringify(targets))
    assert.deepEqual([...new Set(targets)], [outerOrigin])

    // embed.js 쪽: 서버 출처 · 끼운 iframe의 창 · 표의 꼴이 아니면 크기를 바꾸지 않음
    // 폭이 거쳐 간 값을 모두 기록(MutationObserver · oldValue — 콜백은 같은 작업 안의 변화를 묶어 알리므로 지금 값만 읽으면 중간 값을 놓침)
    // 틀린 메시지를 늦게 반영해도 잡히게, 대조(맞는 메시지)가 반영될 때까지 다시 봄
    const size = await frameSize(page)
    await page.evaluate((server) => {
      const fr = /** @type {HTMLIFrameElement} */ (
        document.querySelector("iframe")
      )
      const widths = /** @type {string[]} */ ([])
      ;/** @type {any} */ (window).__widths = widths
      new MutationObserver((recs) => {
        for (const r of recs) widths.push(r.oldValue ?? "")
        widths.push(fr.width)
      }).observe(fr, { attributeFilter: ["width"], attributeOldValue: true })
      const big = {
        v: 1,
        type: "scs:resize",
        state: "open",
        width: 30,
        height: 30,
      }
      /** @param {unknown} data @param {string} origin @param {any} source */
      const fire = (data, origin, source) =>
        window.dispatchEvent(
          new MessageEvent("message", { data, origin, source }),
        )
      fire({ ...big, width: 31 }, "http://evil.test", fr.contentWindow)
      fire({ ...big, width: 32 }, server, window)
      fire({ ...big, width: 4001 }, server, fr.contentWindow)
      fire({ ...big, width: 33, extra: 1 }, server, fr.contentWindow)
      fire({ ...big, width: 34, v: 2 }, server, fr.contentWindow)
      fire({ ...big, width: 1.5 }, server, fr.contentWindow)
      fire(big, server, fr.contentWindow)
    }, SERVER)
    const widths = await until(
      () =>
        page.evaluate(() => {
          const v = /** @type {string[]} */ (
            /** @type {any} */ (window).__widths
          )
          return v.includes("30") ? v : null
        }),
      { what: "대조: 맞는 메시지로 폭 30" },
    )
    assert.deepEqual(
      [...new Set(widths)].sort(),
      [String(size[0]), "30"].sort(),
      "틀린 메시지로 바뀜",
    )
    assert.equal(await frameSize(page).then((v) => v.join("×")), "30×30")
    assert.ok(size[0] > 30)
  })

  it("T-37 E20 허용 목록 밖 쇼핑몰(C)에 끼움 → 위젯 문서가 뜨지 않고 · 10초 안에 iframe을 뗌", async () => {
    const { page } = await newPage()
    await page.goto(`${shops.url.c}/`)
    await until(() => page.$(".s-prod"), { what: "쇼핑몰 C 그림" })
    const sizes = await page
      .$eval("iframe", (f) => [f.width, f.height])
      .catch(() => null)
    if (sizes) assert.deepEqual(sizes, ["0", "0"], "준비 전에는 크기 0")
    await until(async () => (await page.$("iframe")) === null, {
      what: "iframe 뗌",
      timeoutMs: 15_000,
    })
  })
})

describe("상태 · 모양(T-140 – T-145 · SC-8 – SC-10)", () => {
  it("T-141 SC-8 로딩: 바깥 출처를 확인하지 못한 위젯 문서는 여는 단추가 꺼진 채(scs:ready 없음) — 최상위 · 조각이 실제 부모와 다른 iframe", async () => {
    // 단추는 셸을 그린 같은 작업 안에서 켜지므로(widget.js main) .a-launch가 보이면 판정이 끝난 뒤
    /** @param {import("puppeteer").Page | import("puppeteer").Frame} f */
    const launcherOff = async (f) => {
      await until(() => f.$(".a-launch"), { what: "단추" })
      return f.$eval(
        ".a-launch",
        (b) => /** @type {HTMLButtonElement} */ (b).disabled,
      )
    }
    const { page } = await newPage()
    await page.goto(`${SERVER}/w/${WA}`)
    assert.equal(await launcherOff(page), true, "최상위")

    // 쇼핑몰 A 안에 끼운 위젯 문서의 조각을 B(허용 목록 안 · 부모 아님) · C(목록 밖)로 — ancestorOrigins와 다름
    const { page: shop } = await newPage()
    await shop.goto(`${shops.url.a}/`)
    for (const o of [shops.url.b, shops.url.c]) {
      const src = `${SERVER}/w/${WA}#o=${encodeURIComponent(o)}`
      await shop.evaluate((u) => {
        const f = document.createElement("iframe")
        f.src = u
        document.body.append(f)
      }, src)
      const f = await until(() => shop.frames().find((x) => x.url() === src), {
        what: `조각 ${o}`,
      })
      assert.equal(await launcherOff(f), true, `조각 ${o}`)
    }

    // 서버 머리글(frame-ancestors)이 빠졌다고 치고(가로채어 CSP를 뗌) 목록 밖 C에 끼움 — 위젯 스스로 멈춤(README N29 · 다층 방어)
    // ① embed가 넣은 #o=C: ancestorOrigins와 같으나 허용 목록 밖 ② #o=A로 속임: 허용 목록 안이나 ancestorOrigins(C)와 다름
    const { page: c } = await newPage()
    await c.setRequestInterception(true)
    c.on("request", async (req) => {
      if (!req.url().startsWith(`${SERVER}/w/`)) return req.continue()
      const r = await fetch(req.url())
      req.respond({
        status: r.status,
        contentType: r.headers.get("content-type") ?? "",
        body: await r.text(),
      })
    })
    await c.goto(`${shops.url.c}/`)
    const fromEmbed = await until(
      () => c.frames().find((x) => x.url().startsWith(`${SERVER}/w/`)),
      { what: "C의 위젯 문서" },
    )
    assert.equal(await launcherOff(fromEmbed), true, "C · 조각 C")
    const spoof = `${SERVER}/w/${WA}#o=${encodeURIComponent(shops.url.a)}`
    await c.evaluate((u) => {
      const f = document.createElement("iframe")
      f.src = u
      document.body.append(f)
    }, spoof)
    const f = await until(() => c.frames().find((x) => x.url() === spoof), {
      what: "속인 조각",
    })
    assert.equal(await launcherOff(f), true, "C · 조각 A")
  })

  it("T-52 E33 저장소가 막힌 위젯 → 「새로고침하면 이 대화로 돌아오지 못합니다」 · 보내기는 됨", async () => {
    const ctx = await browser.createBrowserContext()
    try {
      const { page, errors } = await newPage({ context: ctx })
      await page.evaluateOnNewDocument(() => {
        if (!location.pathname.startsWith("/w/")) return
        Object.defineProperty(window, "localStorage", {
          get() {
            throw new DOMException("막힘", "SecurityError")
          },
        })
      })
      const f = await openShop(page)
      await openWidget(f)
      await until(
        async () =>
          (
            await f.$eval(
              ".a-win",
              (e) => /** @type {HTMLElement} */ (e).innerText,
            )
          ).includes(W.storageBlocked),
        { what: "저장소 막힘 띠" },
      )
      await send(f, "저장소 없이 보냅니다")
      await seen(f, "저장소 없이 보냅니다")
      assert.deepEqual(errors, [])
    } finally {
      await ctx.close()
    }
  })

  it("T-141 SC-8.1 거절: 빈도 한도 → 그 글 옆 「잠시 뒤 다시 보내 주십시오」 · 「다시 보내기」", async () => {
    const ctx = await browser.createBrowserContext()
    try {
      const { page } = await newPage({ context: ctx })
      const f = await openShop(page)
      await openWidget(f)
      await send(f, "한도 전 글")
      await seen(f, "한도 전 글")
      const { token, conversationId } = await authOf(f)
      // 남은 몫을 브라우저 밖에서 다 씀(같은 토큰)
      for (;;) {
        const r = await fetch(
          `${SERVER}/api/w/conversations/${conversationId}/messages`,
          {
            method: "POST",
            headers: {
              origin: SERVER,
              "content-type": "application/json",
              authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              body: "채움",
              clientId: crypto.randomUUID(),
            }),
          },
        )
        if (r.status === 429) break
        assert.equal(r.status, 201)
      }
      await send(f, "한도 뒤 글")
      const foot = await until(
        () =>
          f
            .$eval(
              ".s-msg[data-st='fail'] .s-mf",
              (e) => /** @type {HTMLElement} */ (e).innerText,
            )
            .catch(() => ""),
        { what: "실패 줄" },
      )
      assert.ok(foot.includes(W.rateLimited.replace(" · ", "").trim()), foot)
      assert.ok(foot.includes(W.resend))
      assert.ok(await f.$(".s-msg[data-st='fail'] .s-mf button"))
    } finally {
      await ctx.close()
    }
  })

  it("T-140 T-143 쇼핑몰 A · B 세 폭 × 밝음/어두움 + 위젯 닫힘 — 가로 스크롤 0 · axe 0 · 모양 검사 0 · 데모 표시", async () => {
    for (const key of /** @type {const} */ (["a", "b"]))
      for (const width of [360, 768, 1280])
        for (const theme of /** @type {const} */ (["light", "dark"])) {
          const { page, errors } = await newPage({ width, theme })
          const f = await openShop(page, key)
          const name = `${key} ${width} ${theme}`
          assert.deepEqual(await screenProblems(page), [], `쇼핑몰 ${name}`)
          assert.deepEqual(await screenProblems(f), [], `위젯 닫힘 ${name}`)
          const body = await page.$eval("body", (b) => b.innerText)
          assert.ok(body.includes(COPY.shop.band), name)
          assert.ok(body.includes(COPY.tenants[key]), name)
          assert.deepEqual(errors, [], name)
          await page.close()
        }
  })

  it("T-140 T-145 위젯 창(1280) · 화면 전체(360) × 밝음/어두움 — 빈 안내 · 긴 글 · 긴 낱말에서 넘침 · axe · 모양 문제 0", async () => {
    const ctx = await browser.createBrowserContext()
    try {
      for (const [width, height, fit] of /** @type {const} */ ([
        [1280, 800, "window"],
        [360, 740, "full"],
      ]))
        for (const theme of /** @type {const} */ (["light", "dark"])) {
          const { page, errors } = await newPage({
            width,
            height,
            theme,
            context: ctx,
          })
          const f = await openShop(page)
          await openWidget(f)
          const name = `${width} ${theme}`
          await until(() => f.$(`.a-widget[data-fit='${fit}']`), {
            what: `맞춤 ${fit}`,
          })
          const [fw, fh] = await frameSize(page)
          if (fit === "full") assert.deepEqual([fw, fh], [width, height], name)
          else assert.ok(fw < width && fh <= height, `${name} ${fw}×${fh}`)
          assert.deepEqual(await screenProblems(f), [], `위젯 ${name}`)
          assert.deepEqual(
            await screenProblems(page),
            [],
            `쇼핑몰 + 위젯 ${name}`,
          )
          assert.deepEqual(errors, [], name)
          await page.close()
        }
      // 긴 글 · 긴 낱말(같은 대화 · 창과 화면 전체)
      const { page } = await newPage({ context: ctx })
      let f = await openShop(page)
      await openWidget(f)
      const long = `${"주문한 니트가 아직 오지 않아 문의드립니다. ".repeat(20)}${"가".repeat(120)}`
      await send(f, long)
      await seen(f, long.trim())
      assert.deepEqual(await screenProblems(f), [], "긴 글 1280")
      await page.setViewport({ width: 360, height: 740 })
      await page.reload()
      f = await widgetFrame(page)
      await openWidget(f)
      await seen(f, long.trim())
      assert.deepEqual(await screenProblems(f), [], "긴 글 360")
    } finally {
      await ctx.close()
    }
  })

  it("T-142 키보드만: 쇼핑몰에서 Tab → 여는 단추 → Enter로 열기 → 입력 칸 → Enter로 보내기 → Esc로 닫으면 여는 단추로 초점 · 초점 표시", async () => {
    const ctx = await browser.createBrowserContext()
    try {
      const { page } = await newPage({ context: ctx })
      const f = await openShop(page)
      const onLauncher = () =>
        f.evaluate(
          () =>
            document.hasFocus() &&
            document.activeElement?.classList.contains("a-launch"),
        )
      await until(
        async () => {
          if (await onLauncher()) return true
          await page.keyboard.press("Tab")
          return false
        },
        { what: "Tab으로 여는 단추" },
      )
      const ring = await f.$eval(
        ".a-launch",
        (e) => getComputedStyle(e).outlineStyle,
      )
      assert.notEqual(ring, "none", "초점 표시")
      await page.keyboard.press("Enter")
      await until(() => f.$(".a-widget[data-state='open']"), {
        what: "Enter로 열림",
      })
      await settled(f)
      await until(
        () => f.evaluate(() => document.activeElement?.tagName === "TEXTAREA"),
        {
          what: "입력 칸 초점",
        },
      )
      await page.keyboard.type("키보드로 보냅니다")
      await page.keyboard.press("Enter")
      await seen(f, "키보드로 보냅니다")
      await page.keyboard.press("Escape")
      await until(() => f.$(".a-widget[data-state='closed']"), {
        what: "Esc로 닫힘",
      })
      assert.equal(await onLauncher(), true, "닫으면 여는 단추로")
    } finally {
      await ctx.close()
    }
  })
})

describe("서버가 다시 뜸(T-49 · SC-8.2 준비 중 — 서버를 바꾸므로 마지막)", () => {
  it("T-49 T-141 준비 중(503) 띠 → 다시 뜬 서버가 토큰을 모름 → 되찾기 실패 → 「대화가 복구되지 않았습니다」 · 쓰던 글 남음 → 「새 대화로 보내기」 = 새 대화", async () => {
    const { page, errors } = await newPage()
    const f = await openShop(page)
    await openWidget(f)
    await send(f, "다시 뜨기 전 글")
    await seen(f, "다시 뜨기 전 글")
    const before = await authOf(f)

    // 서버를 같은 포트 · 새 DB로 다시 띄우되 채우기에서 머물게(준비 중 503)
    const dir = mkdtempSync(join(tmpdir(), "scs-hold-"))
    const hold = join(dir, "go")
    await s.stop()
    s = await startServer({
      port: PORT,
      env: { ...SHOP_ENV, SCS_FAULT_FILL: `hold:${hold}` },
    })
    try {
      await s.waitEvent("boot.listen")
      await send(f, "준비 중에 쓴 글")
      await until(
        async () =>
          (
            await f.$eval(
              ".a-win",
              (e) => /** @type {HTMLElement} */ (e).innerText,
            )
          ).includes(W.notReady),
        { what: "준비 중 띠" },
      )
      await until(() => f.$(".s-msg[data-st='fail']"), {
        what: "보내지 못함 줄",
      })
      writeFileSync(hold, "")
      await s.waitEvent("boot.api_open")
      // 다시 붙음 → 모르는 토큰 → 되찾기 404 → 복구 안 됨 · 보내지 못한 글은 입력 칸으로
      await until(
        async () =>
          (
            await f.$eval(
              ".a-win",
              (e) => /** @type {HTMLElement} */ (e).innerText,
            )
          ).includes(W.lost),
        { what: "복구 안 됨 안내", timeoutMs: 20_000 },
      )
      assert.equal(
        await f.$eval(
          "textarea",
          (t) => /** @type {HTMLTextAreaElement} */ (t).value,
        ),
        "준비 중에 쓴 글",
      )
      assert.equal(await f.$(".s-msg[data-st='fail']"), null)
      const again = await until(
        () => f.$(".a-slot .s-banner button:not([disabled])"),
        { what: "새 대화로 보내기" },
      )
      assert.ok(
        (
          await again.evaluate((b) => /** @type {HTMLElement} */ (b).innerText)
        ).includes(W.newConversation),
      )
      await again.click()
      await seen(f, "준비 중에 쓴 글")
      const after = await authOf(f)
      assert.notEqual(after.conversationId, before.conversationId)
      assert.notEqual(after.token, before.token)
      assert.equal(
        (
          await f.$eval(
            ".a-win",
            (e) => /** @type {HTMLElement} */ (e).innerText,
          )
        ).includes(W.lost),
        false,
      )
      assert.deepEqual(errors, [])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
