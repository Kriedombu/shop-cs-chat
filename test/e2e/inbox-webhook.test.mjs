// SC-3.5 웹훅 충돌 표시 · SC-7 모의 채널 보내기를 실제 Chrome으로(순서 B8 · 결정 D-041 · README N58 – N61)
//   충돌 → 띠(두 상태 · 버전 · 받은 시각 · 「모의 채널 사고」) · 목록 줄 알약 · 목록 위 요약 · 셸 사고 띠 · 웹훅 기록 칸
//   상담원이 상태를 바꿔도 그대로 · 더 높은 버전이 반영되면 「풀림」(열어 둔 동안만) · 시나리오마다 받은 결과 · 보낼 수 없는 시나리오의 까닭
//   비밀 값이 브라우저에 오지 않음(T-103) · 오류 · 거절 · 빈 · 보내는 중 · 키보드만으로 · 상태 그림(T-140 T-141: 세 폭 × 밝음/어두움)
// 포트 4343(결정 D-010 · D-040). 기다림은 조건이 설 때까지 다시 봄(until.mjs) · 화면 글은 문구 파일 값으로 단언(T-144)
// 시험마다 자기가 보낸 문의(새 문의 → 그 문의 ID)만 읽는다 — 시드 · 앞 시험의 복사본이 섞여도 수가 바뀌지 않게(시험 위생 ⑨)
import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { after, before, describe, it } from "node:test"
import { COPY } from "../../src/copy.js"
import { stamp } from "../../src/public/app/lib.js"
import { TENANTS } from "../../src/server/seed.js"
import { HOOK_CHANNELS, secretEnvName } from "../../src/server/webhook.js"
import { startServer } from "../helpers/server.mjs"
import { until } from "../helpers/until.mjs"
import { caseBudget } from "./budget.mjs"
import { fontsReady, launch, openPage, visit } from "./browser.mjs"
import { screenProblems } from "./render.mjs"

const PORT = 4343
const W = COPY.webhook
const M = COPY.mockChannel
const T = COPY.inbox
const WIDTHS = [360, 768, 1280]
const RESULT = ".a-mockresult"
const SEND = ".a-sendrow > .s-btn"
const SELECT = "select.a-select"
const BAND = "[data-review]"
const HOOKS = ".a-hooks"
/** 이 실행만의 웹훅 비밀(고객사 × 채널) — 브라우저로 오는 어느 응답에도 없어야 함(T-103) */
const SECRETS = Object.fromEntries(
  TENANTS.flatMap((t) =>
    HOOK_CHANNELS.map((c) => [
      secretEnvName(t, c),
      randomBytes(32).toString("base64url"),
    ]),
  ),
)

/** @type {Awaited<ReturnType<typeof startServer>>} */
let s
/** @type {import("puppeteer").Browser} */
let browser
before(async () => {
  s = await startServer({
    port: PORT,
    env: { APP_ORIGIN: `http://127.0.0.1:${PORT}`, ...SECRETS },
  })
  await s.waitEvent("boot.api_open")
  browser = await launch()
})
after(async () => {
  await browser?.close()
  await s?.stop()
})

/** @typedef {(r: import("puppeteer").HTTPRequest) => boolean} Hook */

/**
 * 새 쪽 — 콘솔 오류 · 쪽 오류 · 받은 응답 글(스트림 뺌)을 모아 둠 · 요청 가로채기(hook이 true를 돌려주면 시험이 처리함)
 * @param {{ width?: number, theme?: "light" | "dark" }} [o]
 */
async function newPage(o = {}) {
  const page = await openPage(browser)
  /** @type {string[]} */
  const errors = []
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().startsWith("Failed to load resource"))
      errors.push(m.text())
  })
  page.on("pageerror", (e) => errors.push(String(e)))
  /** @type {Promise<string>[]} */
  const bodies = []
  page.on("response", (r) => {
    if ((r.headers()["content-type"] ?? "").includes("text/event-stream"))
      return
    bodies.push(r.text().catch(() => ""))
  })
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
  return { page, errors, net, bodies }
}

/** @param {import("puppeteer").HTTPRequest} r @param {number} status @param {unknown} body */
const respondJson = (r, status, body) =>
  r.respond({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  })

/** 모의 발신기 목록 요청 @param {import("puppeteer").HTTPRequest} r */
const isList = (r) =>
  r.method() === "GET" &&
  new URL(r.url()).pathname === "/api/inbox/mock-channel"
