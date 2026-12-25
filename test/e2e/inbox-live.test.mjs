// 상담 인박스 실시간 반영을 실제 Chrome으로(순서 B5 · 판정 표 L1 – L3 · G1 – G3 · S1 – S4)
//   처음 스냅샷 · 새 문의 · 새 손님 글이 맨 위로 · 답장 칸 그대로(T-113 꼴) · 이어 받기 · 같은 이벤트 한 번 · 다른 세대 버림 · 새로고침 · bfcache ·
//   새 글 N개 · 연결 띠(연결하는 중 · 다시 연결하는 중 · 다시 맞추는 중 · 준비 중 · 거듭 실패) · 복구 안 됨 × 세 폭 × 밝음/어두움
// 포트 4336(결정 D-010). 끊기는 서버 손잡이(SCS_FAULT_STREAM_DROP), 연결 상태는 요청 가로채기(붙잡기 · 꾸민 응답)로 만든다
// 기다림은 조건이 설 때까지 다시 봄(until.mjs) · 화면 글은 문구 파일 값으로 단언(T-144) · 손님 글은 위젯 API로(시험이 남긴 대화 · 본문 표지로만 셈)
// 서버가 다시 뜨는 시험(T-70 · T-77)과 잠드는 시험(T-115 — 시험 앞단 sleep-proxy)은 같은 포트로 서버를 바꾸므로 파일 끝에 둔다
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, describe, it } from "node:test"
import { COPY } from "../../src/copy.js"
import { startServer } from "../helpers/server.mjs"
import { startSleepProxy } from "../helpers/sleep-proxy.mjs"
import { until } from "../helpers/until.mjs"
import { visitorNew as newVisitor } from "../helpers/visitor.mjs"
import { caseBudget } from "./budget.mjs"
import { fontsReady, launch, openPage, visit } from "./browser.mjs"
import { screenProblems } from "./render.mjs"

const PORT = 4336
/** 잠듦 시험(T-115)의 실제 서버 — 앞단이 PORT에서 받아 넘김(결정 D-044 P3 · P9) */
const SLEEP_BACKEND_PORT = 4345
const T = COPY.inbox
const WIDTHS = [360, 768, 1280]
const LONG_NAME = "김하늘별빛바다구름산들바람"
const STREAM = "/api/inbox/stream"
const DROP_DIR = mkdtempSync(join(tmpdir(), "scs-drop-"))
/** 끊기 손잡이 파일 — 생기면 서버가 열린 스트림을 모두 끊고 지움 */
const DROP = join(DROP_DIR, "drop")
const ENV = {
  APP_ORIGIN: `http://127.0.0.1:${PORT}`,
  // 닫힌 실패 뒤 다시 여는 간격을 줄여 「실시간 연결이 되지 않습니다」까지 몇 초로(api.md 손잡이 · 운영은 1)
  STREAM_RETRY_SCALE: "0.05",
  SCS_FAULT_STREAM_DROP: `hold:${DROP}`,
}

/** @type {Awaited<ReturnType<typeof startServer>>} */
let s
/** @type {import("puppeteer").Browser} */
let browser
before(async () => {
  s = await startServer({ port: PORT, env: ENV })
  await s.waitEvent("boot.api_open")
  browser = await launch()
})
after(async () => {
  await browser?.close()
  await s?.stop()
  rmSync(DROP_DIR, { recursive: true, force: true })
})

/** @typedef {(r: import("puppeteer").HTTPRequest) => boolean} Hook */

/**
 * 새 쪽 — 콘솔 오류 · 쪽 오류를 모아 둠 · 요청 가로채기(hook이 true를 돌려주면 시험이 처리함)
 * @param {{ width?: number, theme?: "light" | "dark" }} [o]
 */
async function newPage(o = {}) {
  const page = await openPage(browser)
  /** @type {string[]} */
  const errors = []
  // 응답 상태(401 · 500 …)를 브라우저가 찍는 줄은 뺌 — 상태는 시험이 따로 단언한다. 쪽 오류 · CSP 위반은 남김
  page.on("console", (m) => {
    if (
      m.type() === "error" &&
      !m.text().startsWith("Failed to load resource") &&
      !m.text().startsWith("EventSource's response has a MIME type")
    )
      errors.push(m.text())
  })
  page.on("pageerror", (e) => errors.push(String(e)))
  await page.setViewport({ width: o.width ?? 1280, height: 800 })
  await page.emulateMediaFeatures([
    { name: "prefers-color-scheme", value: o.theme ?? "light" },
  ])
  /** @type {{ hook: Hook | null }} */
  const net = { hook: null }
  await page.setRequestInterception(true)
  page.on("request", (r) => {
    if (r.isInterceptResolutionHandled()) return
    if (net.hook?.(r)) return
    void r.continue()
  })
  return { page, errors, net }
}

/** @param {import("puppeteer").HTTPRequest} r @param {string} path @param {string} [method] */
const is = (r, path, method = "GET") =>
  r.method() === method && new URL(r.url()).pathname === path

/** @param {import("puppeteer").Page} page @param {string} sel */
const shown = (page, sel) =>
  until(
    () =>
      page
        .$eval(sel, (e) => {
          const r = e.getBoundingClientRect()
          return r.width > 0 && r.height > 0
        })
        .catch(() => false),
    { what: sel },
  )

/** @param {import("puppeteer").Page} page */
const text = (page) => page.evaluate(() => document.body.innerText)

/** 연결 띠 상태(없으면 null) @param {import("puppeteer").Page} page */
const bandOf = (page) =>
  page
    .$eval(
      ".w-top > .s-banner",
      (e) => /** @type {HTMLElement} */ (e).dataset.phase ?? "",
    )
    .catch(() => null)

/** 연결 띠가 그 상태가 될 때까지(null = 연결됨 · 띠 없음) @param {import("puppeteer").Page} page @param {string | null} want */
const phase = (page, want) =>
  until(async () => (await bandOf(page)) === want, {
    what: `연결 띠 ${want ?? "없음"}`,
  })

/** 목록 줄의 대화 ID(위에서부터) @param {import("puppeteer").Page} page */
const rowIds = (page) =>
  page.$$eval("#a-list a.s-item", (a) =>
    a.map((x) => /** @type {HTMLElement} */ (x).dataset.id ?? ""),
  )

