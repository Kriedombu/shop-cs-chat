// 상담 인박스 화면을 실제 Chrome으로(순서 B3 · 판정 표 S1 · S2) — 로그인 → 목록 → 대화 → 답장 → 상태 · 세 폭 × 밝음/어두움 모양 검사 · 키보드만 · 상태 명세
// 포트 4331(결정 D-010). 기다림은 조건이 설 때까지 다시 봄(until.mjs) · 화면 글은 문구 파일 값으로 단언(T-144)
import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { after, before, describe, it } from "node:test"
import { COPY } from "../../src/copy.js"
import { newId } from "../../src/server/ids.js"
import { SEED } from "../../src/server/seed.js"
import { secretEnvName, signatureHeader } from "../../src/server/webhook.js"
import { until } from "../helpers/until.mjs"
import { startServer } from "../helpers/server.mjs"
import { visitorNew } from "../helpers/visitor.mjs"
import { caseBudget } from "./budget.mjs"
import { fontsReady, launch, openPage, requestIs, visit } from "./browser.mjs"
import { screenProblems } from "./render.mjs"

const PORT = 4340
const T = COPY.inbox
const WIDTHS = [360, 768, 1280]
const LONG_NAME = "김하늘별빛바다구름산들바람"
/** 이 실행만의 고객사 B 스토어 웹훅 비밀 — 주문 번호가 맞지 않는 스토어 문의(옆 패널 「스토어 빈」 상태)를 만들 때만 씀 */
const STORE_SECRET_B = randomBytes(32).toString("base64url")

/** @type {Awaited<ReturnType<typeof startServer>>} */
let s
/** @type {import("puppeteer").Browser} */
let browser
before(async () => {
  s = await startServer({
    port: PORT,
    // 다시 붙기 간격을 줄여 「실시간 연결이 되지 않습니다」(거듭 실패)까지 몇 초로(api.md 손잡이 · 운영은 1)
    env: {
      APP_ORIGIN: `http://127.0.0.1:${PORT}`,
      STREAM_RETRY_SCALE: "0.05",
      [secretEnvName("b", "store")]: STORE_SECRET_B,
      // 방문자 새 대화를 여럿 엶(주문 패널 · 자동 분류 시험 — 같은 주소 1분 10번 한도 손잡이 · 운영 아님)
      SCS_WIDGET_OPEN_LIMIT: "1000",
    },
  })
  await s.waitEvent("boot.api_open")
  browser = await launch()
})
after(async () => {
  await browser?.close()
  await s?.stop()
})

/**
 * 새 쪽 — 콘솔 오류 · 쪽 오류(CSP 위반 포함)를 모아 둠
 * @param {{ width?: number, theme?: "light" | "dark" }} [o]
 */
