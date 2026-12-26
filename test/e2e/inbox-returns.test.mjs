// 교환 · 환불 · 입금 대조 화면(SC-4 · SC-4.1 · SC-4.2 · SC-4.3 — 순서 B13 · 결정 D-050) — 실제 서버 프로세스 + Chrome
//   시드(고객사 a): 1번 교환 수거 요청 · 받을 금액 0 / 2번 반품 입금 기다림 3,000 → 맞음 / 3번 교환 입금 기다림 5,000 → 같은 표기 4,000 입금이 금액 다름
//   시험마다 새 서버를 띄우지 않음 — 단계를 바꾸는 시험은 자기가 접수한 건만 옮기고, 시드 건을 바꾸는 시험(손 연결)은 그 줄만 본다
import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import { COPY } from "../../src/copy.js"
import { startServer } from "../helpers/server.mjs"
import { until } from "../helpers/until.mjs"
import { caseBudget } from "./budget.mjs"
import { fontsReady, launch, openPage, pathOf, visit } from "./browser.mjs"
import { screenProblems } from "./render.mjs"

const PORT = 4349
const R = COPY.returns
const WIDTHS = [360, 768, 1280]
const PAGE = ".w-col[data-key='page']"
const MAIN = ".w-col[data-key='main']"
const SIDE = ".w-col[data-key='side']"
const DRAWER = "dialog[data-kind='drawer']"
const DIALOG = "dialog[data-kind='dialog']"
/** 처리 건이 없는 고객사 a 주문들(접수 시험이 하나씩 씀 — 같은 주문에 끝나지 않은 건은 하나뿐) */
const FREE_ORDERS = [
  "OD-20261221-0417",
  "OD-20261219-0912",
  "OD-20261223-1408",
  "OD-20261222-1915",
]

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

/** 새 쪽 — 콘솔 오류 · 쪽 오류를 모아 둠 @param {{ width?: number, theme?: "light" | "dark" }} [o] */
async function newPage(o = {}) {
  const page = await openPage(browser)
  /** @type {string[]} */
  const errors = []
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().startsWith("Failed to load resource"))
      errors.push(m.text())
  })
  page.on("pageerror", (e) => errors.push(String(e)))
  await page.setViewport({ width: o.width ?? 1280, height: 800 })
  await page.emulateMediaFeatures([
    { name: "prefers-color-scheme", value: o.theme ?? "light" },
  ])
  return { page, errors }
}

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
const textOf = (page, sel) =>
  page.$eval(sel, (e) => /** @type {HTMLElement} */ (e).innerText)

/** 로그인 단추는 계정 값으로 고른다(시험 위생 ⑥) @param {import("puppeteer").Page} page @param {string} [account] */
async function login(page, account = "agent-a") {
  await visit(page, `${s.url}/login`)
  await shown(page, `button[data-account="${account}"]`)
  await page.click(`button[data-account="${account}"]`)
  await shown(page, "a.s-item")
  await fontsReady(page)
}

/** 쪽의 API 응답(세션 쿠키로) @param {import("puppeteer").Page} page @param {string} path @param {unknown} [body] */
const call = (page, path, body) =>
  page.evaluate(
    async (p, b) => {
      const r = await fetch(p, {
        method: b === undefined ? "GET" : "POST",
        headers:
          b === undefined
            ? { Accept: "application/json" }
            : { "Content-Type": "application/json" },
        body: b === undefined ? undefined : JSON.stringify(b),
      })
      return { status: r.status, data: await r.json().catch(() => null) }
    },
    path,
    body,
  )

/** 웹 채팅 대화 하나(시드 — 주문 없음) @param {import("puppeteer").Page} page */
async function webConversation(page) {
  const r = await call(page, "/api/inbox/conversations?channel=web")
  const c = r.data.items[0]
  assert.ok(c, "웹 채팅 대화")
  return String(c.id)
}

/** 시드 처리 건 ID(번호로) @param {import("puppeteer").Page} page @param {number} no */
async function caseByNo(page, no) {
  const r = await call(page, "/api/inbox/returns")
  const c = r.data.items.find((/** @type {any} */ x) => x.no === no)
  assert.ok(c, `처리 건 ${no}`)
  return c
}

/** API로 접수(화면 밖 준비) @param {import("puppeteer").Page} page @param {string} orderNo @param {number} amountDue */
async function intakeByApi(page, orderNo, amountDue) {
  const r = await call(page, "/api/inbox/returns", {
    conversationId: await webConversation(page),
    kind: "return",
    orderNo,
    reason: "시험 접수",
    amountDue,
  })
  assert.equal(r.status, 201, JSON.stringify(r.data))
  return r.data.case
}