/** 모의 발신기 보내기 요청 @param {import("puppeteer").HTTPRequest} r */
const isSend = (r) =>
  r.method() === "POST" &&
  new URL(r.url()).pathname === "/api/inbox/mock-channel/send"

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

/** 쪽 안 세션으로 JSON 요청 @param {import("puppeteer").Page} page @param {string} url @param {unknown} [body] */
const call = (page, url, body) =>
  page.evaluate(
    async (u, b) => {
      const r = await fetch(
        u,
        b === undefined
          ? {}
          : {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(b),
            },
      )
      return { status: r.status, data: await r.json().catch(() => null) }
    },
    url,
    body,
  )

/** 모의 발신기로 보냄(쪽 안 세션 — 화면을 거치지 않음) @param {import("puppeteer").Page} page @param {Record<string, unknown>} body */
async function sendApi(page, body) {
  const r = await call(page, "/api/inbox/mock-channel/send", body)
  assert.equal(r.status, 200, JSON.stringify(r.data))
  return r.data
}

/** 대화 상세(review · webhookLog) @param {import("puppeteer").Page} page @param {string} id */
async function detail(page, id) {
  const r = await call(page, `/api/inbox/conversations/${id}`)
  assert.equal(r.status, 200)
  return r.data
}

/** 이 고객사의 확인 필요 대화(목록 API 차례 — 최근 순) @param {import("puppeteer").Page} page @returns {Promise<string[]>} */
const reviewIds = (page) =>
  page.evaluate(async () => {
    const out = []
    let cursor = ""
    for (;;) {
      const r = await fetch(
        `/api/inbox/conversations${cursor ? `?cursor=${cursor}` : ""}`,
      )
      const j = await r.json()
      out.push(...j.items.filter((/** @type {any} */ c) => c.needsReview))
      if (!j.nextCursor) return out.map((c) => c.id)
      cursor = j.nextCursor
    }
  })

/** 새 문의 → 상태 바꾸기(버전 2 처리 중) → 같은 버전 다른 상태(충돌) @param {import("puppeteer").Page} page @param {"store" | "email"} [channel] */
async function makeConflict(page, channel = "store") {
  const created = await sendApi(page, { channel, scenario: "new" })
  const { inquiryId, conversationId } = created
  assert.equal(created.result, "applied")
  assert.equal(
    (await sendApi(page, { channel, scenario: "advance", inquiryId })).result,
    "applied",
  )
  const c = await sendApi(page, { channel, scenario: "conflict", inquiryId })
  assert.equal(c.result, "conflict")
  return {
    channel,
    inquiryId,
    conversationId: /** @type {string} */ (conversationId),
  }
}

/** 대화를 「전체」 거르기로 엶(목록에 그 줄이 늘 보임) @param {import("puppeteer").Page} page @param {string} id */
async function openConv(page, id) {
  await visit(page, `${s.url}/inbox/c/${id}?status=all`)
  await shown(page, ".a-msgs .s-msgs .s-msg")
}

/**
 * 모의 채널 쪽 — 실시간 연결이 설 때까지(연결 띠가 사라짐) · 목록을 받을 때까지(list).
 * 이 쪽은 연결 전에도 칸이 살아 있어(다른 쪽 줄 · 대화는 스냅샷 뒤에 그려짐) 연결 띠가 사라지며 쪽이 69px 올라가는 사이 누르면 빗나간다(B8 H-9 · 위생 ⑬)
 * 모의 채널 쪽은 이 도우미로만 연다
 * @param {import("puppeteer").Page} page @param {{ list?: boolean }} [o]
 */
async function openMock(page, o = {}) {
  await visit(page, `${s.url}/inbox/mock-channel`)
  await until(async () => !(await page.$(".w-top > .s-banner[data-phase]")), {
    what: "실시간 연결",
  })
  if (o.list ?? true) await listed(page)
}

/** 복사본 목록을 받음 — 고르기 칸에 문의가 들어오고 「다시 불러오기」가 풀림 @param {import("puppeteer").Page} page */
async function listed(page) {
  await until(
    () =>
      page
        .evaluate(
          (sel) =>
            !!(
              /** @type {HTMLSelectElement | null} */ (
                document.querySelector(sel)
              )?.value
            ) &&
            !(
              /** @type {HTMLButtonElement} */ (
                document.querySelector(".a-reload")
              ).disabled
            ),
          SELECT,
        )
        .catch(() => false),
    { what: "복사본 목록" },
  )
}