/** 메시지 줄에서 이 글인 말풍선 수 @param {import("puppeteer").Page} page @param {string} body */
const bubbles = (page, body) =>
  page.$$eval(
    ".a-msgs .s-bub",
    (b, t) => b.filter((x) => x.textContent === t).length,
    body,
  )

/** 그 글이 메시지 줄에 한 번 보일 때까지 @param {import("puppeteer").Page} page @param {string} body */
const seen = (page, body) =>
  until(async () => (await bubbles(page, body)) === 1, { what: body })

/** 로그인 단추는 계정 값으로 고른다(시험 위생 ⑥) @param {import("puppeteer").Page} page */
async function login(page) {
  await visit(page, `${s.url}/login`)
  await shown(page, 'button[data-account="agent-a"]')
  await page.click('button[data-account="agent-a"]')
  await shown(page, "a.s-item")
  await fontsReady(page)
}

/** 쪽 안 세션으로 API(GET) @param {import("puppeteer").Page} page @param {string} path */
const getJson = (page, path) =>
  page.evaluate(async (p) => (await fetch(p)).json(), path)

/** 세션으로 대화 하나 찾기(목록 API · 모든 상태) @param {import("puppeteer").Page} page @param {(c: any) => boolean} pick */
async function findConversation(page, pick) {
  /** @type {any[]} */
  const all = await page.evaluate(async () => {
    const out = []
    let cursor = ""
    for (;;) {
      const r = await fetch(
        `/api/inbox/conversations${cursor ? `?cursor=${cursor}` : ""}`,
      )
      const j = await r.json()
      out.push(...j.items)
      if (!j.nextCursor) return out
      cursor = j.nextCursor
    }
  })
  const c = all.find(pick)
  assert.ok(c, "대화를 찾지 못함")
  return c
}

// ───── 바깥 사람(쪽 밖 — 손님 · 다른 탭의 상담원) ─────

/** @param {string} path @param {unknown} body @param {Record<string, string>} [headers] */
const post = (path, body, headers = {}) =>
  fetch(`${s.url}${path}`, {
    method: "POST",
    headers: { origin: s.url, "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  })

/** 손님이 위젯으로 새 문의 @param {string} body */
const visitorNew = (/** @type {string} */ body) => newVisitor(s.url, body)

/** 손님 글 @param {{ conversationId: string, token: string }} v @param {string} body */
async function visitorSay(v, body) {
  const r = await post(
    `/api/w/conversations/${v.conversationId}/messages`,
    { body, clientId: crypto.randomUUID() },
    { authorization: `Bearer ${v.token}` },
  )
  assert.equal(r.status, 201, `손님 글 ${r.status}`)
}

/** 다른 탭의 상담원 세션(한 번만 로그인 — 빈도 한도) */
let otherTab = ""
async function otherCookie() {
  if (otherTab) return otherTab
  const r = await post("/api/session", { account: "agent-a" })
  assert.equal(r.status, 200)
  otherTab = (r.headers.get("set-cookie") ?? "").split(";")[0]
  return otherTab
}

/** 다른 탭에서 답장 @param {string} id @param {string} body */
async function otherReply(id, body) {
  const r = await post(
    `/api/inbox/conversations/${id}/messages`,
    { body, clientId: crypto.randomUUID() },
    { cookie: await otherCookie() },
  )
  assert.equal(r.status, 201, `다른 탭 답장 ${r.status}`)
}

/** 다른 탭에서 상태 바꿈 @param {string} id @param {string} status */
async function otherStatus(id, status) {
  const r = await post(
    `/api/inbox/conversations/${id}/status`,
    { status },
    { cookie: await otherCookie() },
  )
  assert.equal(r.status, 200, `다른 탭 상태 ${r.status}`)
}

/** bfcache에서 돌아온 것처럼(Chrome은 no-store 쪽을 bfcache에 넣지 않음 — 결정 D-037) @param {import("puppeteer").Page} page */
const pageshow = (page) =>
  page.evaluate(() =>
    dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })),
  )

/** 메시지 줄 맨 위로(768 이상은 메시지 칸 · 360은 쪽이 스크롤) @param {import("puppeteer").Page} page */
const scrollLogTop = (page) =>
  page.evaluate(() => {
    const m = /** @type {HTMLElement} */ (document.querySelector(".a-msgs"))
    if (
      getComputedStyle(m).overflowY === "auto" &&
      m.scrollHeight > m.clientHeight
    )
      m.scrollTop = 0
    else window.scrollTo(0, 0)
  })

/** 꾸민 스트림 본문 — 이벤트를 차례로(끝나면 브라우저는 retry 뒤 다시 붙음 — 1분으로 늦춤) @param {{ id: string, type: string, data: unknown }[]} events */
const fakeStream = (events) =>
  `retry: 60000\n\n${events
    .map(
      (e) =>
        `id: ${e.id}\nevent: ${e.type}\ndata: ${JSON.stringify(e.data)}\n\n`,
    )
    .join("")}`

/** @param {import("puppeteer").HTTPRequest} r @param {string} body */
const respondStream = (r, body) =>
  r.respond({ status: 200, contentType: "text/event-stream", body })

