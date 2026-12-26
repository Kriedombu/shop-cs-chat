// SC-3.1 답변 후보 판을 실제 Chrome으로(순서 B6 · 계획 3-F ③ · 판정 표 U1 – U6)
//   실제 경로: 실제 모드 서버(가짜 모델 서버 — test/helpers/fake-anthropic.mjs · 키는 실행마다 무작위) · 모의 모드 서버(공개 배포와 같음)
//     받기 → 고르기 → 고치기 → 보내기 → 「고쳐 보냄」 · 「그대로 보냄」(다른 탭에도) · 받기만 · 「바꿀까요」 · 받는 도중 대화 바꿈 · 새로고침 뒤 참조 · 오류 · 일부 · 모드 표시 · 키보드만으로
//   상태 그림(T-140 T-141 T-145): 세 폭 × 밝음/어두움 — 응답은 꾸민 응답(요청 가로채기)으로 만든다(상담원마다 1분 10번 한도 — 실제 호출은 시험마다 셈)
//   자동 분류 태그 상태(B12 — T-132 T-133): 가짜 모델 서버의 분류 모드(붙잡음 · 500)로 분류하는 중 · 실패를 만듦
// 포트 4337(실제 모드) · 4338(모의 모드 — 결정 D-010). 기다림은 조건이 설 때까지 다시 봄(until.mjs) · 화면 글은 문구 파일 값으로 단언(T-144)
import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { after, before, describe, it } from "node:test"
import { COPY } from "../../src/copy.js"
import { DRAFTS, startFakeAnthropic } from "../helpers/fake-anthropic.mjs"
import { startServer } from "../helpers/server.mjs"
import { until } from "../helpers/until.mjs"
import { visitorNew } from "../helpers/visitor.mjs"
import { caseBudget } from "./budget.mjs"
import { fontsReady, launch, openPage, visit } from "./browser.mjs"
import { screenProblems } from "./render.mjs"

const PORT = 4337
const MOCK_PORT = 4338
const S = COPY.suggest
const WIDTHS = [360, 768, 1280]
const LONG_NAME = "김하늘별빛바다구름산들바람"
const OPENER = '.a-reply button[data-act="suggest"]'
const ITEM = ".a-sug .s-li"
const TA = ".a-reply textarea"
const SEND = ".a-reply .s-btn[data-v='primary']"