async function newPage(o = {}) {
  const page = await openPage(browser)
  /** @type {string[]} */
  const errors = []
  // 응답 상태(401 · 404 …)를 브라우저가 찍는 「Failed to load resource」는 뺌 — 상태는 시험이 따로 단언한다. CSP 위반 · 쪽 오류는 남김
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

/** @param {import("puppeteer").Page} page */
const text = (page) => page.evaluate(() => document.body.innerText)

/** 로그인 단추는 계정 값으로 고른다(시험 위생 ⑥) @param {import("puppeteer").Page} page @param {string} [account] */
async function login(page, account = "agent-a") {
  await visit(page, `${s.url}/login`)
  await shown(page, `button[data-account="${account}"]`)
  await page.click(`button[data-account="${account}"]`)
  await shown(page, "a.s-item")
  await fontsReady(page)
}

/** 세션으로 대화 ID 찾기(목록 API · 모든 상태) @param {import("puppeteer").Page} page @param {(c: any) => boolean} pick */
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

/** 대화 열기(목록에 없을 수 있어 주소로) @param {import("puppeteer").Page} page @param {string} id */
async function openById(page, id) {
  await visit(page, `${s.url}/inbox/c/${id}`)
  await shown(page, ".a-msgs .s-msgs")
}

describe("Chrome — 상담 인박스 화면", () => {
  for (const theme of /** @type {const} */ (["light", "dark"]))
    it(
      `T-140 T-143 T-145 화면 다섯 × 360 · 768 · 1280 · ${theme === "light" ? "밝음" : "어두움"} — 가로 스크롤 0 · 768 이상 쪽 세로 넘침 0 · axe 0 · 모양 · 대비 · 데모 표시 · 긴 이름 · 2,000자`,
      caseBudget(WIDTHS.length),
      async () => {
        for (const width of WIDTHS) {
          const { page, errors } = await newPage({ width, theme })
          const at = `${width} ${theme}`
          try {
            // SC-1 로그인
            await visit(page, `${s.url}/login`)
            await shown(page, 'button[data-account="agent-a"]')
            assert.deepEqual(await screenProblems(page), [], `로그인 ${at}`)
            assert.ok((await text(page)).includes(T.demoTitle), at)

            // SH-1 + SC-2 목록(고른 대화 없음)
            await page.click('button[data-account="agent-a"]')
            await shown(page, "a.s-item")
            await fontsReady(page)
            assert.deepEqual(await screenProblems(page), [], `목록 ${at}`)
            // 줄이 많아 목록 열이 넘쳐도(전체 탭) 탭이 접혀 줄과 겹치지 않음 — 탭 가운데를 누르면 그 탭
            await page.click("#a-tab-all")
            await until(
              () =>
                page.$eval("#a-tab-all", (b) => {
                  const r = b.getBoundingClientRect()
                  const hit = document.elementFromPoint(
                    r.x + r.width / 2,
                    r.y + r.height / 2,
                  )
                  return r.height > 0 && b.contains(hit)
                }),
              { what: `전체 탭이 줄에 가리지 않음 ${at}` },
            )
            assert.deepEqual(await screenProblems(page), [], `목록 전체 ${at}`)
            await page.click("#a-tab-waiting")
            assert.ok((await text(page)).includes(COPY.demo.badge), at)

            // SC-3 대화 — 긴 이름 · 2,000자 글
            const long = await findConversation(
              page,
              (c) => c.customer === LONG_NAME,
            )
            await openById(page, long.id)
            // 2,000자 글이 화면에 다 그려짐(줄바꿈마다 문단 — 줄바꿈을 뺀 글이 같음)
            const detail = await page.evaluate(
              async (id) =>
                (await fetch(`/api/inbox/conversations/${id}`)).json(),
              long.id,
            )
            const big = detail.messages.reduce(
              (/** @type {any} */ a, /** @type {any} */ m) =>
                m.body.length > a.body.length ? m : a,
            )
            assert.ok(big.body.length >= 2000, `가장 긴 글 ${big.body.length}`)
            const drawn = await page.$$eval(".s-msg .s-bub", (b) =>
              b.map((x) => (x.textContent ?? "").length),
            )
            assert.ok(
              drawn.includes(big.body.replace(/\n/g, "").length),
              "2,000자 글 다 그림",
            )
            assert.deepEqual(await screenProblems(page), [], `대화 ${at}`)
            // 768 이상은 쪽이 화면 높이 — 열 · 메시지 줄만 스크롤하고 답장 칸은 아래에 남음(긴 대화가 쪽을 늘리지 않음)
            if (width >= 768)
              assert.equal(
                await page.evaluate(
                  () => document.documentElement.scrollHeight - innerHeight,
                ),
                0,
                `쪽 세로 넘침 ${at}`,
              )

            // SC-3.6 상태 고르기 말풍선
            await page.click(".a-head .a-anchor .s-btn:nth-child(2)")
            await shown(page, ".a-head .w-win [role='menuitem']")
            assert.deepEqual(await screenProblems(page), [], `상태 ${at}`)
            await page.keyboard.press("Escape")

            // 없는 대화(거절 — 찾을 수 없음)
            await visit(page, `${s.url}/inbox/c/c_none`)
            await until(async () => (await text(page)).includes(T.notFound), {
              what: "찾을 수 없음",
            })
            assert.deepEqual(await screenProblems(page), [], `없는 대화 ${at}`)
            assert.deepEqual(errors, [], at)
          } finally {
            await page.close()
          }
        }
      },
    )

  it("T-21 T-22 T-23 UC-1 로그인 → 대기 문의 열기 → 답장 → 완료 → 로그아웃 — 화면과 서버가 같음", async () => {
    const { page, errors } = await newPage()
    try {
      await login(page)
      // 대기 탭이 기본 · 줄마다 상태 알약
      assert.equal(
        await page.$eval(
          "[role='tab'][aria-selected='true']",
          (e) => e.textContent,
        ),
        T.status.waiting,
      )
      const first = await page.$eval(
        "a.s-item",
        (a) => /** @type {HTMLElement} */ (a).dataset.id,
      )
      await page.click("a.s-item")
      await shown(page, ".a-msgs .s-msgs")
      assert.equal(new URL(page.url()).pathname, `/inbox/c/${first}`)
      assert.equal(
        await page.$eval(
          "a.s-item[aria-current='true']",
          (a) => /** @type {HTMLElement} */ (a).dataset.id,
        ),
        first,
      )
      const before = await page.$$eval(".s-msg", (m) => m.length)

      // 답장 — 줄에 붙고 칸이 비고 대기 → 처리 중
      const reply = "확인해 보겠습니다. 잠시만 기다려 주십시오."
      await page.type(".a-reply textarea", reply)
      await page.click(".a-reply .s-btn[data-v='primary']")
      await until(
        async () =>
          (await page.$$eval(".s-msg", (m) => m.length)) === before + 1,
        { what: "보낸 글" },
      )
      assert.equal(
        await page.$eval(
          ".a-reply textarea",
          (t) => /** @type {HTMLTextAreaElement} */ (t).value,
        ),
        "",
      )
      const server = await page.evaluate(
        async (id) => (await fetch(`/api/inbox/conversations/${id}`)).json(),
        first,
      )
      assert.equal(server.messages.at(-1).body, reply)
      assert.equal(server.status, "in_progress")
      assert.ok(
        (await page.$eval(".a-head", (h) => h.textContent ?? "")).includes(
          T.status.in_progress,
        ),
      )

      // 상태 — 앞 단추 「완료」 → 알림 · 목록 줄 알약 · 서버
      await page.click(".a-head .a-anchor .s-btn:nth-child(1)")
      await until(
        async () => (await text(page)).includes(T.statusChanged(T.status.done)),
        { what: "바꿈 알림" },
      )
      const done = await page.evaluate(
        async (id) => (await fetch(`/api/inbox/conversations/${id}`)).json(),
        first,
      )
      assert.equal(done.status, "done")
      assert.ok(
        (
          await page.$eval(
            `a.s-item[data-id="${first}"]`,
            (a) => a.textContent ?? "",
          )
        ).includes(T.status.done),
      )

      // 다시 열기(완료 → 대기) · 같은 상태는 메뉴에서 비활성
      await page.click(".a-head .a-anchor .s-btn:nth-child(1)")
      await until(
        async () =>
          (await text(page)).includes(T.statusChanged(T.status.waiting)),
        { what: "다시 열기" },
      )
      await page.click(".a-head .a-anchor .s-btn:nth-child(2)")
      await shown(page, ".a-head .w-win [role='menuitem']")
      assert.deepEqual(
        await page.$$eval(".a-head .w-win [role='menuitem']", (li) =>
          li.map((x) => x.getAttribute("aria-disabled") === "true"),
        ),
        [true, false, false],
      )
      await page.keyboard.press("Escape")

      // 거르기는 주소 쿼리에 남음(SC-2 · README N37) — 탭 · 채널 → 주소 · 새로고침 · 대화 열고 닫기 · 모르는 값은 기본
      const search = () => new URL(page.url()).search
      await visit(page, `${s.url}/inbox`)
      await shown(page, "a.s-item")
      const historyLength = () => page.evaluate(() => history.length)
      const h0 = await historyLength()
      await page.click("#a-tab-done")
      await until(async () => search() === "?status=done", {
        what: "완료 탭이 주소에",
      })
      await page.click(".w-col[data-key='list'] .a-anchor .s-ibtn")
      await shown(page, ".w-col[data-key='list'] .w-win [role='menuitemradio']")
      await page.click(
        ".w-col[data-key='list'] .w-win [role='menuitemradio']:nth-child(2)",
      )
      await until(async () => search() === "?status=done&channel=web", {
        what: "채널이 주소에",
      })
      assert.equal(await historyLength(), h0, "거르기는 방문 기록을 쌓지 않음")
      await page.reload()
      await shown(page, "a.s-item")
      assert.equal(
        await page.$eval(
          "[role='tab'][aria-selected='true']",
          (e) => e.textContent,
        ),
        T.status.done,
      )
      /** @type {{ items: { id: string }[] }} */
      const listed = await page.evaluate(async () =>
        (
          await fetch("/api/inbox/conversations?status=done&channel=web")
        ).json(),
      )
      const rowIdsNow = () =>
        page.$$eval("a.s-item", (a) =>
          a.map((x) => /** @type {HTMLElement} */ (x).dataset.id),
        )
      assert.ok(listed.items.length > 0, "시드에 완료 · 웹 채팅 문의가 있음")
      assert.deepEqual(
        await rowIdsNow(),
        listed.items.map((c) => c.id).slice(0, 50),
        "새로고침 뒤 같은 거르기",
      )
      const pick = listed.items[0].id
      await page.click(`a.s-item[data-id="${pick}"]`)
      await until(
        async () =>
          new URL(page.url()).pathname === `/inbox/c/${pick}` &&
          search() === "?status=done&channel=web",
        { what: "대화 주소에도 거르기" },
      )
      await page.goBack()
      await until(
        async () =>
          new URL(page.url()).pathname === "/inbox" &&
          search() === "?status=done&channel=web",
        { what: "뒤로 가도 거르기" },
      )
      assert.deepEqual(
        await rowIdsNow(),
        listed.items.map((c) => c.id).slice(0, 50),
      )
      // 대화를 연 채 거르기를 바꾼 뒤 뒤로 — 앞 쪽 주소의 거르기를 따름(popstate)
      await page.click(`a.s-item[data-id="${pick}"]`)
      await until(
        async () => new URL(page.url()).pathname === `/inbox/c/${pick}`,
        { what: "다시 대화" },
      )
      await page.click("#a-tab-all")
      await until(async () => search() === "?status=all&channel=web", {
        what: "대화 주소의 거르기가 바뀜",
      })
      await page.goBack()
      await until(
        async () =>
          search() === "?status=done&channel=web" &&
          (await page.$eval(
            "[role='tab'][aria-selected='true']",
            (e) => e.textContent,
          )) === T.status.done,
        { what: "뒤로 가면 앞 쪽의 거르기" },
      )
      assert.deepEqual(
        await rowIdsNow(),
        listed.items.map((c) => c.id).slice(0, 50),
      )
      await visit(page, `${s.url}/inbox?status=bogus&channel=fax`)
      await shown(page, "a.s-item")
      assert.equal(
        new URL(page.url()).search,
        "",
        "모르는 값은 기본 · 주소 고침",
      )
      assert.equal(
        await page.$eval(
          "[role='tab'][aria-selected='true']",
          (e) => e.textContent,
        ),
        T.status.waiting,
      )

      // 로그아웃 → 로그인 화면 · 세션 끝(끝난 세션의 401은 브라우저가 콘솔에 찍으므로 오류 단언은 그 앞)
      assert.deepEqual(errors, [])
      await page.click(".w-rail .s-btn[data-v='ghost']")
      await until(() => new URL(page.url()).pathname === "/login", {
        what: "로그인으로",
      })
      assert.equal(
        await page.evaluate(async () => (await fetch("/api/session")).status),
        401,
      )
    } finally {
      await page.close()
    }
  })

  for (const width of [360, 1280])
    it(`T-142 키보드만으로 로그인 → 대화 → 답장 → 상태 · 초점 표시 · 말풍선은 연 단추로 초점 복귀(${width})`, async () => {
      const { page, errors } = await newPage({ width })
      /** 초점 칸 · 초점 표시가 보이는지 — 입력 칸은 고리를 감싼 칸(.s-control)이 그림 */
      const focus = () =>
        page.evaluate(() => {
          const e = /** @type {HTMLElement | null} */ (document.activeElement)
          const ringed = e?.closest(".s-control") ?? e
          const st = ringed ? getComputedStyle(ringed) : null
          return {
            tag: e?.tagName ?? "",
            cls: e?.className ?? "",
            account: e?.dataset.account ?? "",
            label: e?.getAttribute("aria-label") ?? "",
            ring:
              !!st &&
              st.outlineStyle !== "none" &&
              parseFloat(st.outlineWidth) > 0,
          }
        })
      /** Tab을 눌러 조건에 맞는 칸까지(최대 40번) @param {(f: Awaited<ReturnType<typeof focus>>) => boolean} want */
      const tabTo = async (want) => {
        for (let i = 0; i < 40; i++) {
          await page.keyboard.press("Tab")
          const f = await focus()
          if (want(f)) return f
        }
        throw new Error("Tab으로 닿지 못함")
      }
      // 답장 요청을 붙잡아 둠 — 응답이 늦게 오는 동안 사용자가 초점을 옮긴 꼴(CI에서 난 순서)을 늘 만듦
      /** @type {{ req: import("puppeteer").HTTPRequest | null }} */
      const held = { req: null }
      let holdReply = true
      await page.setRequestInterception(true)
      page.on("request", (r) => {
        if (
          holdReply &&
          r.method() === "POST" &&
          new URL(r.url()).pathname.endsWith("/messages")
        ) {
          holdReply = false
          held.req = r
          return
        }
        void r.continue()
      })
      try {
        await visit(page, `${s.url}/login`)
        await shown(page, 'button[data-account="agent-a"]')
        const b = await tabTo((f) => f.account === "agent-a")
        assert.ok(b.ring, "로그인 단추 초점 표시")
        await page.keyboard.press("Enter")
        await shown(page, "a.s-item")

        const row = await tabTo(
          (f) => f.tag === "A" && f.cls.includes("s-item"),
        )
        assert.ok(row.ring, "줄 초점 표시")
        await page.keyboard.press("Enter")
        await shown(page, ".a-msgs .s-msgs")
        // 대화를 열면 초점은 대화 머리(제목)
        assert.equal((await focus()).tag, "H2")

        const ta = await tabTo((f) => f.tag === "TEXTAREA")
        assert.ok(ta.ring, "답장 칸 초점 표시")
        const before = await page.$$eval(".s-msg", (m) => m.length)
        await page.keyboard.type("키보드로 보냅니다.")
        await page.keyboard.down("Control")
        await page.keyboard.press("Enter")
        await page.keyboard.up("Control")
        await until(() => held.req !== null, { what: "답장 요청을 붙잡음" })

        // 응답을 기다리는 동안 ▾ 상태 단추로 옮김 → 응답이 와도 초점을 빼앗지 않음(focusIfStill — D-046)
        await page.keyboard.down("Shift")
        const caret = await tabTo((f) => f.label === T.changeStatus)
        await page.keyboard.up("Shift")
        assert.ok(caret.ring, "상태 단추 초점 표시")
        void held.req?.continue()
        await until(
          async () =>
            (await page.$$eval(".s-msg", (m) => m.length)) === before + 1 &&
            !(await page.$(".a-reply [aria-busy='true']")),
          { what: "보낸 글 · 보내는 중 끝" },
        )
        assert.equal(
          (await focus()).label,
          T.changeStatus,
          "늦게 온 답장 응답이 초점을 답장 칸으로 빼앗지 않음",
        )

        // ▾ 상태 단추 → 말풍선 안 첫 항목으로 초점 · 아래 화살표 · Enter → 바뀜 · 초점은 ▾로
        await page.keyboard.press("Enter")
        await shown(page, ".a-head .w-win [role='menuitem']")
        assert.equal((await focus()).cls, "s-mi")
        // 열린 동안 상태 이벤트가 옴(보낸 뒤 상태 바뀜이 늦게 온 꼴 — CI) → 메뉴 · 초점 그대로 · 닫은 뒤 새 상태로 다시 그림
        const id = new URL(page.url()).pathname.split("/").pop() ?? ""
        const to = await page.evaluate(async (i) => {
          const now = (
            await (await fetch(`/api/inbox/conversations/${i}`)).json()
          ).status
          const next = now === "waiting" ? "in_progress" : "waiting"
          await fetch(`/api/inbox/conversations/${i}/status`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ status: next }),
          })
          return next
        }, id)
        await until(
          async () =>
            (
              await page.$eval(
                `a.s-item[data-id="${id}"]`,
                (a) => a.textContent,
              )
            )?.includes(
              T.status[/** @type {"waiting" | "in_progress"} */ (to)],
            ),
          { what: "상태 이벤트가 옴" },
        )
        assert.ok(await page.$(".a-head .w-win"), "이벤트가 와도 메뉴 그대로")
        assert.equal((await focus()).cls, "s-mi", "이벤트가 와도 초점 그대로")
        await page.keyboard.press("Escape")
        assert.equal((await focus()).label, T.changeStatus, "Esc 뒤 연 단추로")
        await until(
          async () =>
            (await page.$eval(".a-head", (h) => h.textContent))?.includes(
              T.status[/** @type {"waiting" | "in_progress"} */ (to)],
            ),
          { what: "닫은 뒤 머리가 새 상태" },
        )
        assert.equal(
          (await focus()).label,
          T.changeStatus,
          "다시 그린 뒤에도 연 단추로",
        )

        await page.keyboard.press("Enter")
        await shown(page, ".a-head .w-win [role='menuitem']")
        await page.keyboard.press("ArrowDown")
        await page.keyboard.press("Enter")
        await until(
          async () =>
            (await text(page)).includes(T.statusChanged(T.status.done)),
          { what: "바꿈 알림" },
        )
        assert.equal((await focus()).label, T.changeStatus, "바꾼 뒤 연 단추로")
        assert.deepEqual(errors, [])
      } finally {
        await page.close()
      }
    })

  it("T-141 상태 명세 — 로딩 · 빈 · 오류 · 거절 · 권한 없음 · 데모 상태(준비 중) · 다시 보내기는 같은 clientId", async () => {
    const { page, errors } = await newPage()
    /** @type {((r: import("puppeteer").HTTPRequest) => boolean) | null} */
    let hook = null
    await page.setRequestInterception(true)
    page.on("request", (r) => {
      if (hook?.(r)) return
      r.continue()
    })
    const is = requestIs
    const json = (
      /** @type {import("puppeteer").HTTPRequest} */ r,
      /** @type {number} */ status,
      /** @type {unknown} */ body,
    ) =>
      r.respond({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      })
    try {
      // 로그인 — 준비 중(503) → 단추 끔 · 안내 · 빈도 한도 · 오류
      await visit(page, `${s.url}/login`)
      await shown(page, 'button[data-account="agent-a"]')
      for (const [status, want] of /** @type {[number, string][]} */ ([
        [429, T.loginLimited],
        [500, T.loginFailed],
      ])) {
        hook = (r) =>
          is(r, "/api/session", "POST") ? (json(r, status, {}), true) : false
        await page.click('button[data-account="agent-a"]')
        await until(async () => (await text(page)).includes(want), {
          what: want,
        })
        await fontsReady(page)
      }
      let healthy = false
      hook = (r) => {
        if (is(r, "/api/session", "POST")) return (json(r, 503, {}), true)
        if (is(r, "/healthz") && !healthy) return (json(r, 503, {}), true)
        return false
      }
      await page.click('button[data-account="agent-a"]')
      await until(
        async () => (await text(page)).includes(COPY.server.notReady),
        { what: "준비 중" },
      )
      assert.equal(
        await page.$eval(
          'button[data-account="agent-b"]',
          (b) => /** @type {HTMLButtonElement} */ (b).disabled,
        ),
        true,
      )
      healthy = true
      await until(
        () =>
          page.$eval(
            'button[data-account="agent-b"]',
            (b) => !(/** @type {HTMLButtonElement} */ (b).disabled),
          ),
        { what: "다시 켜짐" },
      )
      hook = null

      // 권한 없음 — 로그인 없이 대화 주소 → 로그인으로(돌아올 주소) → 들어가면 그 대화
      await login(page)
      const c = await findConversation(page, (x) => x.status === "waiting")
      await page.deleteCookie(...(await page.cookies()))
      await visit(page, `${s.url}/inbox/c/${c.id}`)
      await until(() => new URL(page.url()).pathname === "/login", {
        what: "로그인으로",
      })
      await fontsReady(page)
      assert.equal(
        new URL(page.url()).searchParams.get("next"),
        `/inbox/c/${c.id}`,
      )
      await shown(page, 'button[data-account="agent-a"]')
      // 처음 온 때(쿠키 없음)는 「세션이 끝났습니다」 띠 없음
      assert.equal(new URL(page.url()).searchParams.get("ended"), null)
      assert.equal(await page.$(".a-slot .s-banner"), null, "처음 온 때 띠")
      await page.click('button[data-account="agent-a"]')
      await until(() => new URL(page.url()).pathname === `/inbox/c/${c.id}`, {
        what: "돌아옴",
      })
      await fontsReady(page)
      await shown(page, ".a-msgs .s-msgs")

      // 세션이 쪽을 연 뒤 끝남 → 다음 API 401 → 로그인으로 · 돌아올 주소에 거르기 쿼리도(README N37)
      await page.click("#a-tab-all")
      await until(async () => new URL(page.url()).search === "?status=all", {
        what: "거르기가 주소에",
      })
      const back = new URL(page.url())
      await page.deleteCookie(...(await page.cookies()))
      await page.click(".a-head .a-anchor .s-btn:nth-child(1)")
      await until(() => new URL(page.url()).pathname === "/login", {
        what: "만료 뒤 로그인으로",
      })
      assert.equal(
        new URL(page.url()).searchParams.get("next"),
        back.pathname + back.search,
        "돌아올 주소 = 보던 대화 + 거르기",
      )
      // 쓰는 도중 끝남 → 경고 띠(시안 C 권한 없음)
      await shown(page, ".a-slot .s-banner")
      assert.equal(
        await page.$eval(".a-slot .s-banner", (e) => e.textContent),
        T.loginEnded,
      )
      await login(page)

      // 목록 — 목록은 스트림 스냅샷 상태에서 그림(README N32 · 순서 B5): 로딩(스냅샷 전 자리 표시 · 연결하는 중) · 오류(스트림 거듭 실패 + 다시 시도) · 빈(거른 결과 · 전체)
      /** 붙잡은 스트림 요청 — 풀면 서버로 */
      /** @type {import("puppeteer").HTTPRequest[]} */
      const held = []
      hook = (r) => (is(r, "/api/inbox/stream") ? (held.push(r), true) : false)
      await visit(page, `${s.url}/inbox`)
      await shown(page, "#a-list .s-skel")
      assert.equal(
        await page.$eval("#a-list", (e) => e.getAttribute("aria-busy")),
        "true",
      )
      await shown(page, ".w-top .s-banner[data-phase='connecting']")
      hook = null
      for (const r of held) await r.continue()
      await shown(page, "a.s-item")
      assert.equal(await page.$(".w-top .s-banner"), null, "연결되면 띠 없음")

      hook = (r) =>
        is(r, "/api/inbox/stream")
          ? (r.respond({ status: 500, body: "" }), true)
          : false
      await visit(page, `${s.url}/inbox`)
      await until(async () => (await text(page)).includes(T.listFailed), {
        what: "목록 오류(스트림 거듭 실패)",
      })
      await shown(page, ".w-top .s-banner[data-phase='failing'] .s-btn")
      // 고장을 거두지 않고 붙잡기로 — 거두면 앱이 스스로 다시 붙어 누를 단추가 바뀜(위생 ⑫) · 누른 뒤 풂
      /** @type {import("puppeteer").HTTPRequest[]} */
      const streamHeld = []
      hook = (r) =>
        is(r, "/api/inbox/stream") ? (streamHeld.push(r), true) : false
      await page.click(".w-top .s-banner[data-phase='failing'] .s-btn")
      hook = null
      for (const r of streamHeld.splice(0)) await r.continue().catch(() => {})
      await shown(page, "a.s-item")

      // 빈 — 꾸민 스냅샷(대화 0) · 다른 세대 ID라 다시 붙으면 서버가 진짜 스냅샷으로 바꿈
      const fake = "fakegen00001"
      hook = (r) =>
        is(r, "/api/inbox/stream")
          ? (r.respond({
              status: 200,
              contentType: "text/event-stream",
              body: `retry: 60000\n\nid: ${fake}-1\nevent: snapshot\ndata: ${JSON.stringify({ generation: fake, conversations: [] })}\n\n`,
            }),
            true)
          : false
      await visit(page, `${s.url}/inbox`)
      await until(async () => (await text(page)).includes(T.emptyFiltered), {
        what: "거른 결과 0",
      })
      await page.click("#a-list .s-empty .s-btn")
      await until(async () => (await text(page)).includes(T.emptyAll), {
        what: "전체 0",
      })
      assert.equal(
        await page.$eval("#a-tab-all", (b) => b.getAttribute("aria-selected")),
        "true",
      )
      hook = null

      // 답장 — 실패하면 글은 칸에 · 「다시 보내기」는 같은 clientId · 빈도 한도 글 · 길이 상한
      await openById(page, c.id)
      assert.equal(
        await page.$eval(
          ".a-reply textarea",
          (t) => /** @type {HTMLTextAreaElement} */ (t).maxLength,
        ),
        2000,
      )
      /** @type {string[]} */
      const ids = []
      let fails = 2
      hook = (r) => {
        if (!is(r, `/api/inbox/conversations/${c.id}/messages`, "POST"))
          return false
        ids.push(JSON.parse(r.postData() ?? "{}").clientId)
        if (fails-- === 2)
          return (
            json(r, 500, { error: "internal", message: COPY.errors.internal }),
            true
          )
        if (fails === 0) return (json(r, 429, { error: "rate_limited" }), true)
        return false
      }
      const body = "다시 보내기 시험 글입니다."
      await page.type(".a-reply textarea", body)
      await page.click(".a-reply .s-btn[data-v='primary']")
      await until(
        async () => (await text(page)).includes(COPY.errors.internal),
        { what: "보내기 실패" },
      )
      assert.equal(
        await page.$eval(
          ".a-reply textarea",
          (t) => /** @type {HTMLTextAreaElement} */ (t).value,
        ),
        body,
      )
      await page.click(".a-reply .s-banner .s-btn")
      await until(
        async () => (await text(page)).includes(COPY.errors.rate_limited),
        { what: "빈도 한도" },
      )
      const n = await page.$$eval(".s-msg", (m) => m.length)
      await page.click(".a-reply .s-banner .s-btn")
      await until(
        async () => (await page.$$eval(".s-msg", (m) => m.length)) === n + 1,
        { what: "다시 보냄" },
      )
      assert.equal(ids.length, 3)
      assert.equal(new Set(ids).size, 1, "다시 보내기는 같은 clientId")
      hook = null

      // 상태 — 실패 글(말풍선 안) · 누른 항목만 「바꾸는 중」
      hook = (r) =>
        is(r, `/api/inbox/conversations/${c.id}/status`, "POST")
          ? (json(r, 500, {}), true)
          : false
      await page.click(".a-head .a-anchor .s-btn:nth-child(2)")
      await shown(page, ".a-head .w-win [role='menuitem']")
      await page.click(
        ".a-head .w-win [role='menuitem']:not([aria-disabled='true'])",
      )
      await until(
        async () =>
          (
            await page.$eval(".a-head .w-win", (w) => w.textContent ?? "")
          ).includes(T.statusFailed),
        { what: "상태 실패" },
      )
      hook = null
      assert.deepEqual(errors, [], "상태마다 콘솔 오류 · 빠진 아이콘 0")
    } finally {
      await page.close()
    }
  })

  it("T-89 답장을 보내는 동안(붙잡아 둠) 이어 씀 → 보낸 글만 떼고 이어 쓴 글은 남음 · 다른 대화에 갔다 오면 「보내는 중」을 이어 받고 같은 글을 두 번 보내지 않음", async () => {
    const { page, errors } = await newPage()
    /** @type {import("puppeteer").HTTPRequest[]} */
    const held = []
    /** @type {string[]} */
    const posts = []
    let target = ""
    await page.setRequestInterception(true)
    page.on("request", (r) => {
      if (r.isInterceptResolutionHandled()) return
      if (
        target &&
        r.method() === "POST" &&
        new URL(r.url()).pathname ===
          `/api/inbox/conversations/${target}/messages`
      ) {
        posts.push(JSON.parse(r.postData() ?? "{}").body)
        held.push(r)
        return
      }
      void r.continue()
    })
    const release = () => {
      for (const r of held.splice(0)) void r.continue()
    }
    const SEND = ".a-reply .s-btn[data-v='primary']"
    const value = () =>
      page.$eval(
        ".a-reply textarea",
        (t) => /** @type {HTMLTextAreaElement} */ (t).value,
      )
    /** 보내기가 끝남(보내는 중이 풀림) · 그 글이 메시지 줄에 @param {string} body */
    const sentAs = (body) =>
      until(
        async () =>
          (await page.$(`${SEND}[aria-busy]`)) === null &&
          (
            await page.$$eval(".s-msg .s-bub", (b) =>
              b.map((x) => x.textContent ?? ""),
            )
          ).includes(body),
        { what: `보낸 글 「${body}」` },
      )
    try {
      await login(page)
      // 제 대화 둘(대기 · 목록 맨 위) — 시드 대화는 앞 시험이 바꿔 둠
      const a = (await visitorNew(s.url, "T89 손님 A")).conversationId
      const b = (await visitorNew(s.url, "T89 손님 B")).conversationId
      await shown(page, `a.s-item[data-id="${a}"]`)
      await shown(page, `a.s-item[data-id="${b}"]`)
      target = a
      await page.click(`a.s-item[data-id="${a}"]`)
      await shown(page, ".a-reply textarea")

      // ① 보내는 동안 이어 씀 → 성공 뒤 보낸 글만 떼고 이어 쓴 글은 남음
      await page.type(".a-reply textarea", "T89 첫 답")
      await page.click(SEND)
      await until(async () => held.length === 1, { what: "첫 답(붙잡음)" })
      await page.type(".a-reply textarea", " 이어 씀")
      release()
      await sentAs("T89 첫 답")
      assert.equal(await value(), "이어 씀")

      // ② 보내는 동안 다른 대화로 갔다 돌아옴 → 새 답장 칸이 「보내는 중」을 이어 받음 · 다시 보내지 못함
      await page.focus(".a-reply textarea")
      await page.keyboard.down("Control")
      await page.keyboard.press("KeyA")
      await page.keyboard.up("Control")
      await page.keyboard.press("Backspace")
      await page.type(".a-reply textarea", "T89 둘째 답")
      await page.click(SEND)
      await until(async () => held.length === 1, { what: "둘째 답(붙잡음)" })
      await page.click(`a.s-item[data-id="${b}"]`)
      await until(
        async () =>
          new URL(page.url()).pathname === `/inbox/c/${b}` &&
          (await value()) === "",
        { what: "다른 대화의 답장 칸" },
      )
      await page.goBack()
      await until(
        async () =>
          new URL(page.url()).pathname === `/inbox/c/${a}` &&
          (await page.$(`${SEND}[aria-busy='true']:disabled`)) !== null,
        { what: "돌아온 답장 칸이 보내는 중" },
      )
      assert.equal(await value(), "T89 둘째 답")
      await page.focus(".a-reply textarea")
      await page.keyboard.down("Control")
      await page.keyboard.press("Enter")
      await page.keyboard.up("Control")
      release()
      await sentAs("T89 둘째 답")
      assert.equal(await value(), "")
      // 보낸 요청은 하나씩 — 돌아온 칸에서 같은 글을 다시 보내지 않음
      assert.deepEqual(posts, ["T89 첫 답", "T89 둘째 답"])
      const server = await page.evaluate(
        async (id) => (await fetch(`/api/inbox/conversations/${id}`)).json(),
        a,
      )
      assert.equal(
        server.messages.filter(
          (/** @type {{ body: string }} */ m) => m.body === "T89 둘째 답",
        ).length,
        1,
      )
      assert.deepEqual(errors, [])
    } finally {
      release()
      await page.close()
    }
  })
})

