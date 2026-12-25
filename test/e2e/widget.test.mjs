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
import { PING_MS } from "../../src/server/stream.js"
import seedData from "../../src/server/seed-data.json" with { type: "json" }
import { startServer } from "../helpers/server.mjs"
import { startShops } from "../helpers/shop.mjs"
import { startSleepProxy } from "../helpers/sleep-proxy.mjs"
import { openSse } from "../helpers/sse.mjs"
import { until } from "../helpers/until.mjs"
import { caseBudget } from "./budget.mjs"
import { fontsReady, launch, openPage, pathOf, visit } from "./browser.mjs"
import { screenProblems } from "./render.mjs"

const PORT = 4332
/** 잠듦 앞단 뒤의 실제 서버(T-115 — 앞단이 PORT를 받음) */
const SLEEP_BACKEND_PORT = 4346
const SERVER = `http://localhost:${PORT}`
const W = COPY.widget
/** 상태 그림 경우 — 시험 한도가 경우 수를 따라감(caseBudget · C-037 꼴 63) */
const SHOP_KEYS = /** @type {const} */ (["a", "b"])
const WIDTHS = [360, 768, 1280]
const THEMES = /** @type {const} */ (["light", "dark"])
/** 위젯 창(1280 — 떠 있는 창) · 화면 전체(360) */
const FITS = /** @type {const} */ ([
  [1280, 800, "window"],
  [360, 740, "full"],
])
const WA = seedData.widgets.a
const KEY_A = `scs:${WA}`
const SHOPS = [
  { key: /** @type {const} */ ("a"), port: 4333 },
  { key: /** @type {const} */ ("b"), port: 4334 },
  { key: /** @type {const} */ ("c"), port: 4335 },
]
/** 끊기 손잡이 파일(SCS_FAULT_STREAM_DROP — 생기면 서버가 열린 스트림을 모두 끊음 · 순서 B5) */
const DROP_DIR = mkdtempSync(join(tmpdir(), "scs-drop-"))
const DROP = join(DROP_DIR, "drop")
/** 스냅샷 붙잡기 파일(SCS_FAULT_SNAPSHOT_GATE — 있는 동안 스냅샷 읽기 트랜잭션 안에서 멈춤 · T-110 앞단 묶음만) */
const SNAPSHOT_GATE = join(DROP_DIR, "snapshot-gate")
const SHOP_ENV = {
  APP_ORIGIN: SERVER,
  SHOP_ORIGINS_A: "http://shop-a.localhost:4333",
  SHOP_ORIGINS_B: "http://shop-b.localhost:4334",
  SCS_FAULT_STREAM_DROP: `hold:${DROP}`,
  // 다시 붙기 간격 × 0.05 — 「연결하지 못했습니다」(약 1분)를 몇 초로
  STREAM_RETRY_SCALE: "0.05",
  // 새 대화 · 되찾기 빈도 한도(IP마다 1분 10번)를 넉넉히 — 이 파일은 같은 IP로 새 대화를 많이 열어, 빨리 도는 CI에서는 한 1분 창에 몰려 429가 남(2026-12-25 CI · 결정 D-043). 한도 동작은 서버 시험 T-57이 기본값으로 봄
  SCS_WIDGET_OPEN_LIMIT: "1000",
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
  rmSync(DROP_DIR, { recursive: true, force: true })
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
  await visit(page, `${shops.url[key]}/`)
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

/** 창 글 @param {import("puppeteer").Frame} f */
const winText = (f) =>
  f.$eval(".a-win", (e) => /** @type {HTMLElement} */ (e).innerText)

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
    await visit(page, `${shops.url.c}/`)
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
    await visit(page, `${SERVER}/w/${WA}`)
    assert.equal(await launcherOff(page), true, "최상위")

    // 쇼핑몰 A 안에 끼운 위젯 문서의 조각을 B(허용 목록 안 · 부모 아님) · C(목록 밖)로 — ancestorOrigins와 다름
    const { page: shop } = await newPage()
    await visit(shop, `${shops.url.a}/`)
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
      const u = new URL(req.url())
      if (u.origin !== SERVER || !u.pathname.startsWith("/w/"))
        return req.continue()
      const r = await fetch(req.url())
      req.respond({
        status: r.status,
        contentType: r.headers.get("content-type") ?? "",
        body: await r.text(),
      })
    })
    await visit(c, `${shops.url.c}/`)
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

  it(
    "T-140 T-143 쇼핑몰 A · B 세 폭 × 밝음/어두움 + 위젯 닫힘 — 가로 스크롤 0 · axe 0 · 모양 검사 0 · 데모 표시",
    caseBudget(SHOP_KEYS.length * WIDTHS.length * THEMES.length),
    async () => {
      for (const key of SHOP_KEYS)
        for (const width of WIDTHS)
          for (const theme of THEMES) {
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
    },
  )

  it(
    "T-140 T-145 위젯 창(1280) · 화면 전체(360) × 밝음/어두움 — 빈 안내 · 긴 글 · 긴 낱말에서 넘침 · axe · 모양 문제 0",
    caseBudget(FITS.length * THEMES.length),
    async () => {
      const ctx = await browser.createBrowserContext()
      try {
        for (const [width, height, fit] of FITS)
          for (const theme of THEMES) {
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
            if (fit === "full")
              assert.deepEqual([fw, fh], [width, height], name)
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
    },
  )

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

describe("다시 붙기 · 이어 받기(순서 B5 — T-62 · T-64 · T-78 · T-80 · SC-8.2)", () => {
  /** 이 글의 말풍선 수 @param {import("puppeteer").Frame} f @param {string} text */
  const bubbleCount = async (f, text) =>
    (await bubbles(f)).filter((b) => b === text).length

  it("T-78 T-61 스트림이 끊기면 늘려 가는 간격으로 Authorization · Last-Event-ID를 싣고 다시 붙음 · 끊긴 뒤 답이 한 번 · 스냅샷으로 다시 그리지 않음", async () => {
    const { page, errors } = await newPage()
    /** @type {{ last: string | null, auth: boolean }[]} */
    const asks = []
    page.on("request", (r) => {
      if (pathOf(r.url()) === "/api/w/stream")
        asks.push({
          last: r.headers()["last-event-id"] ?? null,
          auth: (r.headers().authorization ?? "").startsWith("Bearer "),
        })
    })
    const f = await openShop(page)
    await openWidget(f)
    await send(f, "T78 첫 글")
    await seen(f, "T78 첫 글")
    const { conversationId } = await authOf(f)
    await agentReply(conversationId, "T78 답 하나")
    await seen(f, "T78 답 하나")
    // 그린 줄에 표지 — 스냅샷이 오면 줄을 통째로 다시 그려 표지가 사라짐
    const marked = await f.$$eval(".s-msg", (rows) => {
      for (const r of rows) r.setAttribute("data-t78", "")
      return rows.length
    })
    const before = asks.length
    writeFileSync(DROP, "")
    await until(() => asks.length > before, { what: "다시 붙기 요청" })
    await agentReply(conversationId, "T78 끊긴 뒤 답")
    await seen(f, "T78 끊긴 뒤 답")
    const again = /** @type {{ last: string | null, auth: boolean }} */ (
      asks[asks.length - 1]
    )
    assert.equal(again.auth, true)
    assert.match(String(again.last), /^[A-Za-z0-9_-]{12}-[1-9][0-9]*$/)
    assert.equal(await f.$$eval(".s-msg[data-t78]", (r) => r.length), marked)
    assert.equal(await bubbleCount(f, "T78 끊긴 뒤 답"), 1)
    assert.equal((await winText(f)).includes(W.reconnecting), false)
    assert.deepEqual(errors, [])
    await page.close()
  })

  it("T-111 R-102 연결 끊김 — 끊긴 동안 온 답을 다시 붙은 뒤 저장분으로(Last-Event-ID로 이어 줌 · 스냅샷 아님) · 「다시 연결하는 중」 → 띠 사라짐 · 무효한 ID로 다시 붙어도 스냅샷으로 돌아옴", async () => {
    // 새 맥락(저장소가 빈) — 같은 맥락이면 앞 시험의 대화를 이어 써서, 끊을 때 그 대화의 다른 쪽 스트림까지 다시 붙어 이어 준 줄을 셀 수 없음
    const ctx = await browser.createBrowserContext()
    const { page, errors } = await newPage({ context: ctx })
    const STREAM_PATH = "/api/w/stream"
    /** @type {import("puppeteer").HTTPRequest[]} */
    const held = []
    /** 스트림 요청을 붙잡음 · 이벤트 ID를 서버의 마지막보다 큰 값으로 바꿔 보냄(T-71) · 그대로 @type {"hold" | "ahead" | null} */
    let mode = null
    let ahead = 0
    const generation = String(
      s.lines.find((l) => l.event === "boot.generation")?.generation,
    )
    /** @param {import("puppeteer").HTTPRequest} r */
    const route = (r) => {
      if (r.isInterceptResolutionHandled()) return
      if (pathOf(r.url()) === STREAM_PATH && mode === "hold") {
        held.push(r)
        return
      }
      if (pathOf(r.url()) === STREAM_PATH && mode === "ahead") {
        ahead++
        void r.continue({
          headers: {
            ...r.headers(),
            "last-event-id": `${generation}-999999999`,
          },
        })
        return
      }
      void r.continue()
    }
    try {
      const f = await openShop(page)
      await openWidget(f)
      await send(f, "T111 첫 글")
      await seen(f, "T111 첫 글")
      const { conversationId } = await authOf(f)
      await agentReply(conversationId, "T111 답 하나")
      await seen(f, "T111 답 하나")
      /** 이 대화 스트림의 서버 로그 줄 수 @param {string} event */
      const logged = (event) =>
        s.lines.filter(
          (l) => l.event === event && l.conversationId === conversationId,
        ).length
      const band = async () => (await winText(f)).includes(W.reconnecting)
      await page.setRequestInterception(true)
      page.on("request", route)

      // ① 끊김 — 다시 붙는 요청을 붙잡은 동안 답 둘 → 풀면 저장분으로(Last-Event-ID) 차례대로 · 띠 사라짐
      const resumed = logged("stream.resumed")
      mode = "hold"
      writeFileSync(DROP, "")
      await until(band, { what: "다시 연결하는 중" })
      await until(() => held.length > 0, { what: "다시 붙는 요청" })
      await agentReply(conversationId, "T111 끊긴 동안 답 하나")
      await agentReply(conversationId, "T111 끊긴 동안 답 둘")
      mode = null
      for (const r of held.splice(0)) void r.continue()
      await seen(f, "T111 끊긴 동안 답 둘")
      await until(async () => !(await band()), { what: "띠 사라짐" })
      assert.deepEqual(
        (await bubbles(f)).filter((b) => b.startsWith("T111 ")),
        [
          "T111 첫 글",
          "T111 답 하나",
          "T111 끊긴 동안 답 하나",
          "T111 끊긴 동안 답 둘",
        ],
      )
      assert.equal(
        logged("stream.resumed"),
        resumed + 1,
        "저장분으로 이어 줌(Last-Event-ID — 스냅샷 아님)",
      )

      // ② 무효한 ID — 다시 붙는 요청의 이벤트 ID를 서버의 마지막보다 큰 값으로 → 서버가 스냅샷으로 돌려 띠가 사라짐(오류로 끊고 같은 ID로 되풀이하지 않음)
      const snapshots = logged("stream.snapshot")
      mode = "ahead"
      writeFileSync(DROP, "")
      await until(() => logged("stream.snapshot") > snapshots, {
        what: "무효한 ID에 스냅샷",
      })
      await until(async () => !(await band()), { what: "띠 사라짐(스냅샷 뒤)" })
      mode = null
      assert.ok(ahead >= 1, "바꾼 ID로 붙음")
      await agentReply(conversationId, "T111 스냅샷 뒤 답")
      await seen(f, "T111 스냅샷 뒤 답")
      assert.equal(await bubbleCount(f, "T111 끊긴 동안 답 둘"), 1)
      assert.deepEqual(errors, [])
    } finally {
      mode = null
      for (const r of held.splice(0)) await r.continue().catch(() => {})
      page.off("request", route)
      await page.setRequestInterception(false).catch(() => {})
      await page.close()
      await ctx.close()
    }
  })

  it("T-112 R-103 중복 표시 — 내 글(보낸 응답 + 같은 메시지의 이벤트) · 같은 글을 다시 보냄(같은 clientId) · 끊긴 뒤 온 답(Last-Event-ID로 이어 받음) → 말풍선마다 한 번", async () => {
    const { page, errors } = await newPage()
    try {
      const f = await openShop(page)
      await openWidget(f)
      // ① 내 글 — 첫 글은 대화를 만든 뒤 스트림이 열려 스냅샷으로 통째로 바뀌므로 겹칠 수 없음 → 스트림이 붙은 뒤 보낸 둘째 글을 봄
      //   보낸 응답과 같은 메시지의 이벤트가 어느 차례로 오든 같은 길(addMessage)이라 메시지 ID 거름 하나가 막음
      await send(f, "T112 위젯 첫 글")
      await seen(f, "T112 위젯 첫 글")
      const { conversationId, token } = await authOf(f)
      /** 상담원 표지 답이 보이면 그 앞 이벤트는 모두 지나감(스트림은 차례대로) @param {string} mark */
      const settle = async (mark) => {
        await agentReply(conversationId, mark)
        await seen(f, mark)
      }
      await settle("T112 위젯 표지 영")
      await send(f, "T112 위젯 내 글")
      await seen(f, "T112 위젯 내 글")
      await settle("T112 위젯 표지 하나")
      assert.equal(await bubbleCount(f, "T112 위젯 첫 글"), 1, "첫 글")
      assert.equal(await bubbleCount(f, "T112 위젯 내 글"), 1, "내 글")

      // ② 응답을 못 받아 같은 글을 다시 보냄(같은 clientId) → 서버가 하나로
      const again = {
        body: "T112 위젯 다시 보낸 글",
        clientId: crypto.randomUUID(),
      }
      const codes = []
      for (let i = 0; i < 2; i++)
        codes.push(
          (
            await fetch(
              `${SERVER}/api/w/conversations/${conversationId}/messages`,
              {
                method: "POST",
                headers: {
                  origin: SERVER,
                  "content-type": "application/json",
                  authorization: `Bearer ${token}`,
                },
                body: JSON.stringify(again),
              },
            )
          ).status,
        )
      assert.deepEqual(codes, [201, 200])
      await seen(f, "T112 위젯 다시 보낸 글")
      await settle("T112 위젯 표지 둘")
      assert.equal(
        await bubbleCount(f, "T112 위젯 다시 보낸 글"),
        1,
        "다시 보낸 글",
      )

      // ③ 끊긴 뒤 온 답 — 저장분으로 이어 받음(실시간과 겹치지 않음)
      writeFileSync(DROP, "")
      await agentReply(conversationId, "T112 위젯 끊긴 뒤 답")
      await seen(f, "T112 위젯 끊긴 뒤 답")
      await settle("T112 위젯 표지 셋")
      assert.equal(
        await bubbleCount(f, "T112 위젯 끊긴 뒤 답"),
        1,
        "끊긴 뒤 답",
      )
      assert.equal(
        await bubbleCount(f, "T112 위젯 첫 글"),
        1,
        "이어 받은 뒤 앞 글",
      )
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  it("T-62 T-64 같은 이벤트를 두 번 받아도 한 번 · 세대가 다른 이벤트는 그리지 않음", async () => {
    const { page, errors } = await newPage()
    const f = await openShop(page)
    await openWidget(f)
    await send(f, "T62 첫 글")
    await seen(f, "T62 첫 글")
    const { token, conversationId } = await authOf(f)
    // 실제 스냅샷을 받아 그 뒤에 같은 이벤트 둘 · 다른 세대 이벤트 하나를 붙인 응답을 만듦
    const real = await openSse(`${SERVER}/api/w/stream`, {
      authorization: `Bearer ${token}`,
    })
    await until(() => real.events.length > 0, { what: "실제 스냅샷" })
    real.close()
    const snap = /** @type {import("../helpers/sse.mjs").SseEvent} */ (
      real.events[0]
    )
    const g = snap.data.generation
    const seq = Number(snap.id.slice(snap.id.lastIndexOf("-") + 1))
    /** @param {string} id @param {string} mid @param {string} body */
    const msg = (id, mid, body) =>
      `id: ${id}\nevent: message.created\ndata: ${JSON.stringify({
        conversationId,
        message: {
          id: mid,
          author: "agent",
          agentName: "상담원",
          body,
          createdAt: new Date().toISOString(),
        },
      })}\n\n`
    const twice = msg(`${g}-${seq + 1}`, "m_t62_dup", "T62 두 번 온 글")
    const body =
      `id: ${snap.id}\nevent: snapshot\ndata: ${JSON.stringify(snap.data)}\n\n` +
      twice +
      twice +
      msg("ZZZZZZZZZZZZ-999", "m_t62_old", "T62 다른 세대 글")
    /** @param {import("puppeteer").HTTPRequest} r */
    const fake = (r) => {
      if (r.isInterceptResolutionHandled()) return
      if (pathOf(r.url()) !== "/api/w/stream") return void r.continue()
      void r.respond({ status: 200, contentType: "text/event-stream", body })
    }
    await page.setRequestInterception(true)
    page.on("request", fake)
    writeFileSync(DROP, "")
    await seen(f, "T62 두 번 온 글")
    assert.equal(await bubbleCount(f, "T62 두 번 온 글"), 1)
    assert.equal(await bubbleCount(f, "T62 다른 세대 글"), 0)
    assert.equal(await bubbleCount(f, "T62 첫 글"), 1)
    page.off("request", fake)
    await page.setRequestInterception(false)
    assert.deepEqual(errors, [])
    await page.close()
  })

  it(
    "T-141 SC-8.2 다시 연결하는 중 → 거듭 실패하면 「연결하지 못했습니다」 → 붙으면 띠 없음 · 쓰던 글 그대로 — 창(1280) · 화면 전체(360) × 밝음/어두움 모양 검사",
    caseBudget(FITS.length * THEMES.length),
    async () => {
      const ctx = await browser.createBrowserContext()
      try {
        for (const [width, height] of FITS)
          for (const theme of THEMES) {
            const name = `${width} ${theme}`
            const { page, errors } = await newPage({
              width,
              height,
              theme,
              context: ctx,
            })
            const f = await openShop(page)
            await openWidget(f)
            await send(f, `SC82 ${name}`)
            await seen(f, `SC82 ${name}`)
            await f.type("textarea", "쓰던 글")
            let fail = true
            /** @param {import("puppeteer").HTTPRequest} r */
            const cut = (r) => {
              if (r.isInterceptResolutionHandled()) return
              if (fail && pathOf(r.url()) === "/api/w/stream")
                return void r.abort("failed")
              void r.continue()
            }
            await page.setRequestInterception(true)
            page.on("request", cut)
            writeFileSync(DROP, "")
            await until(
              async () => (await winText(f)).includes(W.reconnecting),
              {
                what: `${name} 다시 연결하는 중`,
              },
            )
            assert.deepEqual(await screenProblems(f), [], `${name} 다시 연결`)
            await until(async () => (await winText(f)).includes(W.failed), {
              what: `${name} 연결하지 못했습니다`,
            })
            assert.deepEqual(await screenProblems(f), [], `${name} 연결 실패`)
            fail = false
            await until(
              async () => {
                const t = await winText(f)
                return !t.includes(W.failed) && !t.includes(W.reconnecting)
              },
              { what: `${name} 다시 붙음` },
            )
            assert.equal(
              await f.$eval(
                "textarea",
                (t) => /** @type {HTMLTextAreaElement} */ (t).value,
              ),
              "쓰던 글",
            )
            page.off("request", cut)
            await page.setRequestInterception(false)
            assert.deepEqual(errors, [], name)
            await page.close()
          }
      } finally {
        await ctx.close()
      }
    },
  )

  it("T-80 쇼핑몰에서 다른 쪽 → 뒤로(bfcache · 새로 읽기) → 다시 붙어 떠난 동안의 답이 보임", async () => {
    const { page, errors } = await newPage()
    const f = await openShop(page)
    await openWidget(f)
    await send(f, "T80 첫 글")
    await seen(f, "T80 첫 글")
    const { conversationId } = await authOf(f)
    await visit(page, `${shops.url.b}/`)
    await agentReply(conversationId, "T80 떠난 동안 답")
    await page.goBack()
    const back = await widgetFrame(page)
    await openWidget(back).catch(() => undefined)
    await seen(back, "T80 떠난 동안 답")
    assert.equal(await bubbleCount(back, "T80 떠난 동안 답"), 1)
    // Chrome은 위젯을 붙인 쪽을 bfcache에 넣지 않는다(쪽 · 위젯 API가 no-store — 2026-12-24 CDP로 잰 까닭 · 결정 D-037)
    // → bfcache로 돌려주는 브라우저의 길은 위젯 프레임 안 pagehide · pageshow(persisted)로: 떠나면 닫고 돌아오면 다시 붙음
    /** 닫힌 위젯 스트림 수(서버 로그 stream.closed) */
    const closedStreams = () =>
      s.lines.filter(
        (l) => l.event === "stream.closed" && l.detail?.viewer === "visitor",
      ).length
    const closedBefore = closedStreams()
    await back.evaluate(() =>
      dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })),
    )
    await until(() => closedStreams() > closedBefore, {
      what: "떠날 때 스트림을 닫음",
    })
    await agentReply(conversationId, "T80 bfcache 동안 답")
    await back.evaluate(() =>
      dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })),
    )
    await seen(back, "T80 bfcache 동안 답")
    assert.equal(await bubbleCount(back, "T80 bfcache 동안 답"), 1)
    assert.deepEqual(errors, [])
    await page.close()
  })
})