describe("Chrome — 교환 · 환불 · 입금 대조(SC-4)", () => {
  it(
    "T-134 대화 옆 칸에서 접수(칸 검사 · 열린 건 경고) → 상세로 가서 「접수했습니다.」 · 다음 단계 단추로 옮김 · 옆 칸 카드에 실시간",
    caseBudget(2),
    async () => {
      const { page, errors } = await newPage()
      try {
        await login(page)
        const conv = await webConversation(page)
        await visit(page, `${s.url}/inbox/c/${conv}`)
        await shown(page, `${SIDE} [data-intake]`)
        await page.click(`${SIDE} [data-intake]`)
        await shown(page, `${DIALOG} form.a-intake`)
        // 꼴이 틀리면 보내지 않음 — 칸마다 까닭
        await page.$eval(`${DIALOG} [data-field='orderNo'] input`, (i) => {
          const input = /** @type {HTMLInputElement} */ (i)
          input.value = ""
        })
        const before = await call(page, "/api/inbox/returns")
        await page.click(`${DIALOG} button[type='submit']`)
        await until(
          () => page.$$eval(`${DIALOG} .s-err`, (e) => e.length === 2),
          { what: "주문 번호 · 까닭 칸 오류" },
        )
        assert.equal(
          (await call(page, "/api/inbox/returns")).data.items.length,
          before.data.items.length,
        )
        // 같은 주문에 끝나지 않은 건 → 경고 + 그 건 링크
        await page.type(
          `${DIALOG} [data-field='orderNo'] input`,
          "OD-20261220-0233",
        )
        await page.type(`${DIALOG} textarea`, "치수를 바꾸십니다.")
        await page.click(`${DIALOG} button[type='submit']`)
        await shown(page, `${DIALOG} .s-banner[data-tone='warning'] a`)
        assert.match(await textOf(page, `${DIALOG} .s-banner`), /RT-0001/)
        // 다른 주문으로 접수 → 상세 · 알림
        await page.$eval(`${DIALOG} [data-field='orderNo'] input`, (i) => {
          const input = /** @type {HTMLInputElement} */ (i)
          input.value = ""
        })
        await page.type(
          `${DIALOG} [data-field='orderNo'] input`,
          FREE_ORDERS[0],
        )
        await page.click(`${DIALOG} button[type='submit']`)
        await until(
          () =>
            page.evaluate(() =>
              location.pathname.startsWith("/inbox/returns/"),
            ),
          {
            what: "상세로 감",
          },
        )
        await shown(page, `${MAIN} .a-rethead h1`)
        assert.match(
          await textOf(page, ".w-ov[data-kind='toast']"),
          new RegExp(R.created),
        )
        assert.equal(
          await page.$eval(
            `${MAIN} .a-rethead [data-stage]`,
            (e) => /** @type {HTMLElement} */ (e).dataset.stage,
          ),
          "received",
        )
        // 다음 단계 단추 → 「수거 요청으로 바꿨습니다.」
        await page.click(
          `${MAIN} .a-retacts button[data-next='pickup_requested']`,
        )
        await until(
          () =>
            page
              .$eval(
                `${MAIN} .a-rethead [data-stage]`,
                (e) => /** @type {HTMLElement} */ (e).dataset.stage,
              )
              .then((v) => v === "pickup_requested"),
          { what: "수거 요청으로" },
        )
        assert.match(
          await textOf(page, `${MAIN} .s-banner[data-tone='success']`),
          new RegExp(R.moved(R.stage.pickup_requested)),
        )
        // 원래 대화로 — 옆 칸 카드에 그 건(단계 알약)
        const id = await page.evaluate(() =>
          location.pathname.split("/").at(-1),
        )
        await page.click(`${SIDE} a[href^='/inbox/c/']`)
        await shown(page, `${SIDE} [data-case='${id}']`)
        assert.equal(
          await page.$eval(
            `${SIDE} [data-case='${id}'] [data-stage]`,
            (e) => /** @type {HTMLElement} */ (e).dataset.stage,
          ),
          "pickup_requested",
        )
        // 다른 탭이 옮기면 카드가 실시간으로
        const c = (await call(page, `/api/inbox/returns/${id}`)).data
        assert.equal(
          (
            await call(page, `/api/inbox/returns/${id}/stage`, {
              stage: "picked_up",
              version: c.version,
            })
          ).status,
          200,
        )
        await until(
          () =>
            page
              .$eval(
                `${SIDE} [data-case='${id}'] [data-stage]`,
                (e) => /** @type {HTMLElement} */ (e).dataset.stage,
              )
              .then((v) => v === "picked_up"),
          { what: "옆 칸 카드 실시간" },
        )
        assert.deepEqual(errors, [])
      } finally {
        await page.close()
      }
    },
  )

  it(
    "T-134 두 탭이 같은 판에서 바꾸면 뒤 탭은 「다른 곳에서 바뀐 단계를 보여 드립니다」 + 새 단계 · 실시간이면 뒤 탭도 새 단계 · 거절은 확인 창 뒤",
    caseBudget(3),
    async () => {
      const one = await newPage()
      await login(one.page)
      const c = await intakeByApi(one.page, FREE_ORDERS[1], 0)
      // 뒤 탭은 나중에 염 — 누르는 쪽이 맨 앞(시험 위생 ⑪)
      const two = await newPage()
      try {
        // 뒤 탭은 로그인한 뒤 실시간 연결을 막아 옛 판을 들고 있게(스트림만 끊음 — 쪽 API는 그대로)
        let block = false
        await two.page.setRequestInterception(true)
        two.page.on("request", (r) => {
          if (r.isInterceptResolutionHandled()) return
          if (block && pathOf(r.url()) === "/api/inbox/stream") void r.abort()
          else void r.continue()
        })
        await login(two.page)
        block = true
        await visit(two.page, `${s.url}/inbox/returns/${c.id}`)
        await shown(
          two.page,
          `${MAIN} .a-retacts button[data-next='pickup_requested']`,
        )
        await one.page.bringToFront()
        assert.equal(
          (
            await call(one.page, `/api/inbox/returns/${c.id}/stage`, {
              stage: "pickup_requested",
              version: 1,
            })
          ).status,
          200,
        )
        await two.page.bringToFront()
        await two.page.click(
          `${MAIN} .a-retacts button[data-next='pickup_requested']`,
        )
        await shown(two.page, `${MAIN} .s-banner[data-tone='warning']`)
        assert.match(
          await textOf(two.page, `${MAIN} .s-banner[data-tone='warning']`),
          new RegExp(COPY.errors.version_conflict),
        )
        assert.equal(
          await two.page.$eval(
            `${MAIN} .a-rethead [data-stage]`,
            (e) => /** @type {HTMLElement} */ (e).dataset.stage,
          ),
          "pickup_requested",
        )
        // 실시간 탭 — 다른 곳의 바뀜이 들어옴
        await one.page.bringToFront()
        await visit(one.page, `${s.url}/inbox/returns/${c.id}`)
        await shown(
          one.page,
          `${MAIN} .a-rethead [data-stage='pickup_requested']`,
        )
        assert.equal(
          (
            await call(one.page, `/api/inbox/returns/${c.id}/stage`, {
              stage: "picked_up",
              version: 2,
            })
          ).status,
          200,
        )
        await shown(one.page, `${MAIN} .a-rethead [data-stage='picked_up']`)
        // 거절 — 수거 완료에서는 단추 없음(표 밖) · 검수로 옮긴 뒤 확인 창 → 취소면 그대로 · 거절이면 끝
        assert.equal(
          await one.page.$(`${MAIN} button[data-next='rejected']`),
          null,
        )
        await one.page.click(
          `${MAIN} .a-retacts button[data-next='inspecting']`,
        )
        await shown(one.page, `${MAIN} button[data-next='rejected']`)
        await one.page.click(`${MAIN} button[data-next='rejected']`)
        await shown(one.page, `${DIALOG} .w-win`)
        await one.page.keyboard.press("Escape")
        await until(
          () =>
            one.page.evaluate(
              () =>
                document.activeElement?.getAttribute("data-next") ===
                "rejected",
            ),
          { what: "취소 뒤 거절 단추로 초점" },
        )
        assert.equal(
          (await call(one.page, `/api/inbox/returns/${c.id}`)).data.stage,
          "inspecting",
        )
        await one.page.click(`${MAIN} button[data-next='rejected']`)
        await shown(one.page, `${DIALOG} button[data-v='danger']`)
        await one.page.click(`${DIALOG} button[data-v='danger']`)
        await shown(one.page, `${MAIN} .a-rethead [data-stage='rejected']`)
        assert.equal(await one.page.$(`${MAIN} .a-retacts button`), null)
        assert.deepEqual(one.errors, [])
        assert.deepEqual(two.errors, [])
      } finally {
        await one.page.close()
        await two.page.close()
      }
    },
  )

  it(
    "T-134 처리 목록: 단계 탭(수 · 주소 ?stage=) · 「입금이 맞지 않는 건」 띠 → 입금 대조 · 줄 끝 다음 단계 단추로 옮김 · 입금 기다림인데 맞지 않으면 글",
    caseBudget(2),
    async () => {
      const { page, errors } = await newPage()
      try {
        await login(page)
        const mine = await intakeByApi(page, FREE_ORDERS[2], 0)
        await visit(page, `${s.url}/inbox/returns`)
        await shown(page, `${PAGE} tr[data-id='${mine.id}']`)
        assert.match(
          await textOf(page, `${PAGE} .s-banner[data-tone='warning']`),
          new RegExp(R.mismatchBand(1)),
        )
        const third = await caseByNo(page, 3)
        assert.match(
          await textOf(page, `${PAGE} tr[data-id='${third.id}']`),
          new RegExp(R.waitDeposit),
        )
        await page.click(
          `${PAGE} tr[data-id='${mine.id}'] button[data-next='pickup_requested']`,
        )
        await until(
          () =>
            page
              .$eval(
                `${PAGE} tr[data-id='${mine.id}'] [data-stage]`,
                (e) => /** @type {HTMLElement} */ (e).dataset.stage,
              )
              .then((v) => v === "pickup_requested"),
          { what: "줄 단계 바뀜" },
        )
        assert.match(
          await textOf(page, ".w-ov[data-kind='toast']"),
          new RegExp(R.moved(R.stage.pickup_requested)),
        )
        // 단계 탭 — 입금 기다림만 · 주소에 남음
        await page.click(`${PAGE} [role='tab']:nth-child(6)`)
        await until(
          () =>
            page.evaluate(() => location.search === "?stage=awaiting_deposit"),
          { what: "주소" },
        )
        const ids = await page.$$eval(`${PAGE} tr[data-id]`, (rs) =>
          rs.map((r) => /** @type {HTMLElement} */ (r).dataset.id),
        )
        assert.ok(ids.includes(third.id) && !ids.includes(mine.id))
        // 띠의 링크 → 입금 대조
        await page.click(`${PAGE} .s-banner[data-tone='warning'] a`)
        await shown(page, `${PAGE} tr[data-result]`)
        assert.equal(
          await page.evaluate(() => location.pathname),
          "/inbox/deposits",
        )
        assert.deepEqual(errors, [])
      } finally {
        await page.close()
      }
    },
  )

  it(
    "T-135 입금 대조: 요약 · 결과 탭(?result=) · 금액 다름 줄 「잇기」 → 짝이 골라진 서랍 · 남는 차액 · 이음 → 「이어 붙였습니다.」 · 맞음 + 손으로 이음 · 상세 기록",
    caseBudget(2),
    async () => {
      const { page, errors } = await newPage()
      try {
        await login(page)
        await visit(page, `${s.url}/inbox/deposits`)
        await shown(page, `${PAGE} tr[data-result='amount_mismatch']`)
        const third = await caseByNo(page, 3)
        await page.click(
          `${PAGE} tr[data-result='amount_mismatch'] button[data-act='link']`,
        )
        await shown(page, `${DRAWER} .w-win`)
        await until(
          () =>
            page
              .$eval(
                `${DRAWER} input[data-id='${third.id}']`,
                (i) => /** @type {HTMLInputElement} */ (i).checked,
              )
              .catch(() => false),
          { what: "짝이 골라진 채" },
        )
        assert.equal(
          await page.$eval(
            `${DRAWER} [data-diff]`,
            (e) => /** @type {HTMLElement} */ (e).dataset.diff,
          ),
          "1000",
        )
        await page.click(`${DRAWER} .s-cf button[data-v='primary']`)
        await until(() => page.$(DRAWER).then((d) => d === null), {
          what: "서랍 닫힘",
        })
        assert.match(
          await textOf(page, ".w-ov[data-kind='toast']"),
          new RegExp(R.linked),
        )
        await shown(
          page,
          `${PAGE} tr[data-case='${third.id}'][data-result='matched'] [data-manual]`,
        )
        // 결과 탭 — 주인 없는 입금만
        await page.click(`${PAGE} [role='tab']:nth-child(5)`)
        await until(
          () => page.evaluate(() => location.search === "?result=unowned"),
          { what: "주소" },
        )
        const results = await page.$$eval(`${PAGE} tr[data-result]`, (rs) =>
          rs.map((r) => /** @type {HTMLElement} */ (r).dataset.result),
        )
        assert.ok(results.length > 0 && results.every((r) => r === "unowned"))
        // 상세 — 결과 · 손으로 이음 · 기록 줄
        await visit(page, `${s.url}/inbox/returns/${third.id}`)
        await shown(page, `${MAIN} [data-result='matched']`)
        await shown(page, `${MAIN} [data-manual]`)
        assert.match(
          await textOf(page, `${MAIN} .s-tl`),
          /4,000원을 이었습니다/,
        )
        assert.deepEqual(errors, [])
      } finally {
        await page.close()
      }
    },
  )

  for (const theme of /** @type {const} */ (["light", "dark"]))
    it(
      `T-140 T-145 SC-4 · SC-4.1 · SC-4.2 · SC-4.3 상태 × 360 · 768 · 1280 · ${theme === "light" ? "밝음" : "어두움"} — 목록 · 상세 · 거절 확인 창 · 입금 대조 · 서랍 · 접수 창 · 목록 오류`,
      caseBudget(WIDTHS.length * 6),
      async () => {
        const { page, errors } = await newPage({ theme })
        /** @type {((r: import("puppeteer").HTTPRequest) => boolean) | null} */
        let hook = null
        await page.setRequestInterception(true)
        page.on("request", (r) => {
          if (r.isInterceptResolutionHandled()) return
          if (hook?.(r)) return
          void r.continue()
        })
        /** @param {string} what */
        const clean = async (what) =>
          assert.deepEqual(await screenProblems(page), [], `${what} ${theme}`)
        try {
          await login(page)
          const awaiting = await caseByNo(page, 2)
          const conv = await webConversation(page)
          for (const width of WIDTHS) {
            await page.setViewport({ width, height: 800 })
            await visit(page, `${s.url}/inbox/returns`)
            await shown(page, `${PAGE} tr[data-id]`)
            await clean(`${width} 목록`)
            await visit(page, `${s.url}/inbox/returns/${awaiting.id}`)
            await shown(page, `${MAIN} .a-rethead h1`)
            await clean(`${width} 상세`)
            await page.click(`${MAIN} button[data-next='rejected']`)
            await shown(page, `${DIALOG} .w-win`)
            await clean(`${width} 거절 확인 창`)
            await page.keyboard.press("Escape")
            await until(() => page.$(DIALOG).then((d) => d === null), {
              what: "창 닫힘",
            })
            await visit(page, `${s.url}/inbox/deposits`)
            await shown(page, `${PAGE} tr[data-result]`)
            await clean(`${width} 입금 대조`)
            await page.click(
              `${PAGE} tr[data-result='unowned'] button[data-act='find']`,
            )
            await shown(page, `${DRAWER} .w-win`)
            await until(
              () =>
                page.$eval(
                  `${DRAWER} .w-win`,
                  (w, none) =>
                    Boolean(w.querySelector("input[data-id]")) ||
                    /** @type {HTMLElement} */ (w).innerText.includes(none),
                  R.noCandidate,
                ),
              { what: "후보 · 후보 없음" },
            )
            await clean(`${width} 손으로 잇기 서랍`)
            await page.keyboard.press("Escape")
            await until(() => page.$(DRAWER).then((d) => d === null), {
              what: "서랍 닫힘",
            })
            // 접수 창 — 대화 옆 칸에서(768 · 360은 옆 칸을 엶)
            await visit(page, `${s.url}/inbox/c/${conv}`)
            if (width < 1280) {
              await shown(page, ".a-head button[data-side-open]")
              await page.click(".a-head button[data-side-open]")
            }
            await shown(page, `${SIDE} [data-intake]`)
            await page.click(`${SIDE} [data-intake]`)
            await shown(page, `${DIALOG} form.a-intake`)
            await clean(`${width} 접수 창`)
            await page.keyboard.press("Escape")
            await until(() => page.$(DIALOG).then((d) => d === null), {
              what: "접수 창 닫힘",
            })
            // 목록 오류 + 다시 시도
            hook = (r) => {
              if (
                pathOf(r.url()) !== "/api/inbox/returns" ||
                r.method() !== "GET"
              )
                return false
              void r.respond({
                status: 500,
                contentType: "application/json",
                body: "{}",
              })
              return true
            }
            await visit(page, `${s.url}/inbox/returns`)
            await shown(page, `${PAGE} .s-banner[data-tone='danger'] button`)
            await clean(`${width} 목록 오류`)
            hook = null
          }
          assert.deepEqual(errors, [])
        } finally {
          await page.close()
        }
      },
    )
})