/** 라디오 줄(이름 · 고름 · 막힘 · 설명) @param {import("puppeteer").Page} page @param {string} group 묶음 이름 */
const radios = (page, group) =>
  page.$$eval(`.s-radios[aria-label="${group}"] .s-radio`, (ls) =>
    ls.map((l) => {
      const i = /** @type {HTMLInputElement} */ (l.querySelector("input"))
      return {
        t: l.querySelector(".s-rn")?.textContent ?? "",
        checked: i.checked,
        disabled: i.disabled,
        hint: l.querySelector(".s-hint")?.textContent ?? "",
      }
    }),
  )

/** 라디오를 누름(보이는 표지 — 사람이 누르는 곳) @param {import("puppeteer").Page} page @param {string} group @param {string} name */
async function pick(page, group, name) {
  const i = (await radios(page, group)).findIndex((r) => r.t === name)
  assert.ok(i >= 0, `${group}에 ${name} 없음`)
  const boxes = await page.$$(
    `.s-radios[aria-label="${group}"] .s-radio .s-box`,
  )
  await boxes[i].click()
  await until(async () => (await radios(page, group))[i].checked, {
    what: `${name} 고름`,
  })
}

/**
 * 보내기를 누르고 결과가 새로 설 때까지 — 결과 칸 글. 앱은 결과를 그린 같은 차례에 목록 다시 받기를 시작해 「다시 불러오기」를 막으므로
 * 결과가 있고 그 단추가 풀렸으면 새 복사본까지 받은 것(다음 시나리오가 새 복사본을 봄)
 * @param {import("puppeteer").Page} page
 */
async function pressSend(page) {
  // 목록을 받는 동안 앱은 보내기를 막음 — 풀린 뒤 누름(막힌 단추 누르기는 아무 일도 없어 결과를 기다리다 넘김 · 목록 늦음 주입 3/6에서 드러남)
  await until(
    () =>
      page.$eval(SEND, (b) => !(/** @type {HTMLButtonElement} */ (b).disabled)),
    { what: "보내기 풀림" },
  )
  await page.$eval(RESULT, (e) => e.replaceChildren())
  await page.click(SEND)
  await until(
    () =>
      page.evaluate(
        (res) =>
          !!document.querySelector(`${res} > *`) &&
          !(
            /** @type {HTMLButtonElement} */ (
              document.querySelector(".a-reload")
            ).disabled
          ),
        RESULT,
      ),
    { what: "보낸 결과 · 새 목록" },
  )
  return textOf(page, RESULT)
}

/** 결과 알약 글 @param {import("puppeteer").Page} page */
const resultBadge = (page) => textOf(page, `${RESULT} .s-kv .s-badge`)