/**
 * 쪽의 요청을 가로채는 동안 — 고른 요청은 붙잡거나(held) 꾸민 답을 줌 · 나머지는 그대로
 * @param {import("puppeteer").Page} page
 * @param {(r: import("puppeteer").HTTPRequest) => "hold" | { status: number, body: unknown } | null} pick
 */
async function intercept(page, pick) {
  /** @type {import("puppeteer").HTTPRequest[]} */
  const held = []
  /** @param {import("puppeteer").HTTPRequest} r */
  const on = (r) => {
    if (r.isInterceptResolutionHandled()) return
    const how = pick(r)
    if (how === "hold") held.push(r)
    else if (how)
      void r.respond({
        status: how.status,
        contentType: "application/json",
        body: JSON.stringify(how.body),
      })
    else void r.continue()
  }
  await page.setRequestInterception(true)
  page.on("request", on)
  return {
    held,
    /** 붙잡은 것을 모두 그대로 보냄 */
    release: () => {
      for (const r of held.splice(0)) void r.continue()
    },
    stop: async () => {
      for (const r of held.splice(0)) void r.continue()
      page.off("request", on)
      await page.setRequestInterception(false)
    },
  }
}

describe("토큰 정하기는 하나씩 · 늦게 온 401(T-59 · 결정 D-043)", () => {
  it("T-59 첫 글 둘을 이어 보냄(첫 글의 새 대화를 붙잡아 둠) → 대화 하나 · 두 글 모두 그 대화에", async () => {
    const ctx = await browser.createBrowserContext()
    try {
      const { page, errors } = await newPage({ context: ctx })
      const f = await openShop(page)
      await openWidget(f)
      let creates = 0
      let holding = true
      const net = await intercept(page, (r) => {
        if (
          r.method() !== "POST" ||
          !pathOf(r.url()).endsWith("/conversations")
        )
          return null
        creates++
        return holding ? "hold" : null
      })
      try {
        await send(f, "T59 첫 글 하나")
        await until(async () => net.held.length === 1, {
          what: "첫 글의 새 대화(붙잡음)",
        })
        // 첫 응답 전에 둘째 글 — 새 대화를 또 만들면 둘째 응답이 첫 대화를 덮는다
        await send(f, "T59 첫 글 둘")
        holding = false
        net.release()
        await seen(f, "T59 첫 글 하나")
        await seen(f, "T59 첫 글 둘")
        // 새 대화는 하나 — 둘이면 둘째 응답이 첫 대화를 덮어 첫 글이 창에서 사라진다(위 seen이 빨강)
        assert.equal(creates, 1)
        assert.deepEqual(
          (await bubbles(f)).filter((t) => t.startsWith("T59 첫 글")),
          ["T59 첫 글 하나", "T59 첫 글 둘"],
        )
        assert.deepEqual(errors, [])
      } finally {
        await net.stop()
      }
    } finally {
      await ctx.close()
    }
  })

  it("T-59 T-48 저장소가 지워진 위젯을 열어 되찾는 동안(붙잡아 둠) 보낸 첫 글 → 되찾은 대화로", async () => {
    const ctx = await browser.createBrowserContext()
    try {
      const first = await newPage({ context: ctx })
      let f = await openShop(first.page)
      await openWidget(f)
      await send(f, "T59 되찾기 앞 글")
      await seen(f, "T59 되찾기 앞 글")
      const before = await authOf(f)
      await f.evaluate(() => localStorage.clear())
      await first.page.close()
      const { page, errors } = await newPage({ context: ctx })
      let recovers = 0
      let holding = true
      const net = await intercept(page, (r) => {
        if (!pathOf(r.url()).endsWith("/recover")) return null
        recovers++
        return holding ? "hold" : null
      })
      try {
        f = await openShop(page)
        await openWidget(f)
        await until(async () => net.held.length === 1, {
          what: "창을 열 때의 되찾기(붙잡음)",
        })
        // 되찾기 전에 첫 글 — 새 대화를 만들면 되찾은 대화와 갈린다
        await send(f, "T59 되찾는 중 글")
        holding = false
        net.release()
        await seen(f, "T59 되찾는 중 글")
        await seen(f, "T59 되찾기 앞 글")
        assert.equal(recovers, 1)
        assert.equal((await authOf(f)).conversationId, before.conversationId)
        assert.deepEqual([...first.errors, ...errors], [])
      } finally {
        await net.stop()
      }
    } finally {
      await ctx.close()
    }
  })

  it("T-59 T-49 스트림 401로 되찾는 동안 보낸 글의 401이 되찾은 뒤에 옴 → 되찾기는 하나 · 그 글은 되찾은 토큰으로 · 새 토큰이 남음", async () => {
    const ctx = await browser.createBrowserContext()
    try {
      const { page, errors } = await newPage({ context: ctx })
      let f = await openShop(page)
      await openWidget(f)
      await send(f, "T59 늦은 401 앞 글")
      await seen(f, "T59 늦은 401 앞 글")
      const before = await authOf(f)
      let streamLost = true
      let recovers = 0
      let holdRecover = true
      let holdSend = true
      const net = await intercept(page, (r) => {
        const p = pathOf(r.url())
        // 다시 붙는 스트림 한 번은 「서버가 이 토큰을 모름」(다른 탭이 되찾아 옛 토큰이 없어진 꼴)
        if (p === "/api/w/stream" && streamLost) {
          streamLost = false
          return { status: 401, body: { error: "token_unknown" } }
        }
        if (p.endsWith("/recover")) {
          recovers++
          return holdRecover ? "hold" : null
        }
        if (r.method() === "POST" && p.endsWith("/messages") && holdSend)
          return "hold"
        return null
      })
      try {
        await page.reload()
        f = await widgetFrame(page)
        await until(async () => net.held.length === 1, {
          what: "스트림의 되찾기(붙잡음)",
        })
        await openWidget(f)
        await send(f, "T59 늦은 401 둘째 글")
        await until(async () => net.held.length === 2, {
          what: "옛 토큰의 보내기(붙잡음)",
        })
        const [recover, sendReq] = net.held.splice(0)
        holdRecover = false
        holdSend = false
        void recover.continue()
        const got = await until(
          async () => {
            const a = await authOf(f)
            return a.token !== before.token ? a : null
          },
          { what: "되찾은 토큰" },
        )
        // 되찾은 뒤에 옛 토큰 보내기의 401이 옴 — 새 토큰을 잃은 토큰으로 삼아 다시 되찾으면 안 된다
        void sendReq.respond({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({ error: "token_unknown" }),
        })
        await seen(f, "T59 늦은 401 둘째 글")
        assert.equal(recovers, 1)
        const after = await authOf(f)
        assert.equal(after.token, got.token)
        assert.equal(after.conversationId, before.conversationId)
        assert.equal((await winText(f)).includes(W.lost), false)
        assert.deepEqual(errors, [])
      } finally {
        await net.stop()
      }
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
      // 스트림이 다시 붙다 받은 503만으로 준비 중 띠 — 보내기의 503도 띠를 세우므로 보내기 전에 스트림 길을 따로 봄(R-106 sleep-503)
      await until(async () => (await winText(f)).includes(W.notReady), {
        what: "스트림 503에 준비 중 띠",
      })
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

  it("T-49 스트림 · 보내기가 함께 401 → 되찾기는 하나 · 둘이 같은 결과 → 「새 대화로 보내기」의 새 토큰이 남음(결정 D-043)", async () => {
    const { page, errors } = await newPage()
    const f = await openShop(page)
    await openWidget(f)
    await send(f, "T49 겹침 첫 글")
    await seen(f, "T49 겹침 첫 글")
    const before = await authOf(f)
    /** @type {import("puppeteer").HTTPRequest[]} */
    const held = []
    let recovers = 0
    let refused = 0
    /** 되찾기는 붙잡음(늦게 옴) @param {import("puppeteer").HTTPRequest} r */
    const hold = (r) => {
      if (r.isInterceptResolutionHandled()) return
      if (new URL(r.url()).pathname.endsWith("/recover")) {
        recovers++
        held.push(r)
        return
      }
      void r.continue()
    }
    /** 보내기의 401 @param {import("puppeteer").HTTPResponse} r */
    const count401 = (r) => {
      if (r.status() === 401 && new URL(r.url()).pathname.endsWith("/messages"))
        refused++
    }
    await page.setRequestInterception(true)
    page.on("request", hold)
    page.on("response", count401)
    try {
      // 같은 포트 · 새 DB로 다시 띄움 → 위젯 토큰을 서버가 모름
      await s.stop()
      s = await startServer({ port: PORT, env: SHOP_ENV })
      await s.waitEvent("boot.api_open")
      // 스트림이 다시 붙으며 401 → 되찾기(붙잡음) · 그사이 보내기도 401
      await until(async () => held.length === 1, { what: "스트림의 되찾기" })
      await send(f, "T49 겹침 둘째 글")
      await until(async () => refused === 1, { what: "보내기 401" })
      // 되찾기를 풂 → 서버가 모름(404) → 「대화가 복구되지 않았습니다」 · 보내지 못한 글은 입력 칸으로
      for (const r of held.splice(0)) void r.continue()
      await until(async () => (await winText(f)).includes(W.lost), {
        what: "복구 안 됨 안내",
      })
      // 되찾기는 하나(보내기의 401이 따로 되찾지 않음) — 따로 되찾으면 늦게 온 그 결과가 새 대화의 토큰을 지운다
      assert.equal(recovers, 1)
      const again = await until(
        () => f.$(".a-slot .s-banner button:not([disabled])"),
        { what: "새 대화로 보내기" },
      )
      await again.click()
      await seen(f, "T49 겹침 둘째 글")
      const after = await authOf(f)
      assert.notEqual(after.conversationId, before.conversationId)
      assert.equal((await winText(f)).includes(W.lost), false)
      assert.deepEqual(errors, [])
    } finally {
      for (const r of held.splice(0)) void r.continue()
      page.off("request", hold)
      page.off("response", count401)
      await page.setRequestInterception(false)
      await page.close()
    }
  })
})

describe("서버가 잠듦(T-115 — 시험 앞단 · 서버를 바꾸므로 마지막)", () => {
  /** @type {Awaited<ReturnType<typeof startSleepProxy>>} */
  let px
  before(async () => {
    // 브라우저 · 쇼핑몰이 아는 서버 출처(PORT)를 앞단이 받고 실제 서버는 뒤에(앞단이 잠재우고 깨움)
    await s.stop()
    px = await startSleepProxy({
      port: PORT,
      backendPort: SLEEP_BACKEND_PORT,
      env: { ...SHOP_ENV, SCS_FAULT_SNAPSHOT_GATE: `gate:${SNAPSHOT_GATE}` },
      idleMs: null,
      wakeDelayMs: 1500,
    })
  })
  after(async () => {
    await px?.stop()
  })

  /** 대화를 열고 글 하나 · 입력 칸에 쓰던 글 @param {string} tag */
  async function ready(tag) {
    const { page, errors } = await newPage()
    const f = await openShop(page)
    await openWidget(f)
    await send(f, `${tag} 첫 글`)
    await seen(f, `${tag} 첫 글`)
    const draft = `${tag} 쓰던 글`
    await f.type("textarea", draft)
    return { page, errors, f, draft }
  }

  /**
   * 잠든 뒤 — 「다시 연결하는 중」 → 깨어남(새 세대) → 토큰을 모름 → 되찾기 실패 → 「대화가 복구되지 않았습니다」 · 쓰던 글 남음
   * @param {import("puppeteer").Frame} f @param {number} wakesBefore @param {string} draft @param {number} [timeoutMs] 끊김을 알아채기까지
   */
  async function afterWake(f, wakesBefore, draft, timeoutMs) {
    await until(async () => (await winText(f)).includes(W.reconnecting), {
      what: "다시 연결하는 중(깨어나는 동안)",
      ...(timeoutMs ? { timeoutMs } : {}),
    })
    await until(() => px.stats.wakes === wakesBefore + 1, { what: "깨어남" })
    assert.notEqual(px.generations.at(-1), px.generations.at(-2), "새 세대")
    await until(async () => (await winText(f)).includes(W.lost), {
      what: "복구 안 됨 안내",
      timeoutMs: 20_000,
    })
    assert.equal((await winText(f)).includes(W.reconnecting), false)
    assert.equal(
      await f.$eval(
        "textarea",
        (t) => /** @type {HTMLTextAreaElement} */ (t).value,
      ),
      draft,
    )
  }

  it("T-110 R-101 새 메시지 반영 지연 — 손님 글이 인박스에 · 상담원 답이 위젯에 바로: 스냅샷을 읽는 동안 쓴 글(구독 먼저) · 저장분 없는 다시 붙기(머리글 바로) · 늦게 자란 크기 뒤 새 글(맨 아래 따라감) · 조용히 멈춘 연결(25초 감시)", async () => {
    const shop = await newPage()
    /** @type {Awaited<ReturnType<typeof newPage>> | null} */
    let inbox = null
    try {
      const f = await openShop(shop.page)
      await openWidget(f)
      await send(f, "T110 첫 글")
      await seen(f, "T110 첫 글")
      // 인박스 쪽은 위젯을 연 뒤에 — 새 쪽이 앞으로 와 위젯 쪽 마우스 입력이 닿지 않음
      inbox = await newPage()
      const ip = inbox.page
      const { conversationId, token } = await authOf(f)
      /** 손님 글(위젯 API — 쪽이 앞에 있지 않아도) @param {string} body */
      const visitorPost = async (body) => {
        const r = await fetch(
          `${SERVER}/api/w/conversations/${conversationId}/messages`,
          {
            method: "POST",
            headers: {
              origin: SERVER,
              "content-type": "application/json",
              authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ body, clientId: crypto.randomUUID() }),
          },
        )
        assert.equal(r.status, 201)
      }
      /** 인박스 연 대화의 이 글 말풍선 수 @param {string} t */
      const inboxCount = (t) =>
        ip.$$eval(
          ".a-msgs .s-bub",
          (b, x) => b.filter((e) => e.textContent === x).length,
          t,
        )
      const row = `a.s-item[data-id="${conversationId}"]`

      // ① 구독 먼저 — 인박스가 처음 붙는 스트림의 스냅샷 읽기를 붙잡은 채(서버는 머리글을 내보낸 같은 동기 구간에서 구독 · 읽기에 들어감) 손님 글 → 풀면 목록에 바로
      writeFileSync(SNAPSHOT_GATE, "")
      const opened = ip.waitForResponse(
        (r) => pathOf(r.url()) === "/api/inbox/stream",
      )
      await visit(ip, `${SERVER}/login`)
      await until(() => ip.$('button[data-account="agent-a"]'), {
        what: "로그인 단추",
      })
      await fontsReady(ip)
      // 쪽이 둘 — 누를 쪽을 앞으로(위생 ⑪)
      await ip.bringToFront()
      await ip.click('button[data-account="agent-a"]')
      await opened
      await visitorPost("T110 읽는 동안 손님 글")
      rmSync(SNAPSHOT_GATE)
      await until(
        async () =>
          (
            await ip.$eval(row, (r) => r.textContent ?? "").catch(() => "")
          ).includes("T110 읽는 동안 손님 글"),
        { what: "인박스 목록에 읽는 동안 쓴 글" },
      )

      // ② 상담원 답이 위젯에 바로
      await agentReply(conversationId, "T110 상담원 답")
      await seen(f, "T110 상담원 답")

      // ③ 머리글 바로 — 끊긴 뒤 저장분 없이 다시 붙으면 띠가 바로 사라짐(머리글을 본문까지 미루면 첫 핑 10초까지 열리지 않음)
      await f.evaluate((t) => {
        const box = /** @type {HTMLElement} */ (
          document.querySelector(".a-win")
        )
        /** @type {[boolean, number][]} */
        const log = []
        ;/** @type {any} */ (window).__band = log
        let on = false
        new MutationObserver(() => {
          const now = box.innerText.includes(t)
          if (now !== on) log.push([(on = now), performance.now()])
        }).observe(box, { subtree: true, childList: true, characterData: true })
      }, W.reconnecting)
      writeFileSync(DROP, "")
      const band = await until(
        async () => {
          const b = /** @type {[boolean, number][]} */ (
            await f.evaluate(() => /** @type {any} */ (window).__band)
          )
          return b.length >= 2 ? b : null
        },
        { what: "띠가 떴다 사라짐", timeoutMs: 2 * PING_MS },
      )
      const [[up, upAt], [down, downAt]] = band
      assert.deepEqual([up, down], [true, false])
      assert.ok(
        downAt - upAt < PING_MS / 2,
        `다시 붙기까지 ${Math.round(downAt - upAt)}ms`,
      )

      // ④ 맨 아래 따라감 — 연 대화의 앞 말풍선이 늦게 자라 맨 아래에서 밀려나도(글꼴 · 그림이 늦게 옴) 다음 손님 글이 보이는 자리로
      // 답을 받아 처리 중이 된 대화는 기본 탭(대기)에서 빠짐 — 전체 탭에서 엶
      await ip.bringToFront()
      await fontsReady(ip)
      await ip.click("#a-tab-all")
      await until(() => ip.$(row), { what: "전체 탭의 그 줄" })
      await ip.click(row)
      await until(async () => (await inboxCount("T110 상담원 답")) === 1, {
        what: "연 대화",
      })
      const lastVisible = () =>
        ip.evaluate(() => {
          const m = /** @type {HTMLElement} */ (
            document.querySelector(".a-msgs")
          )
          const last = /** @type {HTMLElement} */ (
            document.querySelector(".a-msgs .s-msgs")?.lastElementChild
          )
          return (
            last.getBoundingClientRect().bottom <=
            m.getBoundingClientRect().bottom + 8
          )
        })
      await until(lastVisible, { what: "연 대화 맨 아래" })
      await ip.$eval(".a-msgs .s-msgs .s-bub", (b) => {
        ;/** @type {HTMLElement} */ (b).style.paddingBottom = "1200px"
      })
      await until(lastVisible, { what: "크기가 자라도 맨 아래" })
      await visitorPost("T110 자란 뒤 손님 글")
      await until(
        async () => (await inboxCount("T110 자란 뒤 손님 글")) === 1,
        {
          what: "자란 뒤 손님 글",
        },
      )
      await until(lastVisible, { what: "새 글을 따라감" })
      assert.equal(
        await ip.$("#app .w-col[data-key='main'] > .a-slot .s-btn"),
        null,
        "따라가면 「새 글 N개」 단추 없음",
      )

      // ⑤ 25초 감시 — 연결이 열린 채 아무것도 안 옴(앞단이 지금 응답들을 멈춤 · 서버는 그대로) → 감시가 알아채 다시 붙고 그사이 글이 양쪽에
      px.stall()
      await visitorPost("T110 멈춘 동안 손님 글")
      await agentReply(conversationId, "T110 멈춘 동안 답")
      await until(
        async () => (await inboxCount("T110 멈춘 동안 손님 글")) === 1,
        {
          what: "인박스에 멈춘 동안 글",
          timeoutMs: 35_000,
        },
      )
      await until(
        async () => (await bubbles(f)).includes("T110 멈춘 동안 답"),
        {
          what: "위젯에 멈춘 동안 답",
          timeoutMs: 35_000,
        },
      )
      assert.deepEqual([...shop.errors, ...inbox.errors], [])
    } finally {
      rmSync(SNAPSHOT_GATE, { force: true })
      await shop.page.close()
      await inbox?.page.close()
    }
  })

  it("T-115 E81 E84 끊음 꼴 — 핑이 흘러도 들어오는 요청이 없으면 잠듦 → 「다시 연결하는 중」 → 다시 붙는 요청이 깨움 → 「대화가 복구되지 않았습니다」 · 쓰던 글 남음", async () => {
    const { page, errors, f, draft } = await ready("T115 위젯 끊음")
    try {
      const wakes = px.stats.wakes
      // 무요청 12초 — 핑(10초)이 한 번은 지나가야 잠듦(서버가 보내는 것은 깨워 두지 못함)
      px.setIdle(12_000, "cut")
      await until(() => px.stats.sleeps === 1, {
        what: "잠듦",
        timeoutMs: 20_000,
      })
      px.setIdle(null)
      assert.ok(
        (px.stats.outboundAtSleep[0] ?? 0) > 0,
        "들어오는 요청 없이 서버가 핑을 보내는 동안에도 잠듦",
      )
      await afterWake(f, wakes, draft)
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  it("T-115 E46 조용함 꼴 — 연결을 열어 둔 채 서버가 멈춤 → 25초 감시가 알아챔 → 「다시 연결하는 중」 → 깨움 → 「대화가 복구되지 않았습니다」 · 쓰던 글 남음", async () => {
    const { page, errors, f, draft } = await ready("T115 위젯 조용함")
    try {
      const wakes = px.stats.wakes
      await px.fallAsleep("silent")
      // 끊긴 줄 모르는 동안은 띠가 없음 — 감시(25초)가 알아챈 뒤 다시 붙음
      assert.equal((await winText(f)).includes(W.reconnecting), false)
      await afterWake(f, wakes, draft, 35_000)
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })
})