describe("Chrome — 인박스 실시간 반영(순서 B5)", () => {
  it("T-60 T-67 UC-3 T-113 새 문의는 맨 위 · 새 손님 글은 그 줄을 맨 위로 · 다른 탭의 상태 바꿈 · 답장 칸의 커서 · 쓰던 글 · 고른 범위 그대로", async () => {
    const { page, errors } = await newPage()
    try {
      await login(page)
      await phase(page, null)
      const v = await visitorNew("T60 새 문의 첫 글")
      await until(async () => (await rowIds(page))[0] === v.conversationId, {
        what: "새 문의가 대기 맨 위",
      })
      assert.ok(
        await page.$(`a.s-item[data-id="${v.conversationId}"] .s-ldot`),
        "안 읽음 표시",
      )

      // 그 대화를 열고 답장 칸에 쓰는 중(커서 · 고른 범위) — 손님 새 글이 와도 칸은 그대로
      await page.click(`a.s-item[data-id="${v.conversationId}"]`)
      await seen(page, "T60 새 문의 첫 글")
      await page.type(".a-reply textarea", "쓰던 답장 글입니다")
      await page.evaluate(() => {
        const ta = /** @type {HTMLTextAreaElement} */ (
          document.querySelector(".a-reply textarea")
        )
        ta.dataset.t113 = "같은 칸"
        ta.setSelectionRange(2, 5)
      })
      await visitorSay(v, "T113 손님 새 글")
      await seen(page, "T113 손님 새 글")
      const box = await page.evaluate(() => {
        const ta = /** @type {HTMLTextAreaElement} */ (
          document.querySelector(".a-reply textarea")
        )
        return {
          same: ta.dataset.t113,
          value: ta.value,
          range: [ta.selectionStart, ta.selectionEnd],
          focused: document.activeElement === ta,
        }
      })
      assert.deepEqual(box, {
        same: "같은 칸",
        value: "쓰던 답장 글입니다",
        range: [2, 5],
        focused: true,
      })

      // 새 문의가 위에 붙고 · 앞 대화에 손님 글이 오면 그 줄이 다시 맨 위로 · 고른 줄은 그대로
      const v2 = await visitorNew("T60 둘째 문의")
      await until(async () => (await rowIds(page))[0] === v2.conversationId, {
        what: "둘째 문의가 맨 위",
      })
      await visitorSay(v, "T60 다시 위로")
      await until(async () => (await rowIds(page))[0] === v.conversationId, {
        what: "손님 글이 온 줄이 맨 위",
      })
      assert.equal(
        await page.$eval("a.s-item[aria-current='true']", (a) =>
          a.getAttribute("data-id"),
        ),
        v.conversationId,
      )
      assert.equal(await bubbles(page, "T60 다시 위로"), 1)

      // 다른 탭이 둘째 문의를 완료로 → 대기 탭에서 빠짐(열어 둔 줄이 아님)
      await otherStatus(v2.conversationId, "done")
      await until(
        async () => !(await rowIds(page)).includes(v2.conversationId),
        { what: "완료된 줄이 대기에서 빠짐" },
      )
      assert.equal(
        await page.$eval(
          ".a-reply textarea",
          (t) => /** @type {HTMLTextAreaElement} */ (t).value,
        ),
        "쓰던 답장 글입니다",
      )

      // 거르기에 맞지 않는 새 문의는 붙지 않음 — 완료 탭에서 새 문의(대기)는 줄이 생기지 않고, 완료로 바뀐 뒤에야 붙음
      await page.click("#a-tab-done")
      await page.evaluate(() => {
        const w = /** @type {any} */ (window)
        w.__rows = []
        new MutationObserver((ms) => {
          for (const m of ms)
            for (const n of m.addedNodes)
              if (n instanceof HTMLElement && n.matches("a.s-item"))
                w.__rows.push([n.dataset.id, n.textContent])
        }).observe(document.getElementById("a-list") ?? document.body, {
          childList: true,
        })
      })
      const v3 = await visitorNew("T60 완료 탭에서 온 문의")
      await otherStatus(v3.conversationId, "done")
      await until(
        async () => (await rowIds(page)).includes(v3.conversationId),
        {
          what: "완료로 바뀐 뒤 붙음",
        },
      )
      /** @type {[string, string][]} */
      const added = await page.evaluate(
        () => /** @type {any} */ (window).__rows,
      )
      assert.deepEqual(
        added
          .filter(([id]) => id === v3.conversationId)
          .map(([, t]) => t.includes(T.status.waiting)),
        [false],
        "대기인 동안 완료 탭에 줄이 없음",
      )
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  it("T-113 R-104 답장 칸에 커서 · 쓰던 글 · 고른 범위가 있는 채 손님 새 글 → 그 줄이 목록 맨 위 · 미리 보기 · 대화에 새 글 · 답장 칸은 같은 노드 · 커서 · 글 · 범위 · 초점 그대로", async () => {
    const { page, errors } = await newPage()
    try {
      await login(page)
      await phase(page, null)
      // 연 대화(A)보다 새 문의(B)가 위에 — A에 손님 글이 오면 A가 맨 위로 옮겨져야 함
      const a = await visitorNew("T113 연 대화 첫 글")
      const b = await visitorNew("T113 위에 붙은 문의")
      await until(async () => (await rowIds(page))[0] === b.conversationId, {
        what: "B가 맨 위",
      })
      await page.click(`a.s-item[data-id="${a.conversationId}"]`)
      await seen(page, "T113 연 대화 첫 글")
      await page.type(".a-reply textarea", "주문 번호를 확인해 보겠습니다")
      await page.evaluate(() => {
        const ta = /** @type {HTMLTextAreaElement} */ (
          document.querySelector(".a-reply textarea")
        )
        ta.dataset.t113 = "같은 노드"
        ta.setSelectionRange(3, 5)
      })
      await visitorSay(a, "T113 쓰는 동안 온 손님 글")
      // 목록 · 대화가 바로 바뀜(답장 칸에 초점이 있어도 미루지 않음)
      await seen(page, "T113 쓰는 동안 온 손님 글")
      await until(async () => (await rowIds(page))[0] === a.conversationId, {
        what: "A가 맨 위로",
      })
      assert.match(
        await page.$eval(
          `a.s-item[data-id="${a.conversationId}"]`,
          (r) => r.textContent ?? "",
        ),
        /T113 쓰는 동안 온 손님 글/,
      )
      const box = await page.evaluate(() => {
        const ta = /** @type {HTMLTextAreaElement} */ (
          document.querySelector(".a-reply textarea")
        )
        return {
          same: ta.dataset.t113,
          value: ta.value,
          range: [ta.selectionStart, ta.selectionEnd],
          focused: document.activeElement === ta,
        }
      })
      assert.deepEqual(box, {
        same: "같은 노드",
        value: "주문 번호를 확인해 보겠습니다",
        range: [3, 5],
        focused: true,
      })
      // 이어 쓰면 고른 범위 자리에 들어감(커서가 살아 있음)
      await page.keyboard.type("X")
      assert.equal(
        await page.$eval(
          ".a-reply textarea",
          (t) => /** @type {HTMLTextAreaElement} */ (t).value,
        ),
        "주문 X를 확인해 보겠습니다",
      )
      assert.equal(await bubbles(page, "T113 쓰는 동안 온 손님 글"), 1)
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  it("T-112 R-103 중복 표시 — 내 답장(보낸 응답 + 같은 메시지의 이벤트) · 손님이 같은 글을 다시 보냄(같은 clientId) · 끊긴 동안 온 글(Last-Event-ID로 이어 받음) → 말풍선마다 한 번", async () => {
    const { page, errors, net } = await newPage()
    /** @type {import("puppeteer").HTTPRequest[]} */
    const held = []
    /** 손님 표지 글이 보이면 그 앞 이벤트는 모두 지나감(스트림은 차례대로) @param {string} mark */
    const settle = async (mark) => {
      await visitorSay(v, mark)
      await appear(mark)
    }
    /** 그 글이 보일 때까지(하나 이상 — 둘이 되는 옛 꼴이 기다림 시간 초과가 아니라 수 단언으로 빨강이게) @param {string} body */
    const appear = (body) =>
      until(async () => (await bubbles(page, body)) >= 1, { what: body })
    const v = await visitorNew("T112 첫 글")
    try {
      await login(page)
      await phase(page, null)
      await until(async () => (await rowIds(page))[0] === v.conversationId, {
        what: "새 문의가 맨 위",
      })
      await page.click(`a.s-item[data-id="${v.conversationId}"]`)
      await appear("T112 첫 글")

      // ① 내 답장 — 보낸 응답으로 그린 뒤 같은 메시지의 이벤트가 옴
      await page.type(".a-reply textarea", "T112 내 답장")
      await page.click(".a-reply .s-btn[data-v='primary']")
      await appear("T112 내 답장")
      await settle("T112 표지 하나")
      assert.equal(await bubbles(page, "T112 내 답장"), 1, "내 답장")

      // ② 손님이 응답을 못 받아 같은 글을 다시 보냄(같은 clientId) → 서버가 하나로
      const again = { body: "T112 다시 보낸 글", clientId: crypto.randomUUID() }
      const codes = []
      for (let i = 0; i < 2; i++)
        codes.push(
          (
            await post(
              `/api/w/conversations/${v.conversationId}/messages`,
              again,
              { authorization: `Bearer ${v.token}` },
            )
          ).status,
        )
      assert.deepEqual(codes, [201, 200])
      await appear("T112 다시 보낸 글")
      await settle("T112 표지 둘")
      assert.equal(await bubbles(page, "T112 다시 보낸 글"), 1, "다시 보낸 글")

      // ③ 끊긴 동안 온 글 — 다시 붙는 요청을 붙잡은 채 글 → 풀면 저장분으로 이어 받음(실시간과 겹치지 않음)
      net.hook = (r) => (is(r, STREAM) ? (held.push(r), true) : false)
      writeFileSync(DROP, "")
      await phase(page, "reconnecting")
      await visitorSay(v, "T112 끊긴 동안 글")
      net.hook = null
      for (const r of held.splice(0)) await r.continue().catch(() => {})
      await phase(page, null)
      await appear("T112 끊긴 동안 글")
      await settle("T112 표지 셋")
      assert.equal(await bubbles(page, "T112 끊긴 동안 글"), 1, "끊긴 동안 글")
      assert.equal(await bubbles(page, "T112 첫 글"), 1, "이어 받은 뒤 앞 글")
      assert.deepEqual(errors, [])
    } finally {
      net.hook = null
      for (const r of held.splice(0)) await r.continue().catch(() => {})
      await page.close()
    }
  })

  it("SC-2 스크롤 자리 그대로 — 목록을 내려 본 동안 새 문의가 위에 붙어도 보던 줄이 같은 자리(브라우저 스크롤 고정을 끄고 — Safari처럼)", async () => {
    const { page, errors } = await newPage()
    try {
      await page.setViewport({ width: 1280, height: 420 })
      await login(page)
      await phase(page, null)
      await page.click("#a-tab-all")
      await page.evaluate(() => {
        const sheet = new CSSStyleSheet()
        sheet.replaceSync("* { overflow-anchor: none !important; }")
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
      })
      const list = ".w-col[data-key='list']"
      await until(
        () => page.$eval(list, (e) => e.scrollHeight > e.clientHeight + 200),
        { what: "목록이 스크롤함" },
      )
      /** 목록 칸 위 끝 아래 첫 줄과 그 위치 */
      const firstSeen = () =>
        page.$eval(list, (col) => {
          col.scrollTop = col.scrollTop || 160
          const top = col.getBoundingClientRect().top
          const r = [...col.querySelectorAll("a.s-item")].find(
            (a) => a.getBoundingClientRect().bottom > top,
          )
          return {
            id: /** @type {HTMLElement} */ (r).dataset.id,
            y: Math.round(
              /** @type {HTMLElement} */ (r).getBoundingClientRect().top,
            ),
            st: col.scrollTop,
          }
        })
      const before = await firstSeen()
      assert.ok(before.st > 0)
      const v = await visitorNew("SC2 스크롤 중 새 문의")
      await until(async () => (await rowIds(page))[0] === v.conversationId, {
        what: "새 문의가 맨 위",
      })
      const y = await page.$eval(`a.s-item[data-id="${before.id}"]`, (a) =>
        Math.round(a.getBoundingClientRect().top),
      )
      assert.equal(y, before.y, "보던 줄이 같은 자리")
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  it("T-61 T-80 끊기면 Last-Event-ID로 다시 붙어 끊긴 동안의 글이 한 번 · 다시 연결하는 중 → 연결됨 · 떠나면 닫고 돌아오면 새로 엶", async () => {
    const { page, errors } = await newPage()
    /** 상담원 스트림 서버 로그 수 — 브라우저가 붙이는 Last-Event-ID는 가로채기 머리글에 보이지 않아(2026-12-24 잼) 서버가 이어 줬는지를 본다 @param {string} event */
    const logs = (event) =>
      s.lines.filter((l) => l.event === event && l.detail?.viewer === "agent")
        .length
    try {
      await login(page)
      const v = await visitorNew("T61 첫 글")
      await visit(page, `${s.url}/inbox/c/${v.conversationId}`)
      await seen(page, "T61 첫 글")
      await phase(page, null)
      const resumed = logs("stream.resumed")
      const snapshots = logs("stream.snapshot")

      // 서버가 열린 스트림을 끊음 → 다시 연결하는 중 → 브라우저가 retry 뒤 Last-Event-ID를 싣고 붙음 → 끊긴 동안 글이 한 번
      writeFileSync(DROP, "")
      await phase(page, "reconnecting")
      await visitorSay(v, "T61 끊긴 동안 글")
      await seen(page, "T61 끊긴 동안 글")
      await phase(page, null)
      assert.equal(
        logs("stream.resumed"),
        resumed + 1,
        "Last-Event-ID로 이어 붙음",
      )
      assert.equal(
        logs("stream.snapshot"),
        snapshots,
        "스냅샷을 다시 받지 않음",
      )
      assert.equal(await bubbles(page, "T61 끊긴 동안 글"), 1)

      // 떠남(pagehide) → 서버가 닫힘을 봄 · 돌아옴(pageshow persisted) → 새로 엶(ID 없이 스냅샷) → 떠난 동안 글이 한 번
      const closed = () => logs("stream.closed")
      const closedBefore = closed()
      await page.evaluate(() =>
        dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })),
      )
      await until(() => closed() > closedBefore, {
        what: "떠날 때 스트림을 닫음",
      })
      await visitorSay(v, "T80 떠난 동안 글")
      const resumedBefore = logs("stream.resumed")
      await pageshow(page)
      await seen(page, "T80 떠난 동안 글")
      await phase(page, null)
      assert.equal(
        logs("stream.resumed"),
        resumedBefore,
        "새로 연 스트림은 ID 없이(스냅샷)",
      )

      // 다른 쪽 → 뒤로(no-store라 쪽을 새로 읽음) → 스냅샷으로 같은 대화 · 그동안 글 한 번
      await visit(page, `${s.url}/healthz`)
      await visitorSay(v, "T80 뒤로 동안 글")
      await page.goBack()
      await seen(page, "T80 뒤로 동안 글")
      assert.equal(await bubbles(page, "T61 끊긴 동안 글"), 1)
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  it("T-62 T-64 같은 이벤트를 두 번 받아도 한 번 · 마지막 순번 이하 · 세대가 다른 이벤트는 그리지 않음 · 세대가 바뀌어 고른 대화가 없으면 고름 풂", async () => {
    const { page, errors, net } = await newPage()
    try {
      await login(page)
      const G = "fakegenAAAA1"
      const H = "fakegenBBBB2"
      const at = new Date().toISOString()
      const conv = {
        id: "c_fake62",
        channel: "web",
        status: "waiting",
        customer: "꾸민 손님",
        preview: "T62 첫 글",
        lastMessageAt: at,
        unread: 1,
        messages: [
          {
            id: "m_f1",
            author: "customer",
            agentName: null,
            body: "T62 첫 글",
            createdAt: at,
          },
        ],
      }
      /** @param {string} id @param {string} body */
      const msg = (id, body) => ({
        conversationId: conv.id,
        message: {
          id,
          author: "customer",
          agentName: null,
          body,
          createdAt: at,
        },
      })
      net.hook = (r) =>
        is(r, STREAM)
          ? (respondStream(
              r,
              fakeStream([
                {
                  id: `${G}-5`,
                  type: "snapshot",
                  data: { generation: G, conversations: [conv] },
                },
                {
                  id: `${G}-6`,
                  type: "message.created",
                  data: msg("m_f2", "T62 한 번"),
                },
                {
                  id: `${G}-6`,
                  type: "message.created",
                  data: msg("m_f2", "T62 한 번"),
                },
                {
                  id: `${G}-7`,
                  type: "message.created",
                  data: msg("m_f2", "T62 한 번"),
                },
                {
                  id: `${G}-4`,
                  type: "message.created",
                  data: msg("m_f3", "T62 옛 순번"),
                },
                {
                  id: `${H}-8`,
                  type: "message.created",
                  data: msg("m_f4", "T64 다른 세대"),
                },
                {
                  id: `${G}-9`,
                  type: "message.created",
                  data: msg("m_f5", "T62 끝 표지"),
                },
              ]),
            ),
            true)
          : false
      await visit(page, `${s.url}/inbox/c/${conv.id}`)
      await seen(page, "T62 끝 표지")
      assert.equal(await bubbles(page, "T62 한 번"), 1)
      assert.equal(await bubbles(page, "T62 옛 순번"), 0)
      assert.equal(await bubbles(page, "T64 다른 세대"), 0)
      assert.equal(await bubbles(page, "T62 첫 글"), 1)

      // 새 세대 스냅샷에 고른 대화가 없고 쓰던 글도 없음 → 고름 풂(목록으로)
      net.hook = (r) =>
        is(r, STREAM)
          ? (respondStream(
              r,
              fakeStream([
                {
                  id: `${H}-1`,
                  type: "snapshot",
                  data: { generation: H, conversations: [] },
                },
              ]),
            ),
            true)
          : false
      await pageshow(page)
      await until(() => new URL(page.url()).pathname === "/inbox", {
        what: "고름 풂",
      })
      await until(async () => (await text(page)).includes(T.noneTitle), {
        what: "고른 대화 없음",
      })
      assert.equal(await bubbles(page, "T62 한 번"), 0)
      net.hook = null
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  it("T-65 새로고침 뒤 다시 붙음 → 스냅샷 · 목록 · 고른 줄 · 메시지가 새로고침 전과 같음", async () => {
    const { page, errors } = await newPage()
    try {
      await login(page)
      const first = (await rowIds(page))[0]
      await page.click(`a.s-item[data-id="${first}"]`)
      await shown(page, ".a-msgs .s-msgs .s-msg")
      const snap = async () => ({
        rows: await rowIds(page),
        current: await page.$eval("a.s-item[aria-current='true']", (a) =>
          a.getAttribute("data-id"),
        ),
        msgs: await page.$$eval(".a-msgs .s-bub", (b) =>
          b.map((x) => x.textContent),
        ),
      })
      const before = await snap()
      await page.reload()
      await shown(page, ".a-msgs .s-msgs .s-msg")
      await phase(page, null)
      assert.deepEqual(await snap(), before)
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  it("SC-3 새 글 N개 — 맨 아래를 보고 있으면 따라 내려가고 · 위를 보는 동안 온 글은 단추로 · 누르면 맨 아래", async () => {
    const { page, errors } = await newPage()
    try {
      await login(page)
      const long = await findConversation(page, (c) => c.customer === LONG_NAME)
      await visit(page, `${s.url}/inbox/c/${long.id}`)
      await shown(page, ".a-msgs .s-msgs .s-msg")
      await phase(page, null)
      /** 마지막 말풍선이 메시지 칸 안에 보이는지 */
      const lastVisible = () =>
        page.evaluate(() => {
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
      // 늦게 자리 잡는 크기를 주입(글꼴이 늦게 옴 등 — CI에서 첫 그림 뒤 20px 자라 맨 아래에서 밀려나 다음 글을 따라가지 않던 것) → 붙어 있으면 다시 맨 아래
      await until(lastVisible, { what: "연 뒤 맨 아래" })
      await page.$eval(".a-msgs .s-msgs .s-bub", (b) => {
        ;/** @type {HTMLElement} */ (b).style.paddingBottom = "40px"
      })
      await until(lastVisible, { what: "크기가 자라도 맨 아래" })
      await otherReply(long.id, "SC3 따라 내려감")
      await seen(page, "SC3 따라 내려감")
      await until(lastVisible, { what: "맨 아래를 따라감" })
      const fresh = "#app .w-col[data-key='main'] > .a-slot .s-btn"
      assert.equal(await page.$(fresh), null, "따라가면 단추 없음")

      await scrollLogTop(page)
      await otherReply(long.id, "SC3 단추 글 하나")
      await otherReply(long.id, "SC3 단추 글 둘")
      await seen(page, "SC3 단추 글 둘")
      await until(
        async () =>
          (await page.$eval(fresh, (b) => b.textContent).catch(() => "")) ===
          T.newMessages(2),
        { what: "새 글 2개 단추" },
      )
      assert.equal(
        await lastVisible(),
        false,
        "위를 보는 동안 따라 내려가지 않음",
      )
      await page.click(fresh)
      await until(lastVisible, { what: "누르면 맨 아래" })
      assert.equal(await page.$(fresh), null)
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  for (const theme of /** @type {const} */ (["light", "dark"]))
    it(
      `T-140 T-141 새 상태 화면 × 360 · 768 · 1280 · ${theme === "light" ? "밝음" : "어두움"} — 연결하는 중 · 다시 연결하는 중 · 다시 맞추는 중 · 준비 중 · 거듭 실패(스냅샷 전 · 뒤) · 새 글 N개 · 복구 안 됨`,
      caseBudget(WIDTHS.length),
      async () => {
        const { page, errors, net } = await newPage({ theme })
        /** 붙잡은 스트림 요청 @type {import("puppeteer").HTTPRequest[]} */
        const held = []
        const hold = () => {
          net.hook = (r) => (is(r, STREAM) ? (held.push(r), true) : false)
        }
        // 앱이 닫은 요청(EventSource.close)은 이미 끝나 풀 수 없음 — 그 오류만 넘김
        const release = async () => {
          net.hook = null
          for (const r of held.splice(0)) await r.continue().catch(() => {})
        }
        /** @param {string} what */
        const clean = async (what) =>
          assert.deepEqual(await screenProblems(page), [], `${what} ${theme}`)
        try {
          await login(page)
          const long = await findConversation(
            page,
            (c) => c.customer === LONG_NAME,
          )
          for (const width of WIDTHS) {
            await page.setViewport({ width, height: 800 })
            const at = `${width}`

            // 연결하는 중(스냅샷 전 — 목록은 줄 모양 자리 표시)
            hold()
            await visit(page, `${s.url}/inbox`)
            await phase(page, "connecting")
            await shown(page, "#a-list .s-skel")
            await clean(`연결하는 중 ${at}`)
            await release()
            await phase(page, null)

            // 거듭 실패 — 스냅샷 전(목록 자리에 「문의를 불러오지 못했습니다」 · 띠에 다시 시도)
            net.hook = (r) =>
              is(r, STREAM)
                ? (r.respond({ status: 500, body: "" }), true)
                : false
            await visit(page, `${s.url}/inbox`)
            await phase(page, "failing")
            await until(async () => (await text(page)).includes(T.listFailed), {
              what: "목록 오류",
            })
            await clean(`거듭 실패(스냅샷 전) ${at}`)
            // 고장을 거두지 않고 붙잡기로 — 거두면 앱이 스스로 다시 붙어 누를 단추가 바뀜(위생 ⑫)
            hold()
            await page.click(".w-top > .s-banner .s-btn")
            await release()
            await phase(page, null)
            await shown(page, "a.s-item")

            // 대화를 연 채로 — 다시 연결하는 중(끊김 · 다시 붙는 요청을 붙잡음)
            await visit(page, `${s.url}/inbox/c/${long.id}`)
            await shown(page, ".a-msgs .s-msgs .s-msg")
            await phase(page, null)
            hold()
            writeFileSync(DROP, "")
            await phase(page, "reconnecting")
            await clean(`다시 연결하는 중 ${at}`)
            await release()
            await phase(page, null)

            // 다시 맞추는 중(새로 연 연결이 스냅샷을 주기 전)
            hold()
            await pageshow(page)
            await phase(page, "resync")
            await clean(`다시 맞추는 중 ${at}`)
            await release()
            await phase(page, null)

            // 준비 중(503 — 스트림 실패를 세션에 물으니 준비 중)
            net.hook = (r) => {
              if (is(r, STREAM))
                return (r.respond({ status: 503, body: "" }), true)
              if (is(r, "/api/session"))
                return (
                  r.respond({
                    status: 503,
                    contentType: "application/json",
                    body: JSON.stringify({ error: "not_ready" }),
                  }),
                  true
                )
              return false
            }
            await pageshow(page)
            await phase(page, "notReady")
            await clean(`준비 중 ${at}`)

            // 거듭 실패 — 스냅샷 뒤(목록 · 대화는 그대로 · 띠만)
            net.hook = (r) =>
              is(r, STREAM)
                ? (r.respond({ status: 500, body: "" }), true)
                : false
            await phase(page, "failing")
            assert.ok((await text(page)).includes(T.failed))
            await clean(`거듭 실패(스냅샷 뒤) ${at}`)
            hold()
            await page.click(".w-top > .s-banner .s-btn")
            await release()
            await phase(page, null)

            // 새 글 N개(위를 보는 동안 다른 탭의 답장)
            await scrollLogTop(page)
            await otherReply(long.id, `상태 새 글 ${theme} ${at}`)
            await seen(page, `상태 새 글 ${theme} ${at}`)
            await shown(page, "#app .w-col[data-key='main'] > .a-slot .s-btn")
            await clean(`새 글 N개 ${at}`)

            // 복구 안 됨 — 쓰던 글이 있는 대화가 새 세대 스냅샷에 없음(쪽 안에서 세대가 바뀜)
            await page.type(".a-reply textarea", "복구 안 됨 시험 글")
            const G = "fakegenCCCC3"
            net.hook = (r) =>
              is(r, STREAM)
                ? (respondStream(
                    r,
                    fakeStream([
                      {
                        id: `${G}-1`,
                        type: "snapshot",
                        data: { generation: G, conversations: [] },
                      },
                    ]),
                  ),
                  true)
                : false
            await pageshow(page)
            await shown(page, ".a-slot .s-banner[data-lost]")
            await clean(`복구 안 됨 ${at}`)
            net.hook = null
            // 다음 폭은 새 쪽 읽기 — 쓰던 글을 지워 복구 안 됨을 끔
            await page.evaluate(() => sessionStorage.clear())
          }
          assert.deepEqual(errors, [])
        } finally {
          await page.close()
        }
      },
    )
})

describe("다른 탭의 계정 바뀜(E17 · 결함 원인 점검 C-037 꼴 30)", () => {
  it("T-206 같은 브라우저의 다른 탭에서 다른 고객사 계정으로 다시 로그인 → 열어 둔 인박스가 지금 계정으로 새로 읽음(옛 화면에 다른 고객사 이벤트를 잇지 않음)", async () => {
    const A = await newPage()
    const B = await newPage()
    try {
      await A.page.bringToFront()
      await login(A.page)
      const before = await getJson(A.page, "/api/session")
      // 같은 맥락(쿠키를 함께 씀)의 다른 탭에서 고객사 B 계정으로
      await B.page.bringToFront()
      await visit(B.page, `${s.url}/login`)
      await shown(B.page, 'button[data-account="agent-b"]')
      await fontsReady(B.page)
      await B.page.click('button[data-account="agent-b"]')
      await shown(B.page, "a.s-item")
      await fontsReady(B.page)
      const now = await getJson(B.page, "/api/session")
      assert.notEqual(now.tenant.name, before.tenant.name)
      // 열어 둔 탭: 옛 세션 스트림이 닫힘 → 새 쿠키로 다시 붙음 → 409 → 지금 계정으로 새로 읽음
      await A.page.bringToFront()
      await until(
        async () => {
          // 새로 읽는 동안(실행 맥락이 바뀜) 던지는 오류는 「아직」(kit present와 같은 꼴)
          const t = await text(A.page).catch(() => "")
          return t.includes(now.tenant.name) && !t.includes(before.tenant.name)
        },
        { what: "열어 둔 탭이 지금 계정의 인박스로", timeoutMs: 20_000 },
      )
      assert.deepEqual(A.errors, [])
      assert.deepEqual(B.errors, [])
    } finally {
      await A.page.close()
      await B.page.close()
    }
  })
})

describe("서버가 다시 뜸(T-70 · T-77 — 서버를 바꾸므로 마지막)", () => {
  it("T-70 T-77 T-141 준비 중 띠 → 다시 뜬 서버는 세션을 모름 → 로그인 → 돌아오면 원래 대화 표시 · 쓰던 글 남음 · 보내기 막힘 · 다른 대화로 안 감 · 옛 세대 글 없음", async () => {
    const { page, errors } = await newPage()
    /** 답장 요청(막힌 동안 나가면 안 됨) @type {string[]} */
    const sends = []
    page.on("request", (r) => {
      if (
        r.method() === "POST" &&
        /\/messages$/.test(new URL(r.url()).pathname)
      )
        sends.push(r.url())
    })
    const dir = mkdtempSync(join(tmpdir(), "scs-hold-"))
    try {
      await login(page)
      const v = await visitorNew("T77 손님 첫 글")
      await visit(page, `${s.url}/inbox/c/${v.conversationId}`)
      await seen(page, "T77 손님 첫 글")
      const detail = await getJson(
        page,
        `/api/inbox/conversations/${v.conversationId}`,
      )
      const draft = "T77 쓰던 답장"
      await page.type(".a-reply textarea", draft)

      // 같은 포트 · 새 DB로 다시 띄우되 채우기에서 머물게(준비 중 503)
      const go = join(dir, "go")
      await s.stop()
      s = await startServer({
        port: PORT,
        env: { ...ENV, SCS_FAULT_FILL: `hold:${go}` },
      })
      await s.waitEvent("boot.listen")
      await phase(page, "notReady")
      assert.ok((await text(page)).includes(T.notReady))
      writeFileSync(go, "")
      await s.waitEvent("boot.api_open")

      // 세션이 없음 → 로그인(돌아올 주소) → 같은 주소로 돌아옴
      await until(() => new URL(page.url()).pathname === "/login", {
        what: "로그인으로",
      })
      assert.equal(
        new URL(page.url()).searchParams.get("next"),
        `/inbox/c/${v.conversationId}`,
      )
      // 다시 뜬 서버가 세션을 모름 → 「세션이 끝났습니다」 띠(SC-1)
      assert.equal(new URL(page.url()).searchParams.get("ended"), "1")
      await shown(page, 'button[data-account="agent-a"]')
      assert.equal(
        await page.$eval(".a-slot .s-banner", (e) => e.textContent),
        T.loginEnded,
      )
      await page.click('button[data-account="agent-a"]')
      await shown(page, ".a-slot .s-banner[data-lost]")
      await fontsReady(page)
      const lost = await page.$eval(
        ".a-slot .s-banner[data-lost]",
        (b) => b.textContent ?? "",
      )
      assert.ok(lost.startsWith(`원래 대화: ${detail.customer} · `), lost)
      assert.ok(lost.includes(T.lostHint))
      const box = await page.$eval(".a-reply", (b) => ({
        value: /** @type {HTMLTextAreaElement} */ (b.querySelector("textarea"))
          .value,
        disabled: /** @type {HTMLButtonElement} */ (
          b.querySelector(".s-btn[data-v='primary']")
        ).disabled,
      }))
      assert.deepEqual(box, { value: draft, disabled: true })
      await page.focus(".a-reply textarea")
      await page.keyboard.down("Control")
      await page.keyboard.press("Enter")
      await page.keyboard.up("Control")
      assert.deepEqual(sends, [], "막힌 동안 보내지 않음")

      // 옛 세대 글 · 줄이 없음(T-70) · 다른 대화로 가도 쓰던 글이 따라가지 않음 · 돌아오면 그대로
      assert.equal((await text(page)).includes("T77 손님 첫 글"), false)
      assert.equal((await rowIds(page)).includes(v.conversationId), false)
      const other = (await rowIds(page))[0]
      await page.click(`a.s-item[data-id="${other}"]`)
      await shown(page, ".a-msgs .s-msgs .s-msg")
      assert.equal(
        await page.$eval(
          ".a-reply textarea",
          (t) => /** @type {HTMLTextAreaElement} */ (t).value,
        ),
        "",
      )
      await page.goBack()
      await shown(page, ".a-slot .s-banner[data-lost]")
      assert.equal(
        await page.$eval(
          ".a-reply textarea",
          (t) => /** @type {HTMLTextAreaElement} */ (t).value,
        ),
        draft,
      )
      assert.deepEqual(sends, [])
      assert.deepEqual(errors, [])
    } finally {
      rmSync(dir, { recursive: true, force: true })
      await page.close()
    }
  })
})

describe("서버가 잠듦(T-115 — 시험 앞단 · 서버를 바꾸므로 마지막)", () => {
  /** @type {Awaited<ReturnType<typeof startSleepProxy>>} */
  let px
  before(async () => {
    // 앞단이 같은 포트(PORT)에서 받음 — 이 파일의 도우미(login · visitorNew)가 쓰는 s.url과 주소가 같다
    await s.stop()
    px = await startSleepProxy({
      port: PORT,
      backendPort: SLEEP_BACKEND_PORT,
      env: ENV,
      idleMs: null,
      wakeDelayMs: 1500,
    })
  })
  after(async () => {
    await px?.stop()
  })

  /**
   * 잠든 뒤 — 「다시 연결하는 중」 → 깨어남(새 세대) → 세션이 없어 로그인 → 돌아오면 원래 대화 안내 · 쓰던 글 남음
   * @param {import("puppeteer").Page} page @param {number} wakesBefore @param {string} draft @param {number} [timeoutMs] 끊김을 알아채기까지
   */
  async function afterWake(page, wakesBefore, draft, timeoutMs) {
    /** 지나간 띠(실패 글에 실음 — 어느 띠를 거쳤는지) @type {Set<string | null>} */
    const passed = new Set()
    await until(
      async () => {
        const b = await bandOf(page)
        passed.add(b)
        return b === "reconnecting"
      },
      {
        what: `연결 띠 reconnecting(깨어나는 동안 · 지나간 띠 ${[...passed].join(",")})`,
        ...(timeoutMs ? { timeoutMs } : {}),
      },
    ).catch((e) => {
      throw new Error(
        `${e.message} — 지나간 띠: ${[...passed].join(" → ")} · 주소 ${new URL(page.url()).pathname}`,
      )
    })
    assert.ok((await text(page)).includes(T.reconnecting))
    await until(() => px.stats.wakes === wakesBefore + 1, {
      what: "깨어남",
    })
    assert.notEqual(px.generations.at(-1), px.generations.at(-2), "새 세대")
    await until(() => new URL(page.url()).pathname === "/login", {
      what: "로그인으로",
    })
    assert.equal(new URL(page.url()).searchParams.get("ended"), "1")
    await shown(page, 'button[data-account="agent-a"]')
    await page.click('button[data-account="agent-a"]')
    await shown(page, ".a-slot .s-banner[data-lost]")
    await fontsReady(page)
    assert.equal(await bandOf(page), null, "새 세대 스냅샷 뒤 연결됨")
    assert.equal(
      await page.$eval(
        ".a-reply textarea",
        (t) => /** @type {HTMLTextAreaElement} */ (t).value,
      ),
      draft,
    )
  }

  it("T-115 E81 E84 끊음 꼴 — 핑이 흘러도 들어오는 요청이 없으면 잠듦 → 「다시 연결하는 중」 → 다시 붙는 요청이 깨움 → 새 세대 · 다시 로그인 · 쓰던 글 남음", async () => {
    const { page, errors } = await newPage()
    try {
      await login(page)
      const v = await visitorNew("T115 끊음 손님 첫 글")
      await visit(page, `${s.url}/inbox/c/${v.conversationId}`)
      await seen(page, "T115 끊음 손님 첫 글")
      await phase(page, null)
      const draft = "T115 끊음 쓰던 답장"
      await page.type(".a-reply textarea", draft)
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
      await afterWake(page, wakes, draft)
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  it("T-115 E46 조용함 꼴 — 연결을 열어 둔 채 서버가 멈춤 → 25초 감시가 알아챔 → 「다시 연결하는 중」 → 깨움 → 다시 로그인 · 쓰던 글 남음", async () => {
    const { page, errors } = await newPage()
    try {
      await login(page)
      const v = await visitorNew("T115 조용함 손님 첫 글")
      await visit(page, `${s.url}/inbox/c/${v.conversationId}`)
      await seen(page, "T115 조용함 손님 첫 글")
      await phase(page, null)
      const draft = "T115 조용함 쓰던 답장"
      await page.type(".a-reply textarea", draft)
      const wakes = px.stats.wakes
      await px.fallAsleep("silent")
      // 끊긴 줄 모르는 동안은 띠가 없음 — 감시(25초)가 알아챈 뒤 다시 엶
      assert.equal(await bandOf(page), null)
      await afterWake(page, wakes, draft, 35_000)
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })
})