describe("Chrome — 웹훅 충돌 표시(SC-3.5)", () => {
  it("T-93 T-141 충돌 → 띠 · 목록 줄 알약 · 요약 · 셸 사고 띠 · 웹훅 기록 칸 · 상담원이 바꿔도 그대로 · 높은 버전 반영 → 「풀림」(열어 둔 동안만)", async () => {
    const { page, errors } = await newPage()
    try {
      await login(page)
      const c = await makeConflict(page)
      await openConv(page, c.conversationId)
      await shown(page, `${BAND}[data-review="open"]`)
      const d = await detail(page, c.conversationId)
      assert.ok(d.review, "서버 충돌")
      const band = await textOf(page, BAND)
      assert.ok(band.includes(W.reviewTitle), band)
      assert.ok(
        band.includes(
          W.reviewDetail(
            T.status[/** @type {"done"} */ (d.review.currentStatus)],
            T.status[/** @type {"done"} */ (d.review.incomingStatus)],
            d.review.version,
            stamp(d.review.receivedAt),
          ),
        ),
        band,
      )
      assert.ok(band.includes(W.mockIncident), "모의 채널 사고 표시")
      // 띠는 답장 칸 바로 위(README N61)
      assert.equal(
        await page.$eval(BAND, (b) =>
          b.parentElement?.nextElementSibling?.classList.contains("a-reply"),
        ),
        true,
      )
      // 목록 줄 「확인 필요」 알약(상태 알약 뒤) · 목록 위 요약 · 셸 띠
      const row = `a.s-item[data-id="${c.conversationId}"]`
      await shown(page, row)
      const pills = await page.$$eval(`${row} .a-pills .s-badge`, (bs) =>
        bs.map((b) => b.textContent ?? ""),
      )
      assert.equal(pills[1], W.needsReview, pills.join(","))
      const ids = await reviewIds(page)
      assert.ok(ids.includes(c.conversationId))
      assert.equal(
        await textOf(page, ".w-col[data-key='list'] > .a-slot .s-banner"),
        W.reviewSummary(ids.length),
      )
      assert.ok((await textOf(page, "[data-incident]")).includes(W.incident))
      // 웹훅 기록 — 받은 차례 · 이벤트 ID 앞 8자 · 결과 글 · 키보드로 펼침(details)
      await shown(page, `${HOOKS} > summary`)
      assert.equal(
        await textOf(page, `${HOOKS} > summary`),
        W.log(d.webhookLog.length),
      )
      await page.click(`${HOOKS} > summary`)
      await shown(page, `${HOOKS} .a-hookrows > .s-row`)
      const logRows = await page.$$eval(`${HOOKS} .a-hookrows > .s-row`, (rs) =>
        rs.map((r) => [r.getAttribute("data-event"), r.textContent ?? ""]),
      )
      assert.deepEqual(
        logRows.map((r) => r[0]),
        d.webhookLog.map((/** @type {any} */ x) => x.eventId),
      )
      const last = d.webhookLog.at(-1)
      const lastRow = String(logRows.at(-1)?.[1] ?? "")
      assert.ok(lastRow.includes(last.eventId.slice(0, 8)), lastRow)
      assert.ok(lastRow.includes(W.result.conflict), lastRow)
      // 상담원이 상태를 바꿔도 풀리지 않음(README N13)
      assert.equal(
        (
          await call(
            page,
            `/api/inbox/conversations/${c.conversationId}/status`,
            {
              status: "waiting",
            },
          )
        ).status,
        200,
      )
      await until(
        async () => (await textOf(page, ".a-head")).includes(T.status.waiting),
        { what: "상태 대기" },
      )
      assert.equal(
        await page.$eval(BAND, (b) => b.getAttribute("data-review")),
        "open",
      )
      // 높은 버전 반영 → 「풀림」 · 알약 · 요약 줄어듦 · 기록 줄 더해짐(실시간)
      const up = await sendApi(page, {
        channel: c.channel,
        scenario: "advance",
        inquiryId: c.inquiryId,
      })
      assert.equal(up.result, "applied")
      await until(
        async () =>
          (await textOf(page, `${BAND}[data-review="resolved"]`)).includes(
            W.resolvedDetail(
              T.status[/** @type {"done"} */ (up.status)],
              up.version,
              null,
            ).split(" · ")[0],
          ) && (await textOf(page, BAND)).includes(W.version(up.version)),
        { what: "풀림 띠" },
      )
      assert.ok((await textOf(page, BAND)).includes(W.resolvedTitle))
      await until(
        async () =>
          !(
            await page.$$eval(`${row} .a-pills .s-badge`, (bs) =>
              bs.map((b) => b.textContent ?? ""),
            )
          ).includes(W.needsReview),
        { what: "알약 없어짐" },
      )
      await until(
        async () =>
          (await page.$$(`${HOOKS} .a-hookrows > .s-row`)).length ===
          Math.min(20, d.webhookLog.length + 1),
        { what: "기록 줄 더해짐" },
      )
      const left = await reviewIds(page)
      assert.ok(!left.includes(c.conversationId))
      if (left.length === 0) {
        await gone(page, "[data-incident]")
        await gone(page, ".w-col[data-key='list'] > .a-slot .s-banner")
      }
      // 다른 대화로 갔다 오면 띠가 없음
      const other = await page.$eval(
        `a.s-item:not([data-id="${c.conversationId}"])`,
        (a) => a.getAttribute("data-id"),
      )
      await page.click(`a.s-item[data-id="${other}"]`)
      await until(
        async () =>
          (await page.evaluate(() => location.pathname)) ===
          `/inbox/c/${other}`,
      )
      await page.click(row)
      await shown(page, `${HOOKS} > summary`)
      assert.equal(await page.$(BAND), null)
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  it("T-93 셸 사고 띠 「문의 보기」 → 첫 확인 필요 문의 · 웹 채팅 대화에는 띠 · 기록 칸이 없음", async () => {
    const { page, errors } = await newPage()
    try {
      await login(page)
      const c = await makeConflict(page, "email")
      await visit(page, `${s.url}/inbox`)
      await shown(page, "[data-incident] button")
      const first = (await reviewIds(page))[0]
      await page.click("[data-incident] button")
      await until(
        async () =>
          (await page.evaluate(() => location.pathname)) ===
          `/inbox/c/${first}`,
        { what: "첫 문의로" },
      )
      await shown(page, `${BAND}[data-review="open"]`)
      // 웹 채팅 대화(시드)
      const web = await page.evaluate(async () => {
        const j = await (
          await fetch("/api/inbox/conversations?channel=web")
        ).json()
        return j.items[0].id
      })
      await openConv(page, web)
      assert.equal(await page.$(BAND), null)
      assert.equal(
        await page.$eval(HOOKS, (d) => /** @type {HTMLElement} */ (d).hidden),
        true,
      )
      // 정리 — 이 시험이 만든 충돌을 풂(다른 시험의 셸 띠 단언에 남지 않게)
      await sendApi(page, {
        channel: c.channel,
        scenario: "advance",
        inquiryId: c.inquiryId,
      })
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })
})

describe("Chrome — 모의 채널 보내기(SC-7)", () => {
  it("T-103 T-141 레일에서 엶 · 시나리오마다 받은 결과 · 같은 이벤트 다시 「처음 응답 그대로」 · 보낼 수 없는 시나리오는 까닭 · 기대와 다르면 한 줄 · 문의 열기 · 비밀 값 없음", async () => {
    const { page, errors, bodies } = await newPage()
    try {
      await login(page)
      await page.click(`.w-rail a.s-navi[href="/inbox/mock-channel"]`)
      await until(
        async () =>
          (await page.evaluate(() => location.pathname)) ===
          "/inbox/mock-channel",
      )
      await listed(page)
      assert.ok(
        (await textOf(page, ".w-col[data-key='page']")).includes(M.demoTitle),
      )
      assert.equal(
        await page.$eval(`.w-rail a.s-navi[href="/inbox/mock-channel"]`, (a) =>
          a.getAttribute("aria-current"),
        ),
        "page",
      )
      await pick(page, M.channel, M.channels.email.t)
      await pick(page, M.scenario, M.scenarios.new.t)
      await pressSend(page)
      assert.equal(await resultBadge(page), W.result.applied)
      // 새 문의는 고른 문의가 됨 — 버전 1이라 거꾸로 · 완료가 아니라 전이 표 밖은 막힘(까닭)
      const inquiryId = await page.$eval(
        SELECT,
        (e) => /** @type {HTMLSelectElement} */ (e).value,
      )
      const mine = async () =>
        (await call(page, "/api/inbox/mock-channel")).data.items.find(
          (/** @type {any} */ x) => x.inquiryId === inquiryId,
        )
      const it0 = await mine()
      assert.equal(it0.version, 1)
      const link = await page.$eval(`${RESULT} a.s-link`, (a) =>
        a.getAttribute("href"),
      )
      assert.equal(link, `/inbox/c/${it0.conversationId}`)
      const rs = await radios(page, M.scenario)
      const by = Object.fromEntries(rs.map((r) => [r.t, r]))
      assert.equal(by[M.scenarios.stale.t].disabled, true)
      assert.equal(by[M.scenarios.stale.t].hint, M.reasons.version_one)
      assert.equal(by[M.scenarios.not_allowed.t].disabled, true)
      assert.equal(by[M.scenarios.not_allowed.t].hint, M.reasons.not_done)
      assert.equal(by[M.scenarios.advance.t].disabled, false)

      await pick(page, M.scenario, M.scenarios.replay.t)
      await pressSend(page)
      assert.equal(await resultBadge(page), M.replayOf(W.result.applied))
      await pick(page, M.scenario, M.scenarios.advance.t)
      await pressSend(page)
      assert.equal(await resultBadge(page), W.result.applied)
      await pick(page, M.scenario, M.scenarios.stale.t)
      await pressSend(page)
      assert.equal(await resultBadge(page), W.result.stale)
      await pick(page, M.scenario, M.scenarios.conflict.t)
      await pressSend(page)
      assert.equal(await resultBadge(page), W.result.conflict)
      assert.equal(
        await page.$(`${RESULT} .s-banner`),
        null,
        "기대대로면 한 줄 없음",
      )
      await pick(page, M.scenario, M.scenarios.advance.t)
      await pressSend(page)
      assert.equal((await mine()).status, "done")
      await pick(page, M.scenario, M.scenarios.not_allowed.t)
      await pressSend(page)
      assert.equal(await resultBadge(page), W.result.not_allowed)
      // 상담원이 복사본 다음 상태(대기)로 먼저 바꿈 → 같은 버전 다른 상태가 「버림(같은 상태)」 · 까닭 한 줄(README N58)
      assert.equal(
        (
          await call(
            page,
            `/api/inbox/conversations/${it0.conversationId}/status`,
            { status: "waiting" },
          )
        ).status,
        200,
      )
      await pick(page, M.scenario, M.scenarios.conflict.t)
      await pressSend(page)
      assert.equal(await resultBadge(page), W.result.same)
      assert.equal(await textOf(page, `${RESULT} .s-banner`), M.differs)
      // 문의 열기 → 그 대화(같은 셸)
      await page.click(`${RESULT} a.s-link`)
      await until(
        async () =>
          (await page.evaluate(() => location.pathname)) ===
          `/inbox/c/${it0.conversationId}`,
      )
      await shown(page, `${HOOKS} > summary`)
      // 비밀 값은 브라우저로 온 어느 응답 · 쪽에도 없음
      const seen = [...(await Promise.all(bodies)), await page.content()].join(
        "\n",
      )
      for (const v of Object.values(SECRETS))
        assert.equal(seen.includes(v), false)
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  it("T-141 빈 · 목록 오류 · 보내는 중 · 보내기 오류 · 빈도 한도 · 대화 수 상한", async () => {
    const { page, errors, net } = await newPage()
    try {
      await login(page)
      // 목록 오류 → 「불러오지 못했습니다」 + 다시 시도
      net.hook = (r) =>
        isList(r)
          ? (void respondJson(r, 500, { error: "internal" }), true)
          : false
      await openMock(page, { list: false })
      await until(
        async () =>
          (await textOf(page, ".w-col[data-key='page']")).includes(
            M.loadFailed,
          ),
        {
          what: "목록 오류",
        },
      )
      // 다시 시도 — 고장을 붙잡기로 바꾼 뒤 누름(시험 위생 ⑫) → 빈 목록으로 답함
      /** @type {import("puppeteer").HTTPRequest[]} */
      const held = []
      net.hook = (r) => (isList(r) ? (held.push(r), true) : false)
      await page.click(".s-banner[data-tone='danger'] button")
      await until(async () => held.length === 1, { what: "붙잡은 목록" })
      await respondJson(held[0], 200, { items: [] })
      net.hook = null
      await until(async () => (await textOf(page, SELECT)) === M.noInquiry, {
        what: "빈 목록",
      })
      assert.equal(
        await page.$eval(
          SELECT,
          (e) => /** @type {HTMLSelectElement} */ (e).disabled,
        ),
        true,
      )
      for (const r of await radios(page, M.scenario)) {
        if (r.t === M.scenarios.new.t) assert.equal(r.disabled, false)
        else {
          assert.equal(r.disabled, true, r.t)
          assert.equal(r.hint, M.reasons.none, r.t)
        }
      }
      // 보내는 중(요청을 붙잡음) → 보내기 오류(502)
      const sends = /** @type {import("puppeteer").HTTPRequest[]} */ ([])
      net.hook = (r) => (isSend(r) ? (sends.push(r), true) : false)
      await page.click(SEND)
      await until(async () => sends.length === 1, { what: "붙잡은 보내기" })
      assert.equal(await textOf(page, SEND), M.sending)
      assert.equal(
        await page.$eval(SEND, (b) => b.getAttribute("aria-busy")),
        "true",
      )
      await respondJson(sends[0], 502, {
        error: "mock_send_failed",
        message: COPY.errors.mock_send_failed,
      })
      await until(async () => (await textOf(page, RESULT)).includes(M.failed), {
        what: "보내기 오류",
      })
      assert.ok(
        (await textOf(page, RESULT)).includes(COPY.errors.mock_send_failed),
      )
      // 대화 수 상한(웹훅 429 tenant_full 그대로)
      await until(
        async () =>
          !(await page.$eval(
            SEND,
            (b) => /** @type {HTMLButtonElement} */ (b).disabled,
          )),
      )
      await page.click(SEND)
      await until(async () => sends.length === 2, { what: "둘째 보내기" })
      await respondJson(sends[1], 429, {
        error: "tenant_full",
        message: COPY.errors.tenant_full,
      })
      await until(
        async () =>
          (await textOf(page, RESULT)).includes(COPY.errors.tenant_full),
        { what: "상한" },
      )
      // 빈도 한도 → 보내기 막힘 + 「잠시 뒤 다시 보내 주십시오.」 → 풀림
      await until(
        async () =>
          !(await page.$eval(
            SEND,
            (b) => /** @type {HTMLButtonElement} */ (b).disabled,
          )),
      )
      await page.click(SEND)
      await until(async () => sends.length === 3, { what: "셋째 보내기" })
      await respondJson(sends[2], 429, { error: "rate_limited", retryAfter: 1 })
      await until(
        async () => (await textOf(page, ".a-sendrow")).includes(M.limited),
        { what: "빈도 한도" },
      )
      assert.equal(
        await page.$eval(
          SEND,
          (b) => /** @type {HTMLButtonElement} */ (b).disabled,
        ),
        true,
      )
      net.hook = null
      await until(
        async () => !(await textOf(page, ".a-sendrow")).includes(M.limited),
        { what: "빈도 한도 풀림", timeoutMs: 5000 },
      )
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  for (const width of WIDTHS)
    it(`T-142 키보드만으로 보내기 · 웹훅 기록 펼침 · 초점 표시(${width})`, async () => {
      const { page, errors } = await newPage({ width })
      try {
        await login(page)
        await visit(page, `${s.url}/inbox`)
        await shown(page, "a.s-item")
        // 1280 · 768은 레일 항목 · 360은 위 막대 아이콘 단추(README N60)
        const opener =
          width === 360
            ? `.w-top button[aria-label="${M.nav}"]`
            : `.w-rail a.s-navi[href="/inbox/mock-channel"]`
        await shown(page, opener)
        await page.focus(opener)
        await page.keyboard.press("Enter")
        await until(
          async () =>
            (await page.evaluate(() => location.pathname)) ===
            "/inbox/mock-channel",
        )
        await listed(page)
        // 채널 라디오 → 화살표로 이메일 · Tab → 시나리오(고른 줄) · 「새 문의」 그대로 · Tab으로 보내기까지 → Enter
        await page.focus(`.s-radios[aria-label="${M.channel}"] input:checked`)
        await page.keyboard.press("ArrowDown")
        await until(async () => (await radios(page, M.channel))[1].checked, {
          what: "이메일",
        })
        const ring = await page.evaluate(() => {
          const e = /** @type {HTMLElement} */ (document.activeElement)
          const st = getComputedStyle(
            /** @type {Element} */ (e.nextElementSibling),
          )
          return st.outlineStyle !== "none" && parseFloat(st.outlineWidth) > 0
        })
        assert.equal(ring, true, "라디오 초점 표시")
        await page.keyboard.press("Tab")
        assert.equal(
          await page.evaluate(() =>
            document.activeElement
              ?.closest(".s-radios")
              ?.getAttribute("aria-label"),
          ),
          M.scenario,
        )
        for (let i = 0; i < 8; i++) {
          if (
            await page.evaluate(
              (sel) => document.activeElement?.matches(sel),
              SEND,
            )
          )
            break
          await page.keyboard.press("Tab")
        }
        assert.equal(
          await page.evaluate(
            (sel) => document.activeElement?.matches(sel),
            SEND,
          ),
          true,
        )
        await page.keyboard.press("Enter")
        await shown(page, `${RESULT} a.s-link`)
        assert.equal(await resultBadge(page), W.result.applied)
        // 결과 링크 → 대화 · 웹훅 기록을 키보드로 펼침
        await page.focus(`${RESULT} a.s-link`)
        await page.keyboard.press("Enter")
        await shown(page, `${HOOKS} > summary`)
        await page.focus(`${HOOKS} > summary`)
        const summaryRing = await page.evaluate(() => {
          const st = getComputedStyle(
            /** @type {Element} */ (document.activeElement),
          )
          return st.outlineStyle !== "none" && parseFloat(st.outlineWidth) > 0
        })
        assert.equal(summaryRing, true, "기록 칸 초점 표시")
        await page.keyboard.press("Enter")
        await shown(page, `${HOOKS}[open] .a-hookrows > .s-row`)
        assert.deepEqual(errors, [])
      } finally {
        await page.close()
      }
    })
})

// 상태 그림은 고객사 B 상담원으로 — 보내기 빈도 한도(상담원마다 1분 30번)를 앞 시험(고객사 A)과 나눠 씀 ·
// 같은 쪽에서 폭만 바꿔 찍어 보내기 수를 줄임(테마 하나에 6번 — 새 문의 1 · 충돌 3 · 풀기 1 · 보낸 결과 1)
describe("Chrome — 모의 채널 늦게 온 결과(T-105 · 결정 D-043)", () => {
  it("T-105 새 문의를 보내는 동안(붙잡아 둠) 다른 시나리오 · 문의를 고름 → 늦게 온 결과가 고른 문의를 새 문의로 바꾸지 않음", async () => {
    const { page, errors, net } = await newPage()
    try {
      await login(page)
      await openMock(page)
      await pick(page, M.channel, M.channels.store.t)
      await pick(page, M.scenario, M.scenarios.new.t)
      /** @type {import("puppeteer").HTTPRequest[]} */
      const held = []
      net.hook = (r) => (isSend(r) ? (held.push(r), true) : false)
      await until(
        () =>
          page.$eval(
            SEND,
            (b) => !(/** @type {HTMLButtonElement} */ (b).disabled),
          ),
        { what: "보내기 풀림" },
      )
      await page.click(SEND)
      await until(async () => held.length === 1, { what: "새 문의(붙잡음)" })
      net.hook = null
      // 보내는 동안 다른 시나리오 · 그 채널의 다른 문의를 고름
      await pick(page, M.scenario, M.scenarios.advance.t)
      const values = await page.$$eval(`${SELECT} option`, (os) =>
        os.map((o) => /** @type {HTMLOptionElement} */ (o).value),
      )
      const chosen = values.at(-1)
      assert.ok(chosen, "고를 문의")
      await page.select(SELECT, chosen)
      void (/** @type {import("puppeteer").HTTPRequest} */ (held[0]).continue())
      // 결과가 서고 새 목록을 받음(pressSend와 같은 끝 조건)
      await until(
        () =>
          page.evaluate(
            (res) =>
              !!document.querySelector(`${res} > *`) &&
              !(
                /** @type {HTMLButtonElement} */ (
                  document.querySelector(".a-reload")
                ).disabled
              ),
            RESULT,
          ),
        { what: "보낸 결과 · 새 목록" },
      )
      assert.equal(await resultBadge(page), W.result.applied)
      assert.equal(
        await page.$eval(
          SELECT,
          (e) => /** @type {HTMLSelectElement} */ (e).value,
        ),
        chosen,
      )
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })
})

describe("Chrome — 웹훅 · 모의 채널 상태 화면(T-140 T-141)", () => {
  for (const theme of /** @type {const} */ (["light", "dark"]))
    it(
      `T-140 T-141 SC-3.5 · SC-7 · SH-1 사고 띠 상태 × 360 · 768 · 1280 · ${theme === "light" ? "밝음" : "어두움"} — 보내기 기본 · 결과 · 오류 · 빈 · 충돌 띠 · 기록 펼침 · 풀림 · 목록 알약 · 요약`,
      caseBudget(WIDTHS.length),
      async () => {
        const { page, errors, net } = await newPage({ theme })
        /** @param {string} what */
        const clean = async (what) =>
          assert.deepEqual(await screenProblems(page), [], `${what} ${theme}`)
        /** 지금 화면을 세 폭으로 @param {string} what */
        const allWidths = async (what) => {
          for (const width of WIDTHS) {
            await page.setViewport({ width, height: 800 })
            await clean(`${what} ${width}`)
          }
        }
        try {
          await login(page, "agent-b")
          await openMock(page)
          await allWidths("보내기 기본")
          await pick(page, M.scenario, M.scenarios.new.t)
          await pressSend(page)
          await allWidths("보낸 결과")
          net.hook = (r) =>
            isSend(r)
              ? (void respondJson(r, 502, {
                  error: "mock_send_failed",
                  message: COPY.errors.mock_send_failed,
                }),
                true)
              : false
          await page.click(SEND)
          await until(
            async () => (await textOf(page, RESULT)).includes(M.failed),
            {
              what: "오류",
            },
          )
          await allWidths("보내기 오류")
          net.hook = (r) =>
            isList(r) ? (void respondJson(r, 200, { items: [] }), true) : false
          await page.click(".a-reload")
          await until(
            async () => (await textOf(page, SELECT)) === M.noInquiry,
            {
              what: "빈",
            },
          )
          await allWidths("빈")
          net.hook = null

          const c = await makeConflict(page)
          await visit(page, `${s.url}/inbox?status=all`)
          await shown(page, `a.s-item[data-id="${c.conversationId}"]`)
          await shown(page, "[data-incident]")
          await allWidths("목록 알약 · 요약 · 셸 띠")
          await openConv(page, c.conversationId)
          await shown(page, `${BAND}[data-review="open"]`)
          await allWidths("충돌 띠")
          await page.click(`${HOOKS} > summary`)
          await shown(page, `${HOOKS}[open] .a-hookrows > .s-row`)
          await allWidths("기록 펼침")
          await sendApi(page, {
            channel: c.channel,
            scenario: "advance",
            inquiryId: c.inquiryId,
          })
          await shown(page, `${BAND}[data-review="resolved"]`)
          await allWidths("풀림")
          assert.deepEqual(errors, [])
        } finally {
          await page.close()
        }
      },
    )
})