// ───── SC-3.3 주문 정보 패널(순서 B11 · 결정 D-048) ─────

const O = COPY.orders
const SIDE = ".w-col[data-key='side']"
const CARD = `${SIDE} .s-kv[data-order]`
const FORM = `${SIDE} form.a-order-link`
const INPUT = `${FORM} input[name='orderNo']`
const LINK_BTN = `${FORM} button[type='submit']`
const OPEN_SIDE = ".a-head button[data-side-open]"
const CLOSE_SIDE = `${SIDE} button[data-side-close]`

/** 옆 칸 글 @param {import("puppeteer").Page} page */
const sideText = (page) =>
  page.$eval(SIDE, (e) => /** @type {HTMLElement} */ (e).innerText)

/** 번호 칸을 비우고 넣은 뒤 「연결」 @param {import("puppeteer").Page} page @param {string} no */
async function linkNo(page, no) {
  await page.$eval(INPUT, (i) => {
    /** @type {HTMLInputElement} */ i.value = ""
  })
  await page.type(INPUT, no)
  await page.click(LINK_BTN)
}

/** 주문 번호가 맞지 않는 고객사 B 스토어 새 문의(서명한 웹훅 — 연결 없이 들어옴) @returns {Promise<string>} 손님 이름 */
async function unlinkedStoreB() {
  const customer = `주문 없는 손님 ${newId("t").slice(2, 6)}`
  const raw = JSON.stringify({
    eventId: newId("e"),
    inquiryId: newId("q"),
    version: 1,
    status: "waiting",
    sentAt: new Date().toISOString(),
    customer: { name: customer },
    subject: "주문 번호를 잘못 적은 문의",
    body: "주문 번호를 잘못 적은 것 같습니다.",
    orderNo: "OD-20990101-0000",
  })
  const r = await fetch(`${s.url}/hooks/store/${SEED.hooks.b}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-signature": signatureHeader(
        Buffer.from(STORE_SECRET_B, "utf8"),
        Math.floor(Date.now() / 1000),
        raw,
      ),
    },
    body: raw,
  })
  assert.equal(r.status, 200)
  return customer
}

/** 1280은 셋째 열이 늘 보임 · 768 · 360은 머리 단추로 엶 @param {import("puppeteer").Page} page @param {number} width */
async function showSide(page, width) {
  if (width !== 1280) {
    await page.click(OPEN_SIDE)
    await until(
      () =>
        page.$eval(
          ".w-frame",
          (f) => /** @type {HTMLElement} */ (f).dataset.focus === "side",
        ),
      { what: "옆 칸 열림" },
    )
  }
  await shown(page, `${SIDE} .s-kv, ${SIDE} .s-empty, ${SIDE} .s-skel`)
}

describe("Chrome — 주문 정보 패널(SC-3.3)", () => {
  it("T-131 웹 채팅에 주문 번호로 연결 — 꼴이 틀리면 보내지 않음 · 다른 고객사 번호는 「찾을 수 없습니다」 · 연결되면 카드 · 다른 탭에 실시간 · 다른 주문으로 다시 이음", async () => {
    const { page, errors } = await newPage()
    /** @type {import("puppeteer").Page | null} */
    let other = null
    try {
      await login(page)
      // 다른 탭은 로그인 뒤에 엶(같은 맥락 쿠키) — 먼저 열면 page가 뒤 탭이라 로그인 누르기가 멈춤(시험 위생 ⑪)
      other = await openPage(browser)
      const conv = await findConversation(
        page,
        (c) => c.customer === "방문자 #4755",
      )
      const path = `/api/inbox/conversations/${conv.id}/order`
      let posts = 0
      page.on("request", (r) => {
        if (requestIs(r, path, "POST")) posts++
      })
      await openById(other, conv.id)
      await shown(other, `${SIDE} .s-empty`)
      await page.bringToFront()
      await openById(page, conv.id)
      await shown(page, FORM)
      assert.ok((await sideText(page)).includes(O.empty))
      assert.equal(
        await page.$eval(`${FORM} .s-label`, (e) => e.textContent),
        O.link,
      )
      // 꼴이 틀림 — 보내지 않고 칸 오류
      await linkNo(page, "OD 1")
      await until(async () => (await sideText(page)).includes(O.badNo), {
        what: "꼴 오류",
      })
      assert.equal(posts, 0)
      // 다른 고객사(B)에만 있는 번호 — 404 · 칸 오류 · aria-invalid
      const onlyB = SEED.orders.b.find(
        (o) => !SEED.orders.a.some((x) => x.no === o.no),
      )
      assert.ok(onlyB)
      await linkNo(page, onlyB.no)
      await until(async () => (await sideText(page)).includes(O.notFound), {
        what: "찾을 수 없음",
      })
      assert.equal(posts, 1)
      assert.equal(
        await page.$eval(INPUT, (i) => i.getAttribute("aria-invalid")),
        "true",
      )
      // 연결 — 카드 · 칸 이름 「다른 주문 연결」 · 서버도 같음 · 다른 탭에 실시간
      const first = SEED.orders.a.find((o) => o.no === "OD-20261221-0417")
      assert.ok(first)
      await linkNo(page, first.no)
      await shown(page, `${CARD}[data-order="${first.no}"]`)
      const card = await page.$eval(
        CARD,
        (e) => /** @type {HTMLElement} */ (e).innerText,
      )
      for (const want of [
        first.no,
        O.won(first.amount),
        O.paymentStatus.paid,
        O.shippingStatus.shipping,
        O.mock,
        O.item(first.items[0].name, first.items[0].qty),
      ])
        assert.ok(card.includes(want), want)
      assert.equal(
        await page.$eval(`${FORM} .s-label`, (e) => e.textContent),
        O.relink,
      )
      assert.equal(await page.$eval(INPUT, (i) => i.value), "")
      await shown(other, `${CARD}[data-order="${first.no}"]`)
      // 다른 주문으로 다시 이음 — 두 탭 모두 바뀜
      const second = SEED.orders.a.find((o) => o.no === "OD-20261223-1408")
      assert.ok(second)
      await linkNo(page, second.no)
      await shown(page, `${CARD}[data-order="${second.no}"]`)
      await shown(other, `${CARD}[data-order="${second.no}"]`)
      // 배송 정보가 아직 없는 주문 — 경고 글
      assert.ok((await sideText(page)).includes(O.noShipping))
      const served = await page.evaluate(
        async (u) => (await (await fetch(u)).json()).order?.orderNo,
        `/api/inbox/conversations/${conv.id}`,
      )
      assert.equal(served, second.no)
      assert.deepEqual(errors, [])
    } finally {
      await other?.close()
      await page.close()
    }
  })

  it(
    "T-131 768 · 360 — 머리 「옆 패널 열기」로 엶 · 닫기 · Esc 뒤 초점은 연 단추 · 다른 대화를 열면 닫힘 · 스토어 대화는 연결 칸 없음",
    caseBudget(2),
    async () => {
      const { page, errors } = await newPage({ width: 768 })
      try {
        await login(page)
        const store = await findConversation(page, (c) => c.channel === "store")
        const web = await findConversation(page, (c) => c.channel === "web")
        for (const width of [768, 360]) {
          await page.setViewport({ width, height: 800 })
          await openById(page, store.id)
          assert.equal(
            await page.$eval(SIDE, (e) => getComputedStyle(e).display),
            "none",
            `${width} 처음은 닫힘`,
          )
          await showSide(page, width)
          assert.equal(await page.$(FORM), null, "스토어는 연결 칸 없음")
          await shown(page, CARD)
          // 닫기 단추로 초점이 갔다가 · 닫으면 연 단추로
          assert.equal(
            await page.evaluate(
              () =>
                document.activeElement?.hasAttribute("data-side-close") ??
                false,
            ),
            true,
          )
          await page.click(CLOSE_SIDE)
          await until(
            () =>
              page.evaluate(
                () =>
                  document.activeElement?.hasAttribute("data-side-open") ??
                  false,
              ),
            { what: `${width} 닫은 뒤 연 단추로 초점` },
          )
          await showSide(page, width)
          await page.keyboard.press("Escape")
          await until(
            () =>
              page.evaluate(
                () =>
                  document.activeElement?.hasAttribute("data-side-open") ??
                  false,
              ),
            { what: `${width} Esc 뒤 연 단추로 초점` },
          )
          assert.equal(
            await page.$eval(SIDE, (e) => getComputedStyle(e).display),
            "none",
          )
          // 열어 둔 채 다른 대화로 — 닫힘(주소에 남기지 않음 · O6)
          await showSide(page, width)
          await openById(page, web.id)
          assert.equal(
            await page.$eval(
              ".w-frame",
              (f) => /** @type {HTMLElement} */ (f).dataset.focus,
            ),
            "main",
          )
        }
        assert.deepEqual(errors, [])
      } finally {
        await page.close()
      }
    },
  )

  for (const theme of /** @type {const} */ (["light", "dark"]))
    it(
      `T-140 T-141 T-145 SC-3.3 상태 × 360 · 768 · 1280 · ${theme === "light" ? "밝음" : "어두움"} — 로딩 · 연결됨(큰 금액 · 긴 상품 이름) · 배송 정보 없음 · 접음 · 웹 채팅 빈 + 연결 칸 · 스토어 빈 · 거절 · 오류 + 다시 시도`,
      caseBudget(WIDTHS.length * 2),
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
          const storeless = await unlinkedStoreB()
          await login(page, "agent-b")
          const big = await findConversation(
            page,
            (c) => c.customer === "홍지안",
          )
          const noShip = await findConversation(
            page,
            (c) => c.customer === "선우민재",
          )
          const bare = await findConversation(
            page,
            (c) => c.customer === storeless,
          )
          for (const width of WIDTHS) {
            await page.setViewport({ width, height: 800 })
            const at = `${width}`
            // 로딩 — 스트림을 붙잡아 스냅샷 전(자리 표시)
            /** @type {import("puppeteer").HTTPRequest[]} */
            const held = []
            hook = (r) =>
              requestIs(r, "/api/inbox/stream") ? (held.push(r), true) : false
            // 스냅샷 전이라 메시지 줄이 없음 — openById(메시지 줄을 기다림) 대신 주소로만 감
            await visit(page, `${s.url}/inbox/c/${big.id}`)
            await showSide(page, width)
            await shown(page, `${SIDE} .s-skel`)
            await clean(`로딩 ${at}`)
            hook = null
            for (const r of held) await r.abort().catch(() => {})

            // 연결됨 — 큰 금액 · 긴 상품 이름
            await openById(page, big.id)
            await showSide(page, width)
            await shown(page, CARD)
            assert.ok((await sideText(page)).includes(O.won(9_999_999)))
            await clean(`연결됨 큰 금액 · 긴 이름 ${at}`)
            // 접음 — 키-값 목록이 감춰지고 단추 이름이 「펼치기」
            await page.click(`${CARD} .s-tools button[aria-expanded]`)
            await until(
              () =>
                page.$eval(
                  `${CARD} dl`,
                  (d) => /** @type {HTMLElement} */ (d).hidden,
                ),
              { what: "접음" },
            )
            assert.equal(
              await page.$eval(
                `${CARD} dl`,
                (d) => getComputedStyle(d).display,
              ),
              "none",
            )
            await clean(`접음 ${at}`)

            // 배송 정보 없음(성공 + 경고)
            await openById(page, noShip.id)
            await showSide(page, width)
            await shown(page, CARD)
            assert.ok((await sideText(page)).includes(O.noShipping))
            await clean(`배송 정보 없음 ${at}`)

            // 스토어 빈 — 연결 칸 없음 · 설명
            await openById(page, bare.id)
            await showSide(page, width)
            await shown(page, `${SIDE} .s-empty`)
            assert.ok((await sideText(page)).includes(O.storeHint))
            assert.equal(await page.$(FORM), null)
            await clean(`스토어 빈 ${at}`)

            // 웹 채팅 빈 + 연결 칸 → 거절(찾을 수 없음) → 오류(500) + 다시 시도 — 폭마다 새 방문자 대화(끊기가 없어 연결되면 빈 상태로 돌릴 수 없음 · O4)
            const web = {
              id: (
                await visitorNew(
                  s.url,
                  `주문 패널 ${at} ${theme}`,
                  SEED.widgets.b,
                )
              ).conversationId,
            }
            await openById(page, web.id)
            await showSide(page, width)
            await shown(page, FORM)
            await clean(`웹 채팅 빈 ${at}`)
            await linkNo(page, "OD-20990101-0000")
            await until(
              async () => (await sideText(page)).includes(O.notFound),
              {
                what: "찾을 수 없음",
              },
            )
            await clean(`거절 ${at}`)
            hook = (r) =>
              requestIs(r, `/api/inbox/conversations/${web.id}/order`, "POST")
                ? (void r.respond({
                    status: 500,
                    contentType: "application/json",
                    body: JSON.stringify({ error: "internal" }),
                  }),
                  true)
                : false
            await linkNo(page, SEED.orders.b[2].no)
            await shown(page, `${FORM} .s-banner[data-tone='danger']`)
            await clean(`오류 ${at}`)
            // 다시 시도 → 연결됨 — 고장을 거두지 않고 붙잡기로 바꿔 누른 뒤 풂(위생 ⑫) · 붙잡은 동안 「연결하는 중」
            /** @type {import("puppeteer").HTTPRequest[]} */
            const linkHeld = []
            hook = (r) =>
              requestIs(r, `/api/inbox/conversations/${web.id}/order`, "POST")
                ? (linkHeld.push(r), true)
                : false
            await page.click(`${FORM} .s-banner .s-btn`)
            await until(() => linkHeld.length === 1, {
              what: "다시 시도 요청(붙잡음)",
            })
            await shown(page, `${LINK_BTN}[aria-busy='true']`)
            await clean(`연결하는 중 ${at}`)
            hook = null
            for (const r of linkHeld.splice(0)) await r.continue()
            await shown(page, `${CARD}[data-order="${SEED.orders.b[2].no}"]`)
            await clean(`다시 시도 뒤 연결됨 ${at}`)
          }
          assert.deepEqual(errors, [])
        } finally {
          await page.close()
        }
      },
    )
})

// ───── SC-3.4 자동 분류 태그(순서 B12 · 결정 D-049 — 모의 모드) ─────

const TG = COPY.tags
const FILTER_BTN = ".w-col[data-key='list'] .a-anchor .s-ibtn"

/** 열린 거르기 말풍선에서 글이 맞는 항목을 누름 @param {import("puppeteer").Page} page @param {string} text */
async function pickFilter(page, text) {
  await shown(page, ".w-col[data-key='list'] .w-win [role='menuitemradio']")
  const items = await page.$$(
    ".w-col[data-key='list'] .w-win [role='menuitemradio']",
  )
  for (const li of items)
    if ((await li.$eval(".s-mn", (e) => e.textContent)) === text)
      return li.click()
  assert.fail(`거르기 항목 없음: ${text}`)
}

/** 목록 줄 ID(보이는 차례) @param {import("puppeteer").Page} page */
const rowIds = (page) =>
  page.$$eval("a.s-item", (a) =>
    a.map((x) => /** @type {HTMLElement} */ (x).dataset.id),
  )

describe("Chrome — 자동 분류 태그(SC-3.4 · 모의 모드)", () => {
  it("T-132 목록 줄 · 대화 머리에 태그 · 「모의 분류」 · 태그로 거르기(메뉴 · 주소 · 단추 이름 · 점 · 새로고침 · 채널과 함께 · 풀기) · 새 문의가 실시간으로 분류되어 들어옴", async () => {
    const { page, errors } = await newPage()
    try {
      await login(page)
      const ex = await findConversation(page, (c) => c.tag === "exchange")
      const row = `a.s-item[data-id="${ex.id}"]`
      const pill = `${row} .s-badge[data-tag="exchange"]`
      await visit(page, `${s.url}/inbox?status=all`)
      await shown(page, pill)
      assert.equal(
        await page.$eval(pill, (e) => e.textContent),
        TG.names.exchange,
      )
      assert.equal(
        await page.$eval(pill, (e) => e.getAttribute("aria-label")),
        TG.label(TG.names.exchange),
      )
      // 대화 머리 — 태그 · 모의 분류(공개 배포와 같은 모드)
      await openById(page, ex.id)
      await shown(page, '.a-head .s-badge[data-tag="exchange"]')
      assert.ok(
        (
          await page.$eval(
            ".a-head",
            (e) => /** @type {HTMLElement} */ (e).innerText,
          )
        ).includes(TG.mock),
      )

      // 거르기 — 「태그」 묶음에서 교환 → 그 태그 줄만 · 주소 · 단추 이름 · 점
      const search = () => new URL(page.url()).search
      await visit(page, `${s.url}/inbox?status=all`)
      await shown(page, "a.s-item")
      await page.click(FILTER_BTN)
      await pickFilter(page, TG.names.exchange)
      await until(async () => search() === "?status=all&tag=exchange", {
        what: "태그가 주소에",
      })
      /** @type {{ items: { id: string, tag: string }[] }} */
      const listed = await page.evaluate(async () =>
        (await fetch("/api/inbox/conversations?tag=exchange")).json(),
      )
      assert.ok(listed.items.length > 0)
      await until(
        async () =>
          JSON.stringify(await rowIds(page)) ===
          JSON.stringify(listed.items.map((c) => c.id)),
        { what: "교환 줄만" },
      )
      assert.equal(
        await page.$eval(FILTER_BTN, (b) => b.getAttribute("aria-label")),
        `${T.filter} · ${TG.names.exchange}`,
      )
      assert.ok(await page.$(`${FILTER_BTN} .s-dot`), "거르는 중 점")
      // 새로고침 뒤 같은 거르기 · 메뉴에 고른 표시
      await page.reload()
      await shown(page, "a.s-item")
      assert.deepEqual(
        await rowIds(page),
        listed.items.map((c) => c.id),
      )
      await page.click(FILTER_BTN)
      await shown(page, ".w-col[data-key='list'] .w-win [aria-checked='true']")
      assert.deepEqual(
        await page.$$eval(
          ".w-col[data-key='list'] .w-win [role='menuitemradio'][aria-checked='true'] .s-mn",
          (a) => a.map((x) => x.textContent),
        ),
        [T.channel.all, TG.names.exchange],
      )
      // 채널과 함께 걸림
      await pickFilter(page, T.channel.store)
      await until(
        async () => search() === "?status=all&channel=store&tag=exchange",
        { what: "채널 · 태그가 주소에" },
      )
      for (const id of await rowIds(page))
        assert.ok(
          listed.items.some((x) => x.id === id),
          "교환 줄만 남음",
        )
      // 모르는 태그 값은 기본(거르지 않음)으로 고침
      await visit(page, `${s.url}/inbox?status=all&tag=weather`)
      await shown(page, "a.s-item")
      await until(async () => !search().includes("tag="), {
        what: "모르는 태그 값은 주소에서 빠짐",
      })
      // 거르기 풀기 — 빈 결과의 「거르기 풀기」가 태그도 풂(처리 중 · 이메일 · AS — 시드에 없는 조합)
      await visit(
        page,
        `${s.url}/inbox?status=in_progress&channel=email&tag=repair`,
      )
      await shown(page, ".w-col[data-key='list'] .s-empty button")
      await page.click(".w-col[data-key='list'] .s-empty button")
      await until(async () => search() === "?status=all", {
        what: "거르기 풀림",
      })

      // 새 문의 — 실시간으로 분류된 태그가 붙어 들어옴(모의 규칙 「취소」)
      await visit(page, `${s.url}/inbox`)
      await shown(page, "a.s-item")
      const fresh = (await visitorNew(s.url, "T132 주문을 취소하고 싶습니다."))
        .conversationId
      await shown(
        page,
        `a.s-item[data-id="${fresh}"] .s-badge[data-tag="cancel"]`,
      )
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })
})
