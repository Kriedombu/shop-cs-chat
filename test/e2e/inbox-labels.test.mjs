// SC-3.2 라벨 달기 · SC-2.1 라벨 거르기를 실제 Chrome으로(순서 B7 · 결정 D-039 · README N44 – N52)
//   달기 · 떼기 · 만들기(머리 · 목록 줄 · 레일 수가 서버와 같음) · 다른 탭에 실시간 · 말풍선이 열린 동안 바뀜 · 빨리 두 번 누름 · 한도 둘
//   거르기(레일 · 서랍 · 상태 탭과 함께 · 주소에 남음 · 없는 라벨) · 키보드만으로 · 상태 그림(T-140 T-141 T-145: 세 폭 × 밝음/어두움)
// 포트 4341(결정 D-010 · D-040). 기다림은 조건이 설 때까지 다시 봄(until.mjs) · 화면 글은 문구 파일 값으로 단언(T-144)
// 라벨 쓰기 빈도 한도는 세션마다 1분 30번 — 시험마다 새로 로그인(새 세션)해 앞 시험의 쓰기를 물려받지 않는다
import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import { COPY } from "../../src/copy.js"
import { startServer } from "../helpers/server.mjs"
import { until } from "../helpers/until.mjs"
import { visitorNew } from "../helpers/visitor.mjs"
import { caseBudget } from "./budget.mjs"
import { fontsReady, launch, openPage, visit } from "./browser.mjs"
import { screenProblems } from "./render.mjs"

const PORT = 4341
const L = COPY.labels
const T = COPY.inbox
const WIDTHS = [360, 768, 1280]
const OPENER = `.a-labelrow button[aria-label="${L.pick}"]`
const POP = ".a-labelrow [data-slot='popover']"
const SEARCH = `${POP} [data-type='search'] input`
const CREATE = `${POP} > .s-btn`
const VIEW = "button[data-widths='360 768'][aria-haspopup='dialog']"
const DRAWER = "dialog.a-dialog[data-kind='drawer']"
const LONG_LABEL = "연말 선물 포장과 배송일정 다시 확인"

/** @type {Awaited<ReturnType<typeof startServer>>} */
let s
/** @type {import("puppeteer").Browser} */
let browser
before(async () => {
  s = await startServer({
    port: PORT,
    env: { APP_ORIGIN: `http://127.0.0.1:${PORT}` },
  })
  await s.waitEvent("boot.api_open")
  browser = await launch()
})
after(async () => {
  await browser?.close()
  await s?.stop()
})

/** @typedef {(r: import("puppeteer").HTTPRequest) => boolean} Hook */
/** @typedef {{ id: string, name: string }} Label */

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
    { name: "prefers-reduced-motion", value: "reduce" },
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

/** 라벨 쓰기 요청(대화 라벨 바꾸기 · 라벨 만들기)인지 @param {import("puppeteer").HTTPRequest} r */
const isLabelWrite = (r) =>
  r.method() === "POST" && /\/labels$/.test(new URL(r.url()).pathname)
/** 대화 라벨 바꾸기 요청인지 @param {import("puppeteer").HTTPRequest} r */
const isChange = (r) =>
  r.method() === "POST" &&
  /^\/api\/inbox\/conversations\/[^/]+\/labels$/.test(new URL(r.url()).pathname)

/** @param {import("puppeteer").HTTPRequest} r @param {number} status @param {unknown} body @param {Record<string, string>} [headers] */
const respondJson = (r, status, body, headers = {}) =>
  r.respond({
    status,
    contentType: "application/json",
    headers,
    body: JSON.stringify(body),
  })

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
  until(async () => !(await page.$(sel).catch(() => null)), {
    what: `${sel} 없음`,
  })

/** @param {import("puppeteer").Page} page @param {string} sel */
const textOf = (page, sel) =>
  page
    .$eval(sel, (e) => /** @type {HTMLElement} */ (e).innerText)
    .catch(() => "")

/** 로그인 단추는 계정 값으로 고른다(시험 위생 ⑥) @param {import("puppeteer").Page} page @param {string} [account] */
async function login(page, account = "agent-a") {
  await visit(page, `${s.url}/login`)
  await shown(page, `button[data-account="${account}"]`)
  await page.click(`button[data-account="${account}"]`)
  await shown(page, "a.s-item")
  await fontsReady(page)
}