// 가짜 모델 서버 — 파일 끝에 도우미가 닫음
const fake = await startFakeAnthropic()
/** @type {Awaited<ReturnType<typeof startServer>>} */
let s
/** @type {Awaited<ReturnType<typeof startServer>>} */
let mock
/** @type {import("puppeteer").Browser} */
let browser
before(async () => {
  ;[s, mock] = await Promise.all([
    startServer({
      port: PORT,
      env: {
        APP_ORIGIN: `http://127.0.0.1:${PORT}`,
        AI_MODE: "live",
        ANTHROPIC_API_KEY: `test-${randomBytes(12).toString("hex")}`,
        ANTHROPIC_BASE_URL: fake.url,
        // 시간 넘김을 짧게(api.md 손잡이) — 가짜 서버 hang은 답하지 않으므로 이 한도가 504를 만듦
        AI_TIMEOUT_MS: "1500",
        // 자동 분류 상태 시험이 방문자 새 대화를 여럿 엶(같은 주소 1분 10번 한도 손잡이 · 운영 아님)
        SCS_WIDGET_OPEN_LIMIT: "1000",
      },
    }),
    startServer({
      port: MOCK_PORT,
      env: { APP_ORIGIN: `http://127.0.0.1:${MOCK_PORT}` },
    }),
  ])
  await Promise.all([
    s.waitEvent("boot.api_open"),
    mock.waitEvent("boot.api_open"),
  ])
  browser = await launch()
})
after(async () => {
  await browser?.close()
  await Promise.all([s?.stop(), mock?.stop()])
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
  // 응답 상태(4xx · 5xx)를 브라우저가 찍는 줄은 뺌 — 상태는 시험이 따로 단언한다
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().startsWith("Failed to load resource"))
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

/** 후보 받기 요청인지 @param {import("puppeteer").HTTPRequest} r */
const isSuggest = (r) =>
  r.method() === "POST" &&
  /^\/api\/inbox\/conversations\/[^/]+\/suggestions$/.test(
    new URL(r.url()).pathname,
  )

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

/** @param {import("puppeteer").Page} page @param {string} sel */
const gone = (page, sel) =>
  until(async () => !(await page.$(sel)), { what: `${sel} 없음` })

/** @param {import("puppeteer").Page} page @param {string} sel */
const textOf = (page, sel) =>
  page.$eval(sel, (e) => /** @type {HTMLElement} */ (e).innerText)

/** 로그인 단추는 계정 값으로 고른다(시험 위생 ⑥) @param {import("puppeteer").Page} page @param {string} base @param {string} [account] */
async function login(page, base, account = "agent-a") {
  await visit(page, `${base}/login`)
  await shown(page, `button[data-account="${account}"]`)
  await page.click(`button[data-account="${account}"]`)
  await shown(page, "a.s-item")
  await fontsReady(page)
}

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

/** 대화 상세(쪽 안 세션) @param {import("puppeteer").Page} page @param {string} id */
const detail = (page, id) =>
  page.evaluate(
    async (i) => (await fetch(`/api/inbox/conversations/${i}`)).json(),
    id,
  )

/** 대화를 열고 답장 칸 · 받기 단추가 보일 때까지 @param {import("puppeteer").Page} page @param {string} base @param {string} id */
async function openConv(page, base, id) {
  await visit(page, `${base}/inbox/c/${id}`)
  await shown(page, ".a-msgs .s-msgs .s-msg")
  await shown(page, OPENER)
}

/** 받기를 누르고 후보 판이 다 그려질 때까지(후보 줄 수) @param {import("puppeteer").Page} page @param {number} n */
async function getSuggestions(page, n = 3) {
  await page.click(OPENER)
  await until(async () => (await page.$$(ITEM)).length === n, {
    what: `후보 ${n}개`,
  })
}

/** 답장 칸 글 @param {import("puppeteer").Page} page */
const draftOf = (page) =>
  page.$eval(TA, (e) => /** @type {HTMLTextAreaElement} */ (e).value)

/** 후보 판의 머리 글(모드 표시 포함) · 후보 줄의 접근 이름 @param {import("puppeteer").Page} page */
const panelOf = (page) =>
  page.$eval(".a-sug", (e) => ({
    head: /** @type {HTMLElement} */ (e.firstElementChild).innerText,
    names: [...e.querySelectorAll(".s-li .s-ln")].map((x) => x.textContent),
    bodies: [...e.querySelectorAll(".s-li .s-ld")].map((x) => x.textContent),
    busy: e.getAttribute("aria-busy"),
  }))

/** 이 글의 메시지 아래 표시(없으면 null) @param {import("puppeteer").Page} page @param {string} body */
const footOf = (page, body) =>
  page.$$eval(
    ".a-msgs .s-msg",
    (rows, t) => {
      const row = rows.find((r) => r.querySelector(".s-bub")?.textContent === t)
      return row ? (row.querySelector(".s-mf")?.textContent ?? "") : null
    },
    body,
  )

/** 답장 칸을 비우고 이 글을 씀 @param {import("puppeteer").Page} page @param {string} t */
async function typeReply(page, t) {
  await page.$eval(TA, (e) => {
    const ta = /** @type {HTMLTextAreaElement} */ (e)
    ta.value = ""
    ta.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await page.type(TA, t)
}

/** 받기 단추의 도는 표시 수 · 아이콘 이름 @param {import("puppeteer").Page} page */
const marksOf = (page) =>
  page.$eval(OPENER, (b) => [
    b.querySelectorAll(".s-spin").length,
    [...b.querySelectorAll("svg.s-i")].map(
      (i) => /** @type {SVGElement} */ (i).dataset.i,
    ),
  ])

/** 확인 창이 열렸는지 @param {import("puppeteer").Page} page */
const dialogOpen = (page) =>
  page
    .$eval("dialog.a-dialog", (d) => /** @type {HTMLDialogElement} */ (d).open)
    .catch(() => false)

/** 초점이 든 요소 설명(답장 칸 · 받기 단추 · 그 밖) @param {import("puppeteer").Page} page */
const focusOf = (page) =>
  page.evaluate(() => {
    const a = document.activeElement
    if (!a) return ""
    if (a.matches(".a-reply textarea")) return "textarea"
    if (a.matches('button[data-act="suggest"]')) return "opener"
    return a.getAttribute("aria-label") ?? a.textContent ?? a.tagName
  })

describe("Chrome — 답변 후보 판(순서 B6 · 실제 모드 · 가짜 모델 서버)", () => {
  it("T-81 U1 받기 → 고르기 → 고치기 → 보내기 → 「고쳐 보냄」 · 다시 받아 그대로 보냄 → 「그대로 보냄」 · 다른 탭에도 실시간 · 보낸 뒤 판 닫힘", async () => {
    fake.set("ok")
    const { page, errors } = await newPage()
    /** @type {Awaited<ReturnType<typeof newPage>> | null} */
    let tab = null
    try {
      await login(page, s.url)
      const c = await findConversation(page, (x) => x.customer === "박서준")
      await openConv(page, s.url, c.id)
      // 다른 탭(같은 세션)도 같은 대화를 엶. 새 쪽이 앞 탭이 되고 뒤 탭은 그리기가 멈춤 —
      //   Puppeteer click은 그려진 자리를 기다리므로 뒤 탭에서 누르면 멈춤(Runtime.callFunctionOn 시간 넘김). 누를 쪽을 앞으로 · 다른 탭은 읽기만
      tab = await newPage()
      const other = tab
      await openConv(other.page, s.url, c.id)
      await page.bringToFront()

      await getSuggestions(page)
      const p = await panelOf(page)
      assert.ok(p.head.includes(S.title) && p.head.includes(S.live), p.head)
      assert.deepEqual(p.names, [
        S.approaches.direct,
        S.approaches.empathy,
        S.approaches.clarify,
      ])
      assert.deepEqual(p.bodies, [
        DRAFTS.direct,
        DRAFTS.empathy,
        DRAFTS.clarify,
      ])

      // 고르기 — 답장 칸이 비어 있으니 묻지 않고 넣음 · 초점은 답장 칸
      await page.click(`${ITEM}:nth-child(2) .s-btn`)
      await until(async () => (await draftOf(page)) === DRAFTS.empathy, {
        what: "답장 칸에 공감 먼저",
      })
      assert.equal(await dialogOpen(page), false)
      assert.equal(await focusOf(page), "textarea")
      // 고침 → 보내기
      const edited = `${DRAFTS.empathy} 고친 글 T-81`
      await page.type(TA, " 고친 글 T-81")
      await page.click(SEND)
      await until(async () => (await footOf(page, edited)) !== null, {
        what: "보낸 글",
      })
      assert.ok((await footOf(page, edited))?.includes(S.sentEdited))
      await gone(page, ".a-sug")
      assert.equal(await draftOf(page), "")
      // 다른 탭에도 같은 표시(스트림 message.created의 viaSuggestion)
      await until(
        async () =>
          (await footOf(other.page, edited))?.includes(S.sentEdited) === true,
        { what: "다른 탭 고쳐 보냄" },
      )

      // 다시 받아 그대로 보냄(앞뒤 공백만 다름 — 서버가 trim 비교)
      await getSuggestions(page)
      await page.click(`${ITEM}:nth-child(1) .s-btn`)
      await until(async () => (await draftOf(page)) === DRAFTS.direct, {
        what: "답장 칸에 바로 답",
      })
      await page.type(TA, "  ")
      await page.click(SEND)
      await until(
        async () =>
          (await footOf(page, DRAFTS.direct))?.includes(S.sentAsIs) === true,
        { what: "그대로 보냄" },
      )
      await until(
        async () =>
          (await footOf(other.page, DRAFTS.direct))?.includes(S.sentAsIs) ===
          true,
        { what: "다른 탭 그대로 보냄" },
      )
      // 서버 기록도 같은 값(상세)
      const d = await detail(page, c.id)
      const mine = d.messages.filter(
        (/** @type {any} */ m) => m.body === edited || m.body === DRAFTS.direct,
      )
      assert.deepEqual(
        mine.map((/** @type {any} */ m) => m.viaSuggestion),
        ["edited", "as_is"],
      )
      assert.equal(fake.state.hits, 2)
      assert.deepEqual(errors, [])
      assert.deepEqual(other.errors, [])
    } finally {
      await tab?.page.close()
      await page.close()
    }
  })

  it("T-82 받기만 하면 아무것도 보내지 않음 · 후보 닫기 → 받기 단추로 초점 · 후보 없이 보낸 글은 표시 없음", async () => {
    fake.set("ok")
    const { page, errors } = await newPage()
    try {
      await login(page, s.url)
      const c = await findConversation(page, (x) => x.customer === "이도윤")
      await openConv(page, s.url, c.id)
      const before = (await detail(page, c.id)).messages.length
      await getSuggestions(page)
      await page.click(`${ITEM}:nth-child(3) .s-btn`)
      await until(async () => (await draftOf(page)) === DRAFTS.clarify, {
        what: "답장 칸에 확인 질문",
      })
      assert.equal((await detail(page, c.id)).messages.length, before)
      // 닫기
      await page.click(".a-sug .s-ibtn")
      await gone(page, ".a-sug")
      assert.equal(await focusOf(page), "opener")
      // 답장 칸을 모두 지우면 참조도 지움 → 손으로 쓴 글은 표시 없음
      const plain = "후보 없이 쓴 글 T-82"
      await typeReply(page, plain)
      await page.click(SEND)
      await until(async () => (await footOf(page, plain)) !== null, {
        what: "보낸 글",
      })
      assert.equal(await footOf(page, plain), "")
      const last = (await detail(page, c.id)).messages.at(-1)
      assert.equal(last.viaSuggestion, null)
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  it("T-81 T-142 U2 쓰던 글이 있으면 「바꿀까요」 — 그대로 두기(Esc) · 바꾸기 · 같은 글이면 묻지 않음 — 키보드만으로", async () => {
    fake.set("ok")
    const { page, errors } = await newPage()
    try {
      await login(page, s.url)
      const c = await findConversation(page, (x) => x.customer === "최지우")
      await openConv(page, s.url, c.id)
      const mine = "상담원이 쓰던 글 U2"
      await typeReply(page, mine)
      // 받기 단추로 초점 → Enter
      await page.focus(OPENER)
      await page.keyboard.press("Enter")
      await until(async () => (await page.$$(ITEM)).length === 3, {
        what: "후보 셋",
      })
      // 첫 후보의 「답장 칸에 넣기」까지 Tab(닫기 단추 다음)
      await page.focus(".a-sug .s-ibtn")
      await page.keyboard.press("Tab")
      assert.equal(await focusOf(page), `${S.use} · ${S.approaches.direct}`)
      await page.keyboard.press("Enter")
      await until(() => dialogOpen(page), { what: "확인 창" })
      // 초점은 덜 해로운 「그대로 두기」부터
      assert.equal(
        await page.evaluate(() => document.activeElement?.textContent),
        S.keep,
      )
      assert.ok(
        (await textOf(page, "dialog.a-dialog")).includes(S.replaceTitle),
      )
      await page.keyboard.press("Escape")
      await until(async () => !(await dialogOpen(page)), { what: "창 닫힘" })
      assert.equal(await draftOf(page), mine)
      assert.equal(await focusOf(page), `${S.use} · ${S.approaches.direct}`)
      // 다시 → 바꾸기(Tab으로 옮겨 Enter)
      await page.keyboard.press("Enter")
      await until(() => dialogOpen(page), { what: "확인 창" })
      await page.keyboard.press("Tab")
      assert.equal(
        await page.evaluate(() => document.activeElement?.textContent),
        S.replace,
      )
      await page.keyboard.press("Enter")
      await until(async () => (await draftOf(page)) === DRAFTS.direct, {
        what: "바뀐 글",
      })
      assert.equal(await focusOf(page), "textarea")
      // 같은 글을 다시 고르면 묻지 않음
      await page.click(`${ITEM}:nth-child(1) .s-btn`)
      assert.equal(await dialogOpen(page), false)
      assert.equal(await draftOf(page), DRAFTS.direct)
      // Ctrl+Enter로 보냄 → 그대로 보냄
      await page.focus(TA)
      await page.keyboard.down("Control")
      await page.keyboard.press("Enter")
      await page.keyboard.up("Control")
      await until(
        async () =>
          (await footOf(page, DRAFTS.direct))?.includes(S.sentAsIs) === true,
        { what: "그대로 보냄" },
      )
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  it("T-81 U3 받는 도중 다른 대화로 가면 늦게 온 후보는 버림 — 다른 대화의 답장 칸 · 판에 들어가지 않음", async () => {
    fake.set("ok")
    const { page, errors, net } = await newPage()
    try {
      await login(page, s.url)
      const a = await findConversation(page, (x) => x.customer === "강하은")
      // 옮겨 갈 대화는 기본 탭(대기) 목록에 보이는 것
      const b = await findConversation(
        page,
        (x) => x.customer === "방문자 #4755",
      )
      await openConv(page, s.url, a.id)
      // 받기 요청을 붙잡음(늦은 응답)
      /** @type {import("puppeteer").HTTPRequest[]} */
      const held = []
      net.hook = (r) => (isSuggest(r) ? (held.push(r), true) : false)
      await page.click(OPENER)
      await until(async () => held.length === 1, { what: "받기 요청" })
      assert.equal(await textOf(page, OPENER), S.getting, "받는 동안 단추 글")
      // 목록에서 다른 대화로(쪽을 새로 읽지 않음)
      await page.click(`a.s-item[data-id="${b.id}"]`)
      await until(
        async () =>
          (await page.$eval(".a-head .s-title", (e) => e.textContent)) ===
          "방문자 #4755",
        { what: "다른 대화" },
      )
      net.hook = null
      const done = page.waitForResponse((r) => isSuggest(r.request()))
      await held[0].continue()
      const res = await done
      assert.equal(res.status(), 200)
      // 응답을 쪽이 처리한 뒤를 확인 — 뒤에 보낸 요청의 응답이 오면 앞 응답(작은 JSON)의 처리는 끝났음(같은 쪽 · 차례)
      await page.evaluate(async () => {
        await (await fetch("/api/session")).json()
      })
      assert.equal(await page.$(".a-sug"), null)
      assert.equal(await draftOf(page), "")
      assert.equal(await textOf(page, OPENER), S.get)
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  it("T-81 U4 고른 뒤 새로고침 — 쓰던 글 · 고른 참조가 남아 보내면 「고쳐 보냄」", async () => {
    fake.set("ok")
    const { page, errors } = await newPage()
    try {
      await login(page, s.url)
      const c = await findConversation(
        page,
        (x) => x.customer === "방문자 #4790",
      )
      await openConv(page, s.url, c.id)
      await getSuggestions(page)
      await page.click(`${ITEM}:nth-child(2) .s-btn`)
      await until(async () => (await draftOf(page)) === DRAFTS.empathy, {
        what: "답장 칸에 공감 먼저",
      })
      await page.type(TA, " U4")
      await page.reload()
      await shown(page, TA)
      await until(
        async () => (await draftOf(page)) === `${DRAFTS.empathy} U4`,
        {
          what: "새로고침 뒤 쓰던 글",
        },
      )
      await page.click(SEND)
      await until(
        async () =>
          (await footOf(page, `${DRAFTS.empathy} U4`))?.includes(
            S.sentEdited,
          ) === true,
        { what: "고쳐 보냄" },
      )
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  it("T-84 U5 화면 — 키 틀림 · 시간 넘김(「다시」 → 성공) · 모델 오류 · 일부만 · 모의로 바꾸지 않음(고객사 B 상담원)", async () => {
    const { page, errors } = await newPage()
    try {
      await login(page, s.url, "agent-b")
      const c = await findConversation(page, (x) => x.customer === "문가온")
      await openConv(page, s.url, c.id)
      /** 실패 띠 글이 보일 때까지 @param {string} reason */
      const failedWith = (reason) =>
        until(
          async () => {
            const t = await textOf(page, ".a-sug").catch(() => "")
            return t.includes(S.failed) && t.includes(reason)
          },
          { what: reason },
        )
      /** 판에 모드 표시 · 후보가 없음(모의로 바꾸지 않음) */
      const noFallback = async () => {
        const p = await panelOf(page)
        assert.equal(p.names.length, 0)
        assert.ok(!p.head.includes(S.mock) && !p.head.includes(S.live), p.head)
      }

      fake.set("401")
      await page.click(OPENER)
      await failedWith(S.reasons.ai_unavailable)
      await noFallback()
      assert.equal(await page.$(".a-sug .s-banner .s-btn"), null, "다시 없음")

      fake.set("hang")
      await page.click(OPENER)
      await failedWith(S.reasons.ai_timeout)
      await noFallback()
      // 시간 넘김에는 「다시」 → 이번에는 성공
      fake.set("ok")
      await page.click(".a-sug .s-banner .s-btn")
      await until(async () => (await page.$$(ITEM)).length === 3, {
        what: "다시 받은 후보",
      })
      assert.ok((await panelOf(page)).head.includes(S.live))

      fake.set("500")
      await page.click(OPENER)
      await failedWith(S.reasons.ai_failed)
      await noFallback()

      fake.set("partial")
      await page.click(OPENER)
      await until(async () => (await page.$$(ITEM)).length === 2, {
        what: "온 것만",
      })
      const p = await panelOf(page)
      assert.deepEqual(p.names, [S.approaches.direct, S.approaches.clarify])
      assert.ok((await textOf(page, ".a-sug")).includes(S.partial))
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })
})

describe("Chrome — 답변 후보 판(모의 모드 — 공개 배포와 같음)", () => {
  it("T-83 U5 모의 응답 표시 · 접근 셋 · 같은 대화는 같은 후보", async () => {
    const { page, errors } = await newPage()
    try {
      await login(page, mock.url)
      const c = await findConversation(page, (x) => x.customer === "박서준")
      await openConv(page, mock.url, c.id)
      await getSuggestions(page)
      const first = await panelOf(page)
      assert.ok(first.head.includes(S.mock), first.head)
      assert.deepEqual(first.names, [
        S.approaches.direct,
        S.approaches.empathy,
        S.approaches.clarify,
      ])
      await page.click(".a-sug .s-ibtn")
      await gone(page, ".a-sug")
      await getSuggestions(page)
      assert.deepEqual((await panelOf(page)).bodies, first.bodies)
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })
})

/** 꾸민 후보 응답 @param {"mock" | "live"} mode @param {boolean} partial @param {string} [longBody] */
const fakeSuggestions = (mode, partial, longBody) => ({
  runId: "sr_fake",
  mode,
  partial,
  items: (partial
    ? ["direct", "clarify"]
    : ["direct", "empathy", "clarify"]
  ).map((approach, i) => ({
    index: partial && i === 1 ? 2 : i,
    approach,
    body: longBody ?? DRAFTS[/** @type {keyof typeof DRAFTS} */ (approach)],
  })),
})

/**
 * 그 대화에 「고쳐 보냄」 · 「그대로 보냄」 메시지가 없으면 만듦(쪽 안 세션으로 API — 후보 받기 1번 · 한 실행을 둘에 씀 · A8)
 * @param {import("puppeteer").Page} page @param {string} id
 */
async function ensureSent(page, id) {
  const vias = (await detail(page, id)).messages.map(
    (/** @type {any} */ m) => m.viaSuggestion,
  )
  if (vias.includes("edited") && vias.includes("as_is")) return
  const made = await page.evaluate(async (i) => {
    const post = (/** @type {string} */ path, /** @type {unknown} */ body) =>
      fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      })
    const run = await (
      await post(`/api/inbox/conversations/${i}/suggestions`, {})
    ).json()
    const out = []
    for (const [index, body] of [
      [0, run.items[0].body],
      [1, `${run.items[1].body} 고침`],
    ])
      out.push(
        (
          await post(`/api/inbox/conversations/${i}/messages`, {
            body,
            clientId: crypto.randomUUID(),
            suggestion: { runId: run.runId, index },
          })
        ).status,
      )
    return out
  }, id)
  assert.deepEqual(made, [201, 201])
}

/** @param {import("puppeteer").HTTPRequest} r @param {number} status @param {unknown} body @param {Record<string, string>} [headers] */
const respondJson = (r, status, body, headers = {}) =>
  r.respond({
    status,
    contentType: "application/json",
    headers,
    body: JSON.stringify(body),
  })

describe("Chrome — 답변 후보 판 상태 화면(T-140 T-141 T-145)", () => {
  for (const theme of /** @type {const} */ (["light", "dark"]))
    it(
      `T-140 T-141 T-145 SC-3.1 상태 × 360 · 768 · 1280 · ${theme === "light" ? "밝음" : "어두움"} — 기본 · 로딩 · 성공(모의 · 실제) · 일부 · 오류 셋 · 거절 · 「바꿀까요」 · 보낸 표시 · 긴 이름 · 긴 글`,
      caseBudget(WIDTHS.length),
      async () => {
        const { page, errors, net } = await newPage({ theme })
        /** @param {string} what */
        const clean = async (what) =>
          assert.deepEqual(await screenProblems(page), [], `${what} ${theme}`)
        /** 다음 받기 요청에 이 응답 @param {(r: import("puppeteer").HTTPRequest) => void} answer */
        const answerNext = (answer) => {
          net.hook = (r) => (isSuggest(r) ? (answer(r), true) : false)
        }
        try {
          // 보낸 표시가 있는 대화 — 이 시험이 만듦(다른 시험에 기대지 않음)
          await login(page, s.url)
          fake.set("ok")
          const sent = await findConversation(
            page,
            (x) => x.customer === "방문자 #4821",
          )
          await ensureSent(page, sent.id)
          const long = await findConversation(
            page,
            (c) => c.customer === LONG_NAME,
          )
          const LONG_BODY = `${"긴 후보 글입니다. ".repeat(180)}끝`.slice(
            0,
            2000,
          )
          for (const width of WIDTHS) {
            await page.setViewport({ width, height: 800 })
            const at = `${width}`

            // 보낸 표시(고쳐 보냄 · 그대로 보냄)
            await openConv(page, s.url, sent.id)
            await shown(page, ".a-msgs .s-mf .s-text")
            await clean(`보낸 표시 ${at}`)

            // 기본(받기 단추) — 긴 이름 대화
            await openConv(page, s.url, long.id)
            await clean(`기본 ${at}`)

            // 로딩(요청을 붙잡음)
            /** @type {import("puppeteer").HTTPRequest[]} */
            const held = []
            net.hook = (r) => (isSuggest(r) ? (held.push(r), true) : false)
            await page.click(OPENER)
            await until(async () => held.length === 1, { what: "받기 요청" })
            await shown(page, ".a-sug[aria-busy='true'] .s-skel")
            assert.equal(
              await page.$eval(
                OPENER,
                (b) => /** @type {HTMLButtonElement} */ (b).disabled,
              ),
              true,
            )
            // 아이콘 자리는 도는 표시 하나(시안 C 로딩 — 부품 busy 꼴)
            assert.deepEqual(await marksOf(page), [1, []], `로딩 단추 ${at}`)
            await clean(`로딩 ${at}`)
            // 성공(모의) · 긴 글
            await respondJson(
              held[0],
              200,
              fakeSuggestions("mock", false, LONG_BODY),
            )
            await until(async () => (await page.$$(ITEM)).length === 3, {
              what: "후보 셋",
            })
            assert.ok((await panelOf(page)).head.includes(S.mock))
            assert.deepEqual(
              await marksOf(page),
              [0, ["sparkles"]],
              `받은 뒤 단추 ${at}`,
            )
            await clean(`성공 모의 긴 글 ${at}`)

            // 「바꿀까요」 확인 창
            await typeReply(page, "쓰던 글 상태 화면")
            await page.click(`${ITEM}:nth-child(1) .s-btn`)
            await until(() => dialogOpen(page), { what: "확인 창" })
            await clean(`바꿀까요 ${at}`)
            await page.keyboard.press("Escape")
            await until(async () => !(await dialogOpen(page)), {
              what: "창 닫힘",
            })

            // 성공(실제 모드) + 일부만
            answerNext((r) =>
              respondJson(r, 200, fakeSuggestions("live", true)),
            )
            await page.click(OPENER)
            await until(async () => (await page.$$(ITEM)).length === 2, {
              what: "후보 둘",
            })
            assert.ok((await panelOf(page)).head.includes(S.live))
            assert.ok((await textOf(page, ".a-sug")).includes(S.partial))
            await clean(`성공 + 경고 실제 ${at}`)

            // 오류 셋
            for (const [status, code] of /** @type {const} */ ([
              [503, "ai_unavailable"],
              [504, "ai_timeout"],
              [502, "ai_failed"],
            ])) {
              answerNext((r) =>
                respondJson(r, status, {
                  error: code,
                  message: COPY.errors[code],
                }),
              )
              await page.click(OPENER)
              await until(
                async () =>
                  (await textOf(page, ".a-sug").catch(() => "")).includes(
                    S.reasons[code],
                  ),
                { what: code },
              )
              await clean(`오류 ${code} ${at}`)
            }

            // 거절(빈도 한도) — Retry-After 동안 받기 단추 막힘 → 지나면 풀림
            answerNext((r) =>
              respondJson(
                r,
                429,
                {
                  error: "rate_limited",
                  message: COPY.errors.rate_limited,
                  retryAfter: 1,
                },
                { "Retry-After": "1" },
              ),
            )
            await page.click(OPENER)
            await until(
              async () =>
                (await textOf(page, ".a-sug").catch(() => "")).includes(
                  S.rateLimited,
                ),
              { what: "거절" },
            )
            assert.equal(
              await page.$eval(
                OPENER,
                (b) => /** @type {HTMLButtonElement} */ (b).disabled,
              ),
              true,
            )
            await clean(`거절 ${at}`)
            await until(
              () =>
                page.$eval(
                  OPENER,
                  (b) => !(/** @type {HTMLButtonElement} */ (b).disabled),
                ),
              { what: "받기 단추 풀림" },
            )
            await page.click(".a-sug .s-ibtn")
            net.hook = null
            await gone(page, ".a-sug")
            // 다음 폭은 쓰던 글 없이
            await page.evaluate(() => sessionStorage.clear())
          }
          assert.deepEqual(errors, [])
        } finally {
          await page.close()
        }
      },
    )
})

// ───── SC-3.4 자동 분류 태그 상태(순서 B12 · 결정 D-049 — 실제 모드 · 가짜 모델 서버) ─────

const TG = COPY.tags

describe("Chrome — 자동 분류 태그 상태(T-132 T-133 · 실제 모드)", () => {
  for (const theme of /** @type {const} */ (["light", "dark"]))
    it(
      `T-132 T-133 T-140 T-141 SC-3.4 상태 × 360 · 768 · 1280 · ${theme === "light" ? "밝음" : "어두움"} — 분류하는 중(목록 줄 · 대화 머리) → 실시간으로 붙음(모의 분류 표시 없음) · 분류하지 못했습니다`,
      caseBudget(WIDTHS.length),
      async () => {
        const { page, errors } = await newPage({ theme })
        /** @param {string} what */
        const clean = async (what) =>
          assert.deepEqual(await screenProblems(page), [], `${what} ${theme}`)
        try {
          await login(page, s.url)
          for (const width of WIDTHS) {
            await page.setViewport({ width, height: 800 })
            const at = `${width}`
            // 분류하는 중 — 가짜 모델 서버가 분류 응답을 붙잡음
            fake.setTag("hold", "refund")
            const id = (
              await visitorNew(s.url, `T132 환불 문의 ${at} ${theme}`)
            ).conversationId
            await until(() => fake.state.tagHits === 1, {
              what: "분류 요청(붙잡음)",
            })
            const row = `a.s-item[data-id="${id}"]`
            await visit(page, `${s.url}/inbox`)
            await shown(page, `${row} .s-badge[data-tag="pending"]`)
            assert.equal(
              await page.$eval(
                `${row} .s-badge[data-tag="pending"]`,
                (e) => e.textContent,
              ),
              TG.pending,
            )
            await clean(`분류하는 중 목록 ${at}`)
            await openConv(page, s.url, id)
            await shown(page, '.a-head .s-badge[data-tag="pending"]')
            await clean(`분류하는 중 머리 ${at}`)
            // 풀면 실시간으로 붙음 — 실제 모드라 「모의 분류」 없음
            fake.releaseTags()
            await shown(page, '.a-head .s-badge[data-tag="refund"]')
            assert.ok(
              !(
                await page.$eval(
                  ".a-head",
                  (e) => /** @type {HTMLElement} */ (e).innerText,
                )
              ).includes(TG.mock),
            )
            await clean(`분류됨 ${at}`)
            // 분류하지 못했습니다 — 모델 오류(모의 규칙으로 바꾸지 않음)
            fake.setTag("500")
            const bad = (
              await visitorNew(
                s.url,
                `T133 주문을 취소하고 싶습니다 ${at} ${theme}`,
              )
            ).conversationId
            await openConv(page, s.url, bad)
            await shown(page, '.a-head .s-badge[data-tag="failed"]')
            assert.equal(
              await page.$eval(
                '.a-head .s-badge[data-tag="failed"]',
                (e) => e.textContent,
              ),
              TG.failed,
            )
            assert.equal(
              await page.$('.a-head .s-badge[data-tag="cancel"]'),
              null,
            )
            await clean(`분류하지 못했습니다 머리 ${at}`)
            await visit(page, `${s.url}/inbox`)
            await shown(
              page,
              `a.s-item[data-id="${bad}"] .s-badge[data-tag="failed"]`,
            )
            await clean(`분류하지 못했습니다 목록 ${at}`)
          }
          assert.deepEqual(errors, [])
        } finally {
          fake.setTag("ok")
          await page.close()
        }
      },
    )
})