/** 세션으로 모든 대화(목록 API — 상태를 빼면 모든 상태) @param {import("puppeteer").Page} page @returns {Promise<any[]>} */
const allConversations = (page) =>
  page.evaluate(async () => {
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

/** 조건에 맞는 대화 하나 @param {import("puppeteer").Page} page @param {(c: any) => boolean} pick */
async function findConversation(page, pick) {
  const c = (await allConversations(page)).find(pick)
  assert.ok(c, "대화를 찾지 못함")
  return c
}

/** 서버가 아는 이 대화의 라벨 이름 @param {import("puppeteer").Page} page @param {string} id */
const serverLabels = async (page, id) =>
  /** @type {string[]} */ (
    (await findConversation(page, (c) => c.id === id)).labels.map(
      (/** @type {Label} */ l) => l.name,
    )
  )

/** 고객사 라벨(차례대로) @param {import("puppeteer").Page} page @returns {Promise<(Label & { count: number })[]>} */
const tenantLabels = (page) =>
  page.evaluate(
    async () => (await (await fetch("/api/inbox/labels")).json()).items,
  )

/** 쪽 안 세션으로 POST @param {import("puppeteer").Page} page @param {string} url @param {unknown} body */
const post = (page, url, body) =>
  page.evaluate(
    async (u, b) => {
      const r = await fetch(u, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(b),
      })
      return { status: r.status, data: await r.json().catch(() => null) }
    },
    url,
    body,
  )

/** 대화를 열고 라벨 단추가 보일 때까지 @param {import("puppeteer").Page} page @param {string} id */
async function openConv(page, id) {
  await visit(page, `${s.url}/inbox/c/${id}`)
  await shown(page, ".a-msgs .s-msgs .s-msg")
  await shown(page, OPENER)
}

/** 라벨 고르기 말풍선을 엶 @param {import("puppeteer").Page} page */
async function openPicker(page) {
  await page.click(OPENER)
  await shown(page, SEARCH)
}

/** 머리 알약 이름 @param {import("puppeteer").Page} page */
const headPills = (page) =>
  page.$$eval(".a-labelrow .s-badge[data-label]", (bs) =>
    bs.map((b) => b.textContent ?? ""),
  )

/** 목록 줄 알약 이름 @param {import("puppeteer").Page} page @param {string} id */
const rowPills = (page, id) =>
  page.$$eval(`a.s-item[data-id="${id}"] .s-badge[data-label]`, (bs) =>
    bs.map((b) => b.textContent ?? ""),
  )

/** 레일(1280) 라벨 묶음의 이름 → 대화 수 @param {import("puppeteer").Page} page @param {string} [box] */
const navCounts = (page, box = ".a-labels") =>
  page.$$eval(`${box} a[data-label]`, (as) =>
    Object.fromEntries(
      as.map((a) => [
        a.getAttribute("title") ?? "",
        Number(a.querySelector(".s-count")?.textContent ?? "NaN"),
      ]),
    ),
  )

/** 말풍선의 라벨 줄(이름 · 체크 · 막힘 · 바꾸는 중) @param {import("puppeteer").Page} page */
const pickerRows = (page) =>
  page.$$eval(`${POP} li[data-label]`, (lis) =>
    lis.map((li) => {
      const box = /** @type {HTMLInputElement} */ (li.querySelector("input"))
      return {
        id: li.getAttribute("data-label") ?? "",
        name: li.querySelector(".s-ln")?.textContent ?? "",
        meta: li.querySelector(".s-lm")?.textContent ?? "",
        checked: box.checked,
        disabled: box.disabled,
        busy: li.getAttribute("aria-busy") === "true",
      }
    }),
  )

/** 이 이름의 줄 체크 상자 그림을 누름(보이는 상자 — 사람이 누르는 곳) @param {import("puppeteer").Page} page @param {string} name */
async function clickRow(page, name) {
  const rows = await pickerRows(page)
  const r = rows.find((x) => x.name === name)
  assert.ok(r, `말풍선에 ${name} 없음`)
  await page.click(`${POP} li[data-label="${r.id}"] .s-box`)
}

/** 초점 칸 · 초점 표시가 보이는지 — 입력 칸은 고리를 감싼 칸(.s-control)이 그리고 숨긴 체크 상자는 옆 그림(.s-box)이 그림 @param {import("puppeteer").Page} page */
const focusOf = (page) =>
  page.evaluate(() => {
    const e = /** @type {HTMLElement | null} */ (document.activeElement)
    const ringed =
      e?.closest(".s-control") ??
      (e?.matches("input[type='checkbox']") ? e.nextElementSibling : e)
    const st = ringed ? getComputedStyle(ringed) : null
    return {
      tag: e?.tagName ?? "",
      type: e?.getAttribute("type") ?? "",
      label: e?.getAttribute("aria-label") ?? "",
      inPop: !!e?.closest("[data-slot='popover']"),
      ring:
        !!st && st.outlineStyle !== "none" && parseFloat(st.outlineWidth) > 0,
    }
  })

/** 말풍선 안 체크 줄이 같은 값이 될 때까지 @param {import("puppeteer").Page} page @param {string} name @param {boolean} want */
const untilChecked = (page, name, want) =>
  until(
    async () =>
      (await pickerRows(page)).find((r) => r.name === name)?.checked === want &&
      !(await pickerRows(page)).some((r) => r.busy),
    { what: `${name} 체크 ${want}` },
  )

describe("Chrome — 라벨 달기 · 거르기(SC-3.2 · SC-2.1)", () => {
  it("T-87 T-141 체크로 달기 · 떼기 · 만들어 달기 — 머리 · 목록 줄 · 레일 수 · 서버가 같음 · 다른 탭에 실시간 · 말풍선은 열린 채", async () => {
    const a = await newPage()
    /** @type {Awaited<ReturnType<typeof newPage>> | null} */
    let tab = null
    try {
      await login(a.page)
      // 다른 탭은 로그인 뒤에 엶(같은 세션 쿠키) — 먼저 열면 a가 뒤 탭이 되어 로그인 누르기가 멈춤
      tab = await newPage()
      const b = tab
      const c = await findConversation(
        a.page,
        (x) => x.status === "waiting" && x.labels.length === 0,
      )
      // 다른 탭(같은 세션) — 목록만 띄워 둠
      await visit(b.page, `${s.url}/inbox`)
      await shown(b.page, `a.s-item[data-id="${c.id}"]`)
      await shown(b.page, ".a-labels a[data-label]")
      const before = await navCounts(b.page)
      // 누를 쪽을 앞으로(시험 위생 ⑪ — 뒤 탭은 그리기가 멈춤) · 다른 탭은 읽기만
      await a.page.bringToFront()

      await openConv(a.page, c.id)
      assert.equal(await textOf(a.page, ".a-labelrow"), `${L.none}\n${L.title}`)
      await openPicker(a.page)
      // 첫 초점은 찾기 칸 · 체크 줄은 고객사 라벨 전부(만든 차례)
      assert.equal((await focusOf(a.page)).label, L.search)
      const names = (await tenantLabels(a.page)).map((l) => l.name)
      assert.deepEqual(
        (await pickerRows(a.page)).map((r) => r.name),
        names,
      )

      // 달기 — 그 줄만 바꾸는 중 → 체크 · 말풍선은 열린 채 · 서버 · 다른 탭
      await clickRow(a.page, "파손 접수")
      await untilChecked(a.page, "파손 접수", true)
      assert.ok(await a.page.$(POP), "체크 뒤에도 말풍선 그대로")
      assert.deepEqual(await serverLabels(a.page, c.id), ["파손 접수"])
      assert.deepEqual(await rowPills(a.page, c.id), ["파손 접수"])
      await until(
        async () =>
          (await rowPills(b.page, c.id)).join() === "파손 접수" &&
          (await navCounts(b.page))["파손 접수"] === before["파손 접수"] + 1,
        { what: "다른 탭 줄 알약 · 레일 수" },
      )

      // 만들기 — 찾기 칸 글로 만들고 바로 닮(Enter) · 다른 탭 레일에 새 라벨
      await a.page.type(SEARCH, "  교환   요청 ")
      assert.equal(
        await textOf(a.page, CREATE),
        L.createNamed("교환 요청"),
        "만들기 단추에 정리한 이름",
      )
      await a.page.keyboard.press("Enter")
      await untilChecked(a.page, "교환 요청", true)
      assert.deepEqual(await serverLabels(a.page, c.id), [
        "파손 접수",
        "교환 요청",
      ])
      await until(async () => (await navCounts(b.page))["교환 요청"] === 1, {
        what: "다른 탭 레일에 새 라벨",
      })
      // 같은 이름(대소문자 · 공백만 다름)이면 만들기 단추를 숨기고 Enter는 그 줄을 체크
      await a.page.type(SEARCH, "교환 요청")
      assert.equal(
        await a.page.$eval(
          CREATE,
          (e) => /** @type {HTMLElement} */ (e).hidden,
        ),
        true,
      )
      assert.deepEqual(
        (await pickerRows(a.page)).map((r) => r.name),
        ["교환 요청"],
        "찾기 칸으로 좁힘",
      )

      // Esc → 닫힘 · 초점은 「라벨」 단추 · 머리 알약은 닫힌 뒤 새 값(README N44)
      await a.page.keyboard.press("Escape")
      await gone(a.page, POP)
      assert.equal((await focusOf(a.page)).label, L.pick)
      await until(
        async () => (await headPills(a.page)).join() === "파손 접수,교환 요청",
        { what: "머리 알약" },
      )

      // 떼기
      await openPicker(a.page)
      await clickRow(a.page, "파손 접수")
      await untilChecked(a.page, "파손 접수", false)
      assert.deepEqual(await serverLabels(a.page, c.id), ["교환 요청"])
      await until(
        async () =>
          (await rowPills(b.page, c.id)).join() === "교환 요청" &&
          (await navCounts(b.page))["파손 접수"] === before["파손 접수"],
        { what: "다른 탭 떼기" },
      )
      assert.deepEqual([...a.errors, ...b.errors], [])
    } finally {
      await a.page.close()
      await tab?.page.close()
    }
  })

  it("T-87 말풍선이 열린 동안 다른 탭이 바꿈 → 체크 · 수만 바뀌고 말풍선 · 초점 그대로 · 닫은 뒤 머리를 새로 그림(README N44 · N51)", async () => {
    const { page, errors } = await newPage()
    try {
      await login(page)
      const c = await findConversation(page, (x) => x.labels.length === 0)
      const labels = await tenantLabels(page)
      const target = labels[1]
      await openConv(page, c.id)
      await openPicker(page)
      await page.type(SEARCH, "요")
      // 다른 탭과 같은 꼴 — 이 쪽 밖에서 바꿈(이벤트로만 옴)
      const r = await post(page, `/api/inbox/conversations/${c.id}/labels`, {
        add: [target.id],
      })
      assert.equal(r.status, 200)
      await until(
        async () =>
          (await pickerRows(page)).find((x) => x.id === target.id)?.checked ===
          true,
        { what: "이벤트로 체크" },
      )
      const f = await focusOf(page)
      assert.equal(f.label, L.search, "초점은 찾기 칸 그대로")
      assert.equal(
        await page.$eval(
          SEARCH,
          (i) => /** @type {HTMLInputElement} */ (i).value,
        ),
        "요",
        "쓰던 찾기 글 그대로",
      )
      assert.equal(
        (await pickerRows(page)).find((x) => x.id === target.id)?.meta,
        String(target.count + 1),
      )
      assert.deepEqual(await headPills(page), [], "열린 동안 머리는 미룸")
      await page.keyboard.press("Escape")
      await until(async () => (await headPills(page)).join() === target.name, {
        what: "닫은 뒤 머리",
      })
      assert.equal((await focusOf(page)).label, L.pick)
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  it("T-87 빨리 두 번 누름 — 한 대화에 요청 하나씩 · 그 줄만 「바꾸는 중」 · 다른 줄은 그동안 막힘 · 실패하면 앞 값으로 · 다시 시도", async () => {
    const { page, errors, net } = await newPage()
    try {
      await login(page)
      const c = await findConversation(page, (x) => x.labels.length === 0)
      const [l1, l2] = await tenantLabels(page)
      await openConv(page, c.id)
      await openPicker(page)
      /** @type {import("puppeteer").HTTPRequest[]} */
      const held = []
      net.hook = (r) => (isChange(r) ? (held.push(r), true) : false)
      await clickRow(page, l1.name)
      await until(async () => held.length === 1, { what: "첫 요청" })
      const busy = await pickerRows(page)
      assert.deepEqual(
        busy.map((x) => [x.name, x.busy, x.meta === T.changing]),
        busy.map((x) => [x.name, x.id === l1.id, x.id === l1.id]),
        "그 줄만 바꾸는 중",
      )
      // 붙잡은 동안 다른 줄을 눌러도 요청 없음 · 체크 안 됨(한 번씩 누르고 봄 — 두 번 눌러 제자리로 돌아온 체크를 「안 됨」으로 읽지 않게)
      for (const n of [1, 2]) {
        await clickRow(page, l2.name)
        assert.equal(
          (await pickerRows(page)).find((x) => x.id === l2.id)?.checked,
          false,
          `바꾸는 동안 다른 줄 ${n}번째 누름`,
        )
        assert.equal(held.length, 1, "요청은 하나")
      }
      // 실패(서버 오류) → 앞 값 · 위험 띠 + 다시 시도
      await respondJson(held[0], 500, { error: "internal" })
      await until(
        async () => (await textOf(page, `${POP} .s-banner`)).includes(L.failed),
        { what: "오류 띠" },
      )
      assert.equal(
        await page.$eval(`${POP} .s-banner`, (e) =>
          e.getAttribute("data-tone"),
        ),
        "danger",
      )
      assert.equal(
        (await pickerRows(page)).find((x) => x.id === l1.id)?.checked,
        false,
        "앞 값으로",
      )
      assert.deepEqual(await serverLabels(page, c.id), [])
      // 다시 시도 — 고장을 붙잡기로 바꿔 두고 누른 뒤 풂(시험 위생 ⑫)
      held.length = 0
      await page.click(`${POP} .s-banner button`)
      await until(async () => held.length === 1, { what: "다시 보낸 요청" })
      net.hook = null
      await held[0].continue()
      await untilChecked(page, l1.name, true)
      assert.ok(await page.$(POP), "다시 시도 뒤에도 말풍선 그대로")
      assert.equal(await page.$(`${POP} .s-banner`), null, "띠 없어짐")
      assert.deepEqual(await serverLabels(page, c.id), [l1.name])
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  it("T-87 T-141 거절 — 대화 5개: 체크 안 된 줄 · 만들기 막음 · 한도 띠 / 같은 이름 · 빈도 한도: 경고 띠 · 앞 값", async () => {
    const { page, errors, net } = await newPage()
    try {
      await login(page)
      const c = await findConversation(page, (x) => x.labels.length === 0)
      // 라벨 다섯을 둠(없으면 만듦) → 이 대화에 다섯
      const have = await tenantLabels(page)
      for (const n of ["한도 하나", "한도 둘"].slice(
        0,
        Math.max(0, 6 - have.length),
      ))
        assert.equal(
          (await post(page, "/api/inbox/labels", { name: n })).status,
          201,
        )
      const ls = await tenantLabels(page)
      assert.ok(ls.length >= 6)
      const five = ls.slice(0, 5)
      assert.equal(
        (
          await post(page, `/api/inbox/conversations/${c.id}/labels`, {
            add: five.map((l) => l.id),
          })
        ).status,
        200,
      )
      await openConv(page, c.id)
      await openPicker(page)
      const rows = await pickerRows(page)
      assert.deepEqual(
        rows.map((r) => [r.checked, r.disabled]),
        rows.map((r) =>
          five.some((l) => l.id === r.id) ? [true, false] : [false, true],
        ),
        "체크 안 된 줄은 막힘 · 체크된 줄은 뗄 수 있음",
      )
      assert.equal(
        await page.$eval(
          CREATE,
          (e) => /** @type {HTMLButtonElement} */ (e).disabled,
        ),
        true,
      )
      assert.ok((await textOf(page, POP)).includes(L.conversationLimit))

      // 빈도 한도(꾸민 응답) → 경고 띠 · 앞 값
      net.hook = (r) =>
        isLabelWrite(r)
          ? (void respondJson(
              r,
              429,
              { error: "rate_limited", retryAfter: 1 },
              { "Retry-After": "1" },
            ),
            true)
          : false
      await clickRow(page, five[0].name)
      await until(
        async () => (await textOf(page, `${POP} .s-banner`)).includes(L.rate),
        { what: "빈도 띠" },
      )
      assert.equal(
        await page.$eval(`${POP} .a-slot .s-banner`, (e) =>
          e.getAttribute("data-tone"),
        ),
        "warning",
      )
      await untilChecked(page, five[0].name, true)
      // 하나 떼면 넷 — 막힘 · 한도 띠가 풀림
      net.hook = null
      await clickRow(page, five[0].name)
      await untilChecked(page, five[0].name, false)
      assert.ok(!(await textOf(page, POP)).includes(L.conversationLimit))
      assert.ok((await pickerRows(page)).every((r) => !r.disabled))
      // 같은 이름(다른 탭이 먼저 만든 꼴 — 꾸민 409) → 경고 띠 · 찾기 글 그대로
      net.hook = (r) =>
        isLabelWrite(r)
          ? (void respondJson(r, 409, { error: "duplicate" }), true)
          : false
      await page.type(SEARCH, "새로 만들 이름")
      await page.keyboard.press("Enter")
      await until(
        async () =>
          (await textOf(page, `${POP} .s-banner`)).includes(L.duplicate),
        { what: "같은 이름 띠" },
      )
      assert.equal(
        await page.$eval(
          SEARCH,
          (i) => /** @type {HTMLInputElement} */ (i).value,
        ),
        "새로 만들 이름",
      )
      net.hook = null
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  it("T-87 T-141 고객사 30개 — 만들기 막음 · 한도 띠 · 20자 넘는 이름은 만들기 막음(고객사 B)", async () => {
    const { page, errors } = await newPage()
    try {
      await login(page, "agent-b")
      const have = await tenantLabels(page)
      for (let i = have.length; i < 30; i++)
        assert.equal(
          (await post(page, "/api/inbox/labels", { name: `묶음 ${i}` })).status,
          201,
        )
      assert.equal((await tenantLabels(page)).length, 30)
      const c = await findConversation(page, (x) => x.labels.length === 0)
      await openConv(page, c.id)
      await openPicker(page)
      assert.ok((await textOf(page, POP)).includes(L.tenantLimit))
      assert.equal(
        await page.$eval(
          CREATE,
          (e) => /** @type {HTMLButtonElement} */ (e).disabled,
        ),
        true,
      )
      // 달기는 그대로 됨
      await clickRow(page, "묶음 29")
      await untilChecked(page, "묶음 29", true)
      // 20자 넘는 이름 — 안내 띠
      await page.type(SEARCH, "가".repeat(21))
      assert.ok((await textOf(page, POP)).includes(L.tooLong))
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  it("T-87 T-141 라벨로 거르기 — 레일에서 고름 · 상태 탭과 함께 · 주소에 남음 · 다시 고르면 풂 · 없는 라벨은 「찾을 수 없습니다」 + 거르기 풀기", async () => {
    const { page, errors } = await newPage()
    try {
      await login(page)
      const all = await allConversations(page)
      const label = (await tenantLabels(page)).find(
        (l) => l.name === "단골 손님",
      )
      assert.ok(label)
      const want = (/** @type {string} */ status) =>
        all
          .filter(
            (c) =>
              (status === "all" || c.status === status) &&
              c.labels.some((/** @type {Label} */ l) => l.id === label.id),
          )
          .map((c) => c.id)
          .sort()
      const rowIds = () =>
        page.$$eval("a.s-item", (as) =>
          as.map((a) => a.getAttribute("data-id") ?? "").sort(),
        )
      await visit(page, `${s.url}/inbox`)
      await shown(page, `.a-labels a[data-label="${label.id}"]`)
      await page.click(`.a-labels a[data-label="${label.id}"]`)
      await until(
        async () => new URL(page.url()).searchParams.get("label") === label.id,
        {
          what: "주소 label",
        },
      )
      await until(
        async () => (await rowIds()).join() === want("waiting").join(),
        {
          what: "대기 + 라벨",
        },
      )
      assert.equal(
        await page.$eval(`.a-labels a[data-label="${label.id}"]`, (a) =>
          a.getAttribute("aria-current"),
        ),
        "page",
      )
      // 상태 탭과 함께 — 전체
      await page.click(`.s-tabs [role='tab']:last-child`)
      await until(async () => (await rowIds()).join() === want("all").join(), {
        what: "전체 + 라벨",
      })
      // 새로고침해도 같은 화면
      await page.reload()
      await shown(page, "a.s-item")
      assert.deepEqual(await rowIds(), want("all"))
      // 다시 고르면 풂
      await page.click(`.a-labels a[data-label="${label.id}"]`)
      await until(async () => !new URL(page.url()).searchParams.has("label"), {
        what: "풂",
      })
      assert.ok((await rowIds()).length > want("all").length)

      // 없는 라벨 — 줄 자리에 「찾을 수 없습니다」 · 주소 그대로 · 거르기 풀기
      await visit(page, `${s.url}/inbox?label=l_zzzzzzzzzz`)
      await until(
        async () => (await textOf(page, ".s-empty")).includes(L.missing),
        {
          what: "찾을 수 없음",
        },
      )
      assert.equal(
        new URL(page.url()).searchParams.get("label"),
        "l_zzzzzzzzzz",
      )
      // 거르기 풀기 = 다른 거르기와 같은 뜻(전체 탭 · 채널 · 라벨 없음)
      await page.click(".s-empty button")
      await shown(page, "a.s-item")
      assert.equal(new URL(page.url()).search, "?status=all")
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  for (const width of [360, 768])
    it(`T-87 T-142 ${width} 서랍 — 보기 이름 단추 → 모달 서랍 · 고르면 닫고 거름 · 목록 머리 「라벨 · 이름」 · Esc 뒤 초점은 연 단추로`, async () => {
      const { page, errors } = await newPage({ width })
      try {
        await login(page)
        const label = (await tenantLabels(page)).find(
          (l) => l.name === "단골 손님",
        )
        assert.ok(label)
        await visit(page, `${s.url}/inbox`)
        await shown(page, VIEW)
        assert.equal(
          await page
            .$(".a-labels a[data-label]")
            .then((e) => e?.boundingBox() ?? null),
          null,
          "레일 묶음은 숨김",
        )
        await page.focus(VIEW)
        await page.keyboard.press("Enter")
        await shown(page, `${DRAWER} a[data-label]`)
        assert.equal(
          await page.$eval(DRAWER, (d) =>
            /** @type {HTMLDialogElement} */ (d).matches(":modal"),
          ),
          true,
        )
        assert.ok((await focusOf(page)).tag === "A", "첫 초점은 라벨 링크")
        await page.keyboard.press("Escape")
        await gone(page, DRAWER)
        assert.equal(
          await page.evaluate(() =>
            document.activeElement?.matches("button[data-widths='360 768']"),
          ),
          true,
          "초점은 연 단추로",
        )
        await page.click(VIEW)
        await shown(page, `${DRAWER} a[data-label="${label.id}"]`)
        await page.click(`${DRAWER} a[data-label="${label.id}"]`)
        await gone(page, DRAWER)
        await until(
          async () => (await textOf(page, VIEW)) === L.view(label.name),
          { what: "보기 이름" },
        )
        assert.equal(new URL(page.url()).searchParams.get("label"), label.id)
        assert.deepEqual(errors, [])
      } finally {
        await page.close()
      }
    })

  for (const width of [360, 1280])
    it(`T-142 키보드만으로 라벨 달기 · 떼기 · 초점 표시 · Esc 뒤 초점은 「라벨」 단추(${width})`, async () => {
      const { page, errors } = await newPage({ width })
      try {
        await login(page)
        const c = await findConversation(page, (x) => x.labels.length === 0)
        const [first] = await tenantLabels(page)
        await openConv(page, c.id)
        // Tab으로 「라벨」 단추까지
        let f = await focusOf(page)
        for (let i = 0; i < 40 && f.label !== L.pick; i++) {
          await page.keyboard.press("Tab")
          f = await focusOf(page)
        }
        assert.equal(f.label, L.pick, "Tab으로 닿음")
        assert.ok(f.ring, "라벨 단추 초점 표시")
        await page.keyboard.press("Enter")
        await shown(page, SEARCH)
        f = await focusOf(page)
        assert.equal(f.label, L.search)
        assert.ok(f.ring, "찾기 칸 초점 표시")
        // Tab → 첫 체크 상자 · Space → 닮 · 초점 그대로
        await page.keyboard.press("Tab")
        f = await focusOf(page)
        assert.deepEqual([f.type, f.label], ["checkbox", first.name])
        assert.ok(f.ring, "체크 상자 초점 표시")
        await page.keyboard.press("Space")
        await untilChecked(page, first.name, true)
        assert.equal((await focusOf(page)).label, first.name, "초점 그대로")
        await page.keyboard.press("Space")
        await untilChecked(page, first.name, false)
        await page.keyboard.press("Space")
        await untilChecked(page, first.name, true)
        await page.keyboard.press("Escape")
        await gone(page, POP)
        assert.equal((await focusOf(page)).label, L.pick)
        assert.deepEqual(await serverLabels(page, c.id), [first.name])
        assert.deepEqual(errors, [])
      } finally {
        await page.close()
      }
    })
})

describe("Chrome — 늦게 온 응답이 더 새 값을 덮지 않음(T-88 · 결정 D-043)", () => {
  /** 이 대화의 이 쓰기 요청인지 @param {import("puppeteer").HTTPRequest} r @param {string} id @param {"status" | "labels"} what */
  const isWrite = (r, id, what) =>
    r.method() === "POST" &&
    new URL(r.url()).pathname === `/api/inbox/conversations/${id}/${what}`
  /** 그 칸의 상태 알약 글(data-status — 라벨 · 태그 알약 · 단추 글은 들지 않음) @param {import("puppeteer").Page} page @param {string} scope */
  const statusPills = (page, scope) =>
    page.$$eval(`${scope} .s-badge[data-status]`, (bs) =>
      bs.map((b) => b.textContent ?? ""),
    )

  it("T-88 상태: 내 「완료」 응답(붙잡아 둠)보다 이벤트(내 것 · 동료의 「처리 중」)가 먼저 옴 → 늦게 온 응답이 「완료」로 되돌리지 않음", async () => {
    const { page, errors, net } = await newPage()
    try {
      await login(page)
      // 제 대화(대기) — 시드 대화는 앞 시험이 바꿔 둠
      const c = {
        id: (await visitorNew(s.url, "T88 상태 늦은 응답")).conversationId,
      }
      await openConv(page, c.id)
      /** @type {import("puppeteer").HTTPRequest[]} */
      const held = []
      net.hook = (r) =>
        isWrite(r, c.id, "status") ? (held.push(r), true) : false
      await page.click(".a-head .a-anchor .s-btn:nth-child(1)")
      await until(async () => held.length === 1, { what: "완료 요청(붙잡음)" })
      net.hook = null
      // 서버는 내 「완료」를 먼저 받고(그 응답 본문을 늦게 줌) 동료가 「처리 중」으로 바꿈 — 이벤트 둘이 응답보다 먼저 옴
      const url = `/api/inbox/conversations/${c.id}/status`
      const mine = await post(page, url, { status: "done" })
      assert.equal(mine.status, 200)
      assert.equal(
        (await post(page, url, { status: "in_progress" })).status,
        200,
      )
      await until(
        async () =>
          (await textOf(page, ".a-head")).includes(T.status.in_progress),
        { what: "동료의 처리 중" },
      )
      await respondJson(
        /** @type {import("puppeteer").HTTPRequest} */ (held[0]),
        200,
        mine.data,
      )
      // 응답을 받아 그림(알림) — 그 뒤에도 머리 · 목록 줄은 서버 값 그대로
      await until(
        async () =>
          (await page.evaluate(() => document.body.innerText)).includes(
            T.statusChanged(T.status.done),
          ),
        { what: "바꿈 알림(늦게 온 응답)" },
      )
      assert.deepEqual(await statusPills(page, ".a-head"), [
        T.status.in_progress,
      ])
      assert.deepEqual(await statusPills(page, `a.s-item[data-id="${c.id}"]`), [
        T.status.in_progress,
      ])
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  it("T-88 상태: 바꾸는 중(붙잡아 둠) 다른 대화로 감 → 늦게 온 실패가 그 대화에 「상태를 바꾸지 못했습니다」를 띄우지 않음", async () => {
    const { page, errors, net } = await newPage()
    try {
      await login(page)
      // 제 대화 둘(대기 · 라벨 없음 · 목록 맨 위) — 시드 대화는 앞 시험이 바꿔 둠
      const a = {
        id: (await visitorNew(s.url, "T88 알림 칸 A")).conversationId,
      }
      const b = {
        id: (await visitorNew(s.url, "T88 알림 칸 B")).conversationId,
      }
      await shown(page, `a.s-item[data-id="${a.id}"]`)
      await shown(page, `a.s-item[data-id="${b.id}"]`)
      await page.click(`a.s-item[data-id="${a.id}"]`)
      await shown(page, OPENER)
      /** @type {import("puppeteer").HTTPRequest[]} */
      const held = []
      net.hook = (r) =>
        isWrite(r, a.id, "status") ? (held.push(r), true) : false
      await page.click(".a-head .a-anchor .s-btn:nth-child(1)")
      await until(async () => held.length === 1, { what: "상태 요청(붙잡음)" })
      // 손잡이는 A의 상태 요청만 붙잡음 — 그대로 둔 채 다른 대화로
      await page.click(`a.s-item[data-id="${b.id}"]`)
      await until(
        async () =>
          new URL(page.url()).pathname === `/inbox/c/${b.id}` &&
          (await page.$(OPENER)) !== null,
        { what: "다른 대화" },
      )
      await respondJson(
        /** @type {import("puppeteer").HTTPRequest} */ (held[0]),
        500,
        { error: "internal" },
      )
      // 늦게 온 실패를 받은 뒤의 일 — 이 대화의 라벨 달기(알림 칸을 건드리지 않음)가 끝날 때까지
      await openPicker(page)
      await clickRow(page, "파손 접수")
      await untilChecked(page, "파손 접수", true)
      assert.equal(
        (await page.evaluate(() => document.body.innerText)).includes(
          T.statusFailed,
        ),
        false,
      )
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  it("T-88 라벨: 내 달기 응답(붙잡아 둠)보다 이벤트(내 것 · 동료의 달기)가 먼저 옴 → 늦게 온 응답의 목록이 더 새 라벨을 지우지 않음", async () => {
    const { page, errors, net } = await newPage()
    try {
      await login(page)
      // 제 대화(대기 · 라벨 없음) — 시드 대화는 앞 시험이 바꿔 둠
      const c = {
        id: (await visitorNew(s.url, "T88 라벨 늦은 응답")).conversationId,
      }
      const labels = await tenantLabels(page)
      const l1 = labels.find((l) => l.name === "파손 접수")
      const l2 = labels.find((l) => l.name !== "파손 접수")
      assert.ok(l1 && l2, "라벨 둘")
      await openConv(page, c.id)
      await openPicker(page)
      /** @type {import("puppeteer").HTTPRequest[]} */
      const held = []
      net.hook = (r) =>
        isWrite(r, c.id, "labels") ? (held.push(r), true) : false
      await clickRow(page, l1.name)
      await until(async () => held.length === 1, { what: "달기 요청(붙잡음)" })
      net.hook = null
      // 서버는 내 달기를 먼저 받고(그 응답 본문을 늦게 줌) 동료가 다른 라벨을 닮 — 이벤트 둘이 응답보다 먼저 옴
      const url = `/api/inbox/conversations/${c.id}/labels`
      const mine = await post(page, url, { add: [l1.id] })
      assert.equal(mine.status, 200)
      assert.equal((await post(page, url, { add: [l2.id] })).status, 200)
      await until(async () => (await rowPills(page, c.id)).length === 2, {
        what: "동료가 단 라벨",
      })
      await respondJson(
        /** @type {import("puppeteer").HTTPRequest} */ (held[0]),
        200,
        mine.data,
      )
      // 응답을 받아 그 줄의 「바꾸는 중」이 풀림 — 그 뒤에도 라벨 둘
      await untilChecked(page, l1.name, true)
      assert.deepEqual(
        (await rowPills(page, c.id)).sort(),
        [l1.name, l2.name].sort(),
      )
      assert.equal(
        (await pickerRows(page)).find((r) => r.name === l2.name)?.checked,
        true,
      )
      assert.deepEqual(
        (await serverLabels(page, c.id)).sort(),
        [l1.name, l2.name].sort(),
      )
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })
})

describe("Chrome — 라벨 상태 화면(T-140 T-141 T-145)", () => {
  for (const theme of /** @type {const} */ (["light", "dark"]))
    it(
      `T-140 T-141 T-145 SC-3.2 · SC-2.1 상태 × 360 · 768 · 1280 · ${theme === "light" ? "밝음" : "어두움"} — 목록 · 거른 목록 · 서랍 · 없는 라벨 · 머리(없음 · 다섯) · 말풍선 기본 · 찾기 · 바꾸는 중 · 거절 · 오류 · 한도 · 긴 라벨`,
      caseBudget(WIDTHS.length * 2),
      async () => {
        const { page, errors, net } = await newPage({ theme })
        /** @param {string} what */
        const clean = async (what) =>
          assert.deepEqual(await screenProblems(page), [], `${what} ${theme}`)
        try {
          await login(page)
          const labels = await tenantLabels(page)
          const long = labels.find((l) => l.name === LONG_LABEL)
          assert.ok(long, "20자 라벨(시드)")
          const none = await findConversation(
            page,
            (x) => x.labels.length === 0,
          )
          const withLong = await findConversation(page, (x) =>
            x.labels.some((/** @type {Label} */ l) => l.id === long.id),
          )
          for (const width of WIDTHS) {
            await page.setViewport({ width, height: 800 })
            const at = `${width}`
            await visit(page, `${s.url}/inbox`)
            await shown(page, "a.s-item")
            await clean(`목록 ${at}`)
            await visit(page, `${s.url}/inbox?label=${long.id}&status=all`)
            await shown(page, `a.s-item[data-id="${withLong.id}"]`)
            await clean(`거른 목록 긴 라벨 ${at}`)
            if (width !== 1280) {
              await page.click(VIEW)
              await shown(page, `${DRAWER} a[data-label]`)
              await clean(`서랍 ${at}`)
              await page.keyboard.press("Escape")
              await gone(page, DRAWER)
            }
            await visit(page, `${s.url}/inbox?label=l_zzzzzzzzzz`)
            await shown(page, ".s-empty")
            await clean(`없는 라벨 ${at}`)

            // 머리 — 라벨 없음 · 긴 라벨
            await openConv(page, none.id)
            await clean(`머리 라벨 없음 ${at}`)
            await openConv(page, withLong.id)
            await clean(`머리 긴 라벨 ${at}`)
            await openPicker(page)
            await clean(`말풍선 기본 ${at}`)
            await page.type(SEARCH, "새 라벨 이름")
            await clean(`찾기 · 만들기 ${at}`)
            await page.$eval(SEARCH, (i) => {
              const e = /** @type {HTMLInputElement} */ (i)
              e.value = ""
              e.dispatchEvent(new Event("input"))
            })
            // 바꾸는 중(요청을 붙잡음) → 오류(꾸민 500) → 거절(꾸민 429)
            /** @type {import("puppeteer").HTTPRequest[]} */
            const held = []
            net.hook = (r) => (isChange(r) ? (held.push(r), true) : false)
            const target = labels.find(
              (l) =>
                !withLong.labels.some(
                  (/** @type {Label} */ x) => x.id === l.id,
                ),
            )
            assert.ok(target)
            await clickRow(page, target.name)
            await until(async () => held.length === 1, { what: "붙잡은 요청" })
            await clean(`바꾸는 중 ${at}`)
            await respondJson(held[0], 500, { error: "internal" })
            await until(
              async () =>
                (await textOf(page, `${POP} .s-banner`)).includes(L.failed),
              { what: "오류" },
            )
            await clean(`오류 ${at}`)
            net.hook = (r) =>
              isChange(r)
                ? (void respondJson(
                    r,
                    429,
                    { error: "rate_limited", retryAfter: 1 },
                    { "Retry-After": "1" },
                  ),
                  true)
                : false
            await clickRow(page, target.name)
            await until(
              async () =>
                (await textOf(page, `${POP} .s-banner`)).includes(L.rate),
              { what: "거절" },
            )
            await clean(`거절 ${at}`)
            net.hook = null
            await page.keyboard.press("Escape")
            await gone(page, POP)
          }
          // 한도(대화 다섯 · 고객사 30개 — 긴 목록) — 이 시험이 스스로 만듦(고객사 B · 다른 시험에 기대지 않음 · 30개까지 채움)
          await login(page, "agent-b")
          for (let i = (await tenantLabels(page)).length; i < 30; i++)
            assert.equal(
              (await post(page, "/api/inbox/labels", { name: `묶음 ${i}` }))
                .status,
              201,
            )
          const ls = await tenantLabels(page)
          assert.equal(ls.length, 30)
          const c = await findConversation(page, (x) => x.labels.length === 0)
          const add = ls.slice(0, 5).map((l) => l.id)
          if (add.length === 5)
            assert.equal(
              (
                await post(page, `/api/inbox/conversations/${c.id}/labels`, {
                  add,
                })
              ).status,
              200,
            )
          for (const width of WIDTHS) {
            await page.setViewport({ width, height: 800 })
            await openConv(page, c.id)
            await clean(`머리 다섯 ${width}`)
            await openPicker(page)
            await clean(`한도 ${width}`)
            await page.keyboard.press("Escape")
            await gone(page, POP)
          }
          assert.deepEqual(errors, [])
        } finally {
          await page.close()
        }
      },
    )
})
