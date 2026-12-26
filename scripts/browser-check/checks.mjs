// 브라우저 점검 목록(계획 browser-checklist.md — 팩토리 원문 사본)의 자동 몫 × 화면(로그인 · 인박스 목록 · 대화 · 쇼핑몰 둘 · 위젯)
//   점검만 한다(고치지 않는다) — 찾은 결함은 게이트(Chrome e2e)의 흐름으로 옮겨 고친다(원문 머리말)
//   번호는 원문 표의 번호 · L은 「로그인을 붙이면 더한다」 · D는 「배포 뒤에 더한다」
//   원문의 사람 몫(5 한글 조합 · 16 실기기 · 17 화면 읽기 · 13 눈 판정)과 게이트 몫(8)은 여기서 돌리지 않고 표 아래에 적는다(run.mjs HUMAN)
//   데모 A scripts/browser-check/checks.mjs의 꼴을 B 화면에 맞춰 새로 씀(결정 D-047)
//   위젯 새 대화는 IP마다 1분 10번(D-043) — 엔진마다 위젯 대화를 넷 · HTTP 대화를 하나만 만든다
import { COPY } from "../../src/copy.js"
import { visitorNew } from "../../test/helpers/visitor.mjs"
import { MARK } from "../deploy/probe.mjs"
import {
  bubbles,
  enter,
  focused,
  hOverflow,
  login,
  newContext,
  openPage,
  openWidget,
  seed,
  shot,
  short,
  until,
  watch,
  widgetFrame,
} from "./kit.mjs"

/** @typedef {import("./limits.mjs").Verdict} Verdict */
/** @typedef {{ verdict: Verdict, detail: string }} Line */
/**
 * @typedef {{
 *   browser: import("playwright").Browser,
 *   engine: import("./kit.mjs").Engine,
 *   base: import("./kit.mjs").Base,
 *   dir: string,
 *   secure: boolean,
 *   created: string[],
 *   auth: Awaited<ReturnType<import("./kit.mjs").Context["storageState"]>>,
 *   logins: number[],
 * }} Env auth: 공용 로그인 상태(kit authState) · logins: 로그인 요청 시각(1분 창 수 — run.mjs) created: 만든 대화(끝에 닫음)
 */
/** @typedef {{ id: string, run: (env: Env) => Promise<Line[]> }} Check */

const T = COPY.inbox
const W = COPY.widget
/** @param {string} d @returns {Line} */
const pass = (d) => ({ verdict: "통과", detail: d })
/** @param {string} d @returns {Line} */
const defect = (d) => ({ verdict: "결함", detail: d })
/** @param {string} d @returns {Line} */
const seen = (d) => ({ verdict: "관찰", detail: d })
/** @param {string} d @returns {Line} */
const unknown = (d) => ({ verdict: "확인 못 함", detail: d })
/** @param {boolean} good @param {string} d */
const judge = (good, d) => (good ? pass(d) : defect(d))
const stamp = () => new Date().toISOString().slice(11, 19)

const SEND = ".a-reply .s-btn[data-v='primary']"
const REPLY = ".a-reply textarea"
const ROW = "a.s-item"
const THREAD = ".a-msgs .s-msgs"
/** 답장 실패 띠의 「다시 보내기」(inbox.js — 답장 자리의 위험 띠 + 동작 단추) */
const RESEND = ".a-reply .s-banner[data-tone='danger'] .s-btn"

/**
 * 맥락 하나로 할 일 — 끝나면 닫음 · 쪽 감시 줄을 돌려줌
 * @template T
 * @param {Env} env @param {import("playwright").BrowserContextOptions} o
 * @param {(page: import("playwright").Page, ctx: import("playwright").BrowserContext, bad: string[]) => Promise<T>} fn
 */
async function inContext(env, o, fn) {
  const ctx = await newContext(env.browser, {
    ...(env.base.selfSigned ? { ignoreHTTPSErrors: true } : {}),
    ...o,
  })
  const shared = Boolean(o.storageState)
  /** @type {string[]} */
  const reused = []
  ctx.on("request", (r) => {
    const path = new URL(r.url()).pathname
    if (r.method() !== "POST" || !/^\/api\/session(\/logout)?$/.test(path))
      return
    if (path === "/api/session") env.logins.push(Date.now())
    // 공용 상태 맥락에서 다시 로그인 · 로그아웃하면 서버가 공용 세션을 지움(auth.js — 다시 로그인은 앞 세션을 지움) → 뒤 점검이 모두 「세션 끝남」
    if (shared) reused.push(path)
  })
  // 멈췄을 때 그 순간을 남김 — 주소 · 보이는 글 · 그림 · 로그인 응답 상태(원인을 짐작하지 않고 보려고 · 2026-12-26 Firefox 10 멈춤)
  /** @type {string[]} */
  const logins = []
  ctx.on("response", (r) => {
    if (
      r.request().method() === "POST" &&
      new URL(r.url()).pathname === "/api/session"
    )
      logins.push(
        `${r.status()}${r.headers()["retry-after"] ? ` Retry-After ${r.headers()["retry-after"]}` : ""}`,
      )
  })
  /** @type {import("playwright").Page | null} */
  let page = null
  try {
    page = await openPage(ctx)
    const out = await fn(page, ctx, watch(page))
    if (reused.length)
      throw new Error(
        `공용 로그인 맥락에서 ${reused.join(" · ")} — 공용 세션이 지워짐(이 점검은 signed 없이 따로 로그인)`,
      )
    return out
  } catch (e) {
    const p = page
    const at = p
      ? await (async () => {
          const text = (
            await p
              .locator("body")
              .innerText({ timeout: 3_000 })
              .catch(() => "")
          )
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 120)
          const file = await shot(
            p,
            env.dir,
            `멈춤-${env.engine}-${stamp().replaceAll(":", "")}`,
          ).catch(() => "")
          return ` · 그때 주소 ${new URL(p.url()).pathname} · 글 「${text}」 · 로그인 응답 ${logins.join(" / ") || "없음"}${file ? ` · 그림 ${file.split("/").pop()}` : ""}`
        })()
      : ""
    throw new Error(`${short(e)}${at}`, { cause: e })
  } finally {
    await ctx.close().catch(() => {})
  }
}

/** 공용 로그인 상태로 여는 맥락 옵션 — 로그인한 인박스만 필요한 점검(로그인 · 로그아웃이 대상인 점검은 쓰지 않음) @param {Env} env @param {import("playwright").BrowserContextOptions} [o] */
const signed = (env, o = {}) => ({ storageState: env.auth, ...o })

/** 위젯 저장소의 대화 ID(막혔으면 null) @param {import("playwright").Frame} f @param {string} widget */
const widgetConversation = (f, widget) =>
  f
    .evaluate(
      (k) => JSON.parse(localStorage.getItem(k) ?? "null")?.conversationId,
      `scs:${widget}`,
    )
    .catch(() => null)

/** 위젯에 글 하나 — 서버 메시지로 붙을 때까지 @param {import("playwright").Frame} f @param {string} text */
async function widgetSay(f, text) {
  await f.fill("textarea", text)
  await f.getByRole("button", { name: W.send }).click()
  await until(async () => (await bubbles(f, text)) >= 1, {
    what: `위젯 말풍선 ${text}`,
    timeoutMs: 20_000,
  })
}

/** 인박스 연결 띠 상태(없으면 null) @param {import("playwright").Page} page */
const band = (page) =>
  page
    .$eval(
      ".w-top > .s-banner",
      (e) => /** @type {HTMLElement} */ (e).dataset.phase ?? "",
    )
    .catch(() => null)

/** 목록을 스크롤하는 요소의 scrollTop(창이면 window) @param {import("playwright").Page} page */
const listScroll = (page) =>
  page.evaluate((sel) => {
    let el = /** @type {HTMLElement | null} */ (document.querySelector(sel))
    while (el && el !== document.body) {
      const cs = getComputedStyle(el)
      if (
        /(auto|scroll)/.test(cs.overflowY) &&
        el.scrollHeight > el.clientHeight
      )
        return {
          who: el.id || el.className.split(" ")[0],
          top: el.scrollTop,
          max: el.scrollHeight - el.clientHeight,
        }
      el = el.parentElement
    }
    return {
      who: "window",
      top: scrollY,
      max: document.documentElement.scrollHeight - innerHeight,
    }
  }, ROW)

/** 목록을 끝까지 내림 @param {import("playwright").Page} page */
const scrollListToEnd = (page) =>
  page.evaluate((sel) => {
    let el = /** @type {HTMLElement | null} */ (document.querySelector(sel))
    while (el && el !== document.body) {
      const cs = getComputedStyle(el)
      if (
        /(auto|scroll)/.test(cs.overflowY) &&
        el.scrollHeight > el.clientHeight
      ) {
        el.scrollTop = el.scrollHeight
        return
      }
      el = el.parentElement
    }
    scrollTo(0, document.documentElement.scrollHeight)
  }, ROW)

/** @type {Check[]} */
export const CHECKS = [
  {
    id: "1 뒤로·앞으로",
    run: (env) =>
      Promise.all(
        [1280, 360].map((w) =>
          inContext(
            env,
            signed(env, { viewport: { width: w, height: 800 } }),
            async (page) => {
              await enter(page, env.base)
              const row = page.locator(ROW).first()
              const id = await row.getAttribute("data-id")
              await row.click()
              await page.waitForURL(/\/inbox\/c\//, { timeout: 10_000 })
              await page.locator(THREAD).waitFor({ timeout: 10_000 })
              await page.goBack()
              const backOk = await until(
                async () =>
                  new URL(page.url()).pathname === "/inbox" &&
                  (await page.locator(ROW).first().isVisible()),
                { what: "뒤로 — 목록", timeoutMs: 10_000 },
              ).catch(() => false)
              await page.goForward()
              const fwdOk = await until(
                async () =>
                  page.url().includes(`/inbox/c/${id}`) &&
                  (await page.locator(THREAD).isVisible()),
                { what: "앞으로 — 그 대화", timeoutMs: 10_000 },
              ).catch(() => false)
              return judge(
                backOk && fwdOk,
                `인박스 ${w}: 대화 → 뒤로 목록 ${backOk} · 앞으로 그 대화 ${fwdOk}`,
              )
            },
          ),
        ),
      ),
  },
  {
    id: "2 새로고침 · 주소 직접",
    async run(env) {
      /** @type {Line[]} */
      const out = []
      out.push(
        await inContext(env, signed(env, {}), async (page) => {
          await enter(page, env.base)
          const tabs = page.locator("[role='tab']")
          const n = await tabs.count()
          let pick = -1
          for (let i = 0; i < n; i++)
            if ((await tabs.nth(i).getAttribute("aria-selected")) !== "true") {
              pick = i
              break
            }
          if (pick < 0) return unknown("인박스 상태 탭을 찾지 못함")
          const name = (await tabs.nth(pick).innerText()).trim()
          await tabs.nth(pick).click()
          await until(
            async () =>
              (await tabs.nth(pick).getAttribute("aria-selected")) === "true",
            { what: "탭 고름" },
          )
          const url = page.url()
          await page.reload()
          const kept = await until(
            async () =>
              (
                await page
                  .locator("[role='tab'][aria-selected='true']")
                  .innerText()
                  .catch(() => "")
              ).trim() === name,
            { what: "새로고침 뒤 탭", timeoutMs: 15_000 },
          ).catch(() => false)
          return judge(
            kept,
            `인박스 탭 「${name}」(${new URL(url).search || "주소 그대로"}) → 새로고침 뒤 그대로 ${kept}`,
          )
        }),
      )
      out.push(
        await inContext(env, signed(env, {}), async (page) => {
          await enter(page, env.base)
          const row = page.locator(ROW).nth(1)
          const id = await row.getAttribute("data-id")
          const direct = await openPage(page.context())
          await direct.goto(`${env.base.server}/inbox/c/${id}`)
          const ok = await until(
            async () =>
              (await direct
                .locator(`${ROW}[aria-current='true'][data-id="${id}"]`)
                .count()) === 1 && (await direct.locator(THREAD).isVisible()),
            { what: "주소 직접 — 그 대화", timeoutMs: 15_000 },
          ).catch(() => false)
          return judge(ok, `대화 주소를 새 탭에 직접 → 그 대화가 열림 ${ok}`)
        }),
      )
      out.push(
        await inContext(env, {}, async (page) => {
          let f = await openWidget(page, env.base.shops.a)
          const text = `${MARK} 새로고침 ${env.engine} ${stamp()}`
          await widgetSay(f, text)
          const cid = await widgetConversation(f, seed.widgets.a)
          if (cid) env.created.push(cid)
          await page.reload()
          f = await widgetFrame(page)
          if ((await f.getAttribute(".a-widget", "data-state")) !== "open")
            await f.click(".a-launch")
          const back = await until(
            async () => {
              if ((await bubbles(f, text)) >= 1) return "같은 대화"
              const win = await f.innerText(".a-win").catch(() => "")
              return win.includes(W.storageBlocked) ? "저장 막힘 안내" : null
            },
            { what: "새로고침 뒤 위젯", timeoutMs: 20_000 },
          ).catch(() => null)
          if (back === "같은 대화")
            return pass("위젯: 글 → 새로고침 → 같은 대화가 다시 보임")
          if (back)
            return seen(
              `위젯: 새로고침 뒤 「${W.storageBlocked}」(이 엔진이 끼운 틀의 저장소를 막음 — 명세가 정한 안내)`,
            )
          return defect("위젯: 새로고침 뒤 같은 대화도 저장 막힘 안내도 없음")
        }),
      )
      return out
    },
  },
  {
    id: "3 스크롤 위치",
    run: (env) =>
      inContext(
        env,
        signed(env, { viewport: { width: 360, height: 560 } }),
        async (page) => {
          await enter(page, env.base)
          await scrollListToEnd(page)
          const before = await listScroll(page)
          if (before.max <= 0)
            return [
              seen(
                `인박스 360×560: 목록이 스크롤되지 않음(줄이 화면에 다 들어감) — 볼 것 없음`,
              ),
            ]
          const last = page.locator(ROW).last()
          await last.click()
          await page.waitForURL(/\/inbox\/c\//, { timeout: 10_000 })
          await page.goBack()
          await page.locator(ROW).last().waitFor({ timeout: 10_000 })
          const after = await until(
            async () => {
              const s = await listScroll(page)
              return Math.abs(s.top - before.top) <= 40 ? s : null
            },
            { what: "뒤로 온 뒤 스크롤", timeoutMs: 5_000 },
          ).catch(() => null)
          const now = after ?? (await listScroll(page))
          return [
            judge(
              Boolean(after),
              `인박스 360: 목록 끝(${before.who} ${Math.round(before.top)}px) → 대화 → 뒤로 ${Math.round(now.top)}px`,
            ),
          ]
        },
      ),
  },
  {
    id: "4 새 탭",
    run: (env) =>
      inContext(env, signed(env, {}), async (page, ctx) => {
        await enter(page, env.base)
        /** @type {Line[]} */
        const out = []
        for (const [how, opts] of /** @type {const} */ ([
          ["Ctrl·⌘ 누르기", { modifiers: ["ControlOrMeta"] }],
          ["가운데 단추", { button: "middle" }],
        ])) {
          const row = page.locator(ROW).nth(2)
          const id = await row.getAttribute("data-id")
          const was = page.url()
          const opened = ctx
            .waitForEvent("page", { timeout: 8_000 })
            .catch(() => null)
          await row.click(/** @type {any} */ (opts))
          const np = await opened
          if (np) await np.waitForLoadState().catch(() => {})
          const okNew = Boolean(np && np.url().includes(`/inbox/c/${id}`))
          const stayed = page.url() === was
          out.push(
            judge(
              okNew && stayed,
              `인박스 목록 줄 ${how}: 새 탭이 그 대화 ${okNew} · 원래 탭 그대로 ${stayed}`,
            ),
          )
          await np?.close().catch(() => {})
        }
        return out
      }),
  },
  {
    id: "6 두 번 누르기",
    async run(env) {
      /** @type {Line[]} */
      const out = []
      out.push(
        await inContext(env, signed(env, {}), async (page) => {
          const v = await visitorNew(
            env.base.server,
            `${MARK} 두 번 누르기 ${env.engine} ${stamp()}`,
            seed.widgets.a,
          )
          env.created.push(v.conversationId)
          await enter(page, env.base)
          await page.goto(`${env.base.server}/inbox/c/${v.conversationId}`)
          await page.locator(REPLY).waitFor({ timeout: 15_000 })
          const text = `${MARK} 상담원 두 번 ${stamp()}`
          await page.fill(REPLY, text)
          let posts = 0
          page.on("request", (r) => {
            if (
              r.method() === "POST" &&
              /\/messages$/.test(new URL(r.url()).pathname)
            )
              posts++
          })
          await page.dblclick(SEND)
          await until(async () => (await bubbles(page, text)) >= 1, {
            what: "답 말풍선",
            timeoutMs: 15_000,
          })
          // 두 번째가 늦게 붙는지 — 보내기 요청이 모두 끝날 때까지
          await until(
            async () =>
              (await page.locator(".a-reply [aria-busy='true']").count()) === 0,
            { what: "보내기 끝" },
          )
          await page.reload()
          await page.locator(THREAD).waitFor({ timeout: 15_000 })
          const n = await until(
            async () => {
              const c = await bubbles(page, text)
              return c >= 1 ? c : null
            },
            { what: "새로고침 뒤 답" },
          )
          return judge(
            n === 1,
            `대화 답장 보내기 두 번 누름 → 저장된 답 ${n}개(보낸 요청 ${posts})`,
          )
        }),
      )
      out.push(
        await inContext(env, {}, async (page) => {
          const f = await openWidget(page, env.base.shops.b)
          const text = `${MARK} 손님 두 번 ${env.engine} ${stamp()}`
          await f.fill("textarea", text)
          await f.getByRole("button", { name: W.send }).dblclick()
          await until(async () => (await bubbles(f, text)) >= 1, {
            what: "위젯 말풍선",
            timeoutMs: 20_000,
          })
          const cid = await widgetConversation(f, seed.widgets.b)
          if (cid) env.created.push(cid)
          await until(
            async () =>
              (await f.locator(".a-msgs [data-pending]").count()) === 0,
            { what: "보내는 중 끝" },
          )
          const n = await bubbles(f, text)
          return judge(
            n === 1,
            `위젯(쇼핑몰 B) 보내기 두 번 누름 → 말풍선 ${n}개`,
          )
        }),
      )
      return out
    },
  },
  {
    id: "7 키보드",
    async run(env) {
      /** @type {Line[]} */
      const out = []
      out.push(
        await inContext(env, {}, async (page) => {
          await page.goto(`${env.base.server}/login`)
          await page
            .locator("button[data-account]")
            .first()
            .waitFor({ timeout: 30_000 })
          const onAccount0 = () =>
            page.evaluate(
              () =>
                document.activeElement?.hasAttribute("data-account") ?? false,
            )
          /** @type {Awaited<ReturnType<typeof focused>>} */
          let f = null
          for (let i = 0; i < 12 && !(await onAccount0()); i++) {
            await page.keyboard.press("Tab")
            f = await focused(page)
          }
          const onAccount = await page.evaluate(
            () => document.activeElement?.hasAttribute("data-account") ?? false,
          )
          return judge(
            onAccount && Boolean(f?.ring),
            `로그인: Tab으로 계정 단추에 닿음 ${onAccount} · 초점 표시 ${f?.ring ?? false}`,
          )
        }),
      )
      out.push(
        await inContext(env, signed(env, {}), async (page) => {
          await enter(page, env.base)
          await page.evaluate(() =>
            /** @type {HTMLElement} */ (document.activeElement)?.blur(),
          )
          /** @type {string[]} */
          const noRing = []
          let reachedRow = false
          const seenLabels = new Set()
          for (let i = 0; i < 40; i++) {
            await page.keyboard.press("Tab")
            const f = await focused(page)
            if (!f) continue
            seenLabels.add(`${f.tag}:${f.label}`)
            if (!f.ring) noRing.push(`${f.tag}「${f.label}」`)
            if (
              await page.evaluate(
                (s) => document.activeElement?.matches(s) ?? false,
                ROW,
              )
            ) {
              reachedRow = true
              break
            }
          }
          let opened = false
          if (reachedRow) {
            await page.keyboard.press("Enter")
            opened = await until(() => /\/inbox\/c\//.test(page.url()), {
              what: "Enter로 대화",
              timeoutMs: 10_000,
            }).catch(() => false)
          }
          const caret = page.getByRole("button", { name: T.changeStatus })
          let menu = "열지 못함"
          if (opened && (await caret.count())) {
            await caret.focus()
            await page.keyboard.press("Enter")
            const inMenu = await until(
              () =>
                page.evaluate(() =>
                  /^menuitem/.test(
                    document.activeElement?.getAttribute("role") ?? "",
                  ),
                ),
              { what: "메뉴 안 초점", timeoutMs: 5_000 },
            ).catch(() => false)
            await page.keyboard.press("Escape")
            const back = await until(
              () =>
                page.evaluate(
                  (l) =>
                    document.activeElement?.getAttribute("aria-label") === l,
                  T.changeStatus,
                ),
              { what: "Esc 뒤 연 단추", timeoutMs: 5_000 },
            ).catch(() => false)
            menu = `상태 메뉴 Enter로 열고 초점이 메뉴 안 ${inMenu} · Esc로 닫고 연 단추로 ${back}`
          }
          const good =
            reachedRow &&
            opened &&
            noRing.length === 0 &&
            /안 true · Esc로 닫고 연 단추로 true/.test(menu)
          return judge(
            good,
            `인박스: Tab ${seenLabels.size}곳 거쳐 목록 줄 ${reachedRow} · Enter로 대화 ${opened} · ${menu} · 초점 표시 없음 ${noRing.length}${noRing.length ? `(${noRing.slice(0, 4).join(" · ")})` : ""}`,
          )
        }),
      )
      out.push(
        await inContext(env, {}, async (page) => {
          await page.goto(`${env.base.shops.a}/`)
          const f = await widgetFrame(page)
          let inFrame = false
          for (let i = 0; i < 30 && !inFrame; i++) {
            await page.keyboard.press("Tab")
            inFrame = await f
              .evaluate(
                () =>
                  document.activeElement?.classList.contains("a-launch") ??
                  false,
              )
              .catch(() => false)
          }
          if (!inFrame)
            return defect("위젯: Tab 30번 안에 여는 단추에 닿지 않음")
          const ring = (await focused(f))?.ring ?? false
          await page.keyboard.press("Enter")
          const open = await until(
            async () =>
              (await f.getAttribute(".a-widget", "data-state")) === "open",
            { what: "Enter로 엶" },
          ).catch(() => false)
          const inside = await until(
            () =>
              f.evaluate(() =>
                Boolean(document.activeElement?.closest(".a-win")),
              ),
            { what: "연 뒤 초점이 창 안", timeoutMs: 5_000 },
          ).catch(() => false)
          await page.keyboard.press("Escape")
          const closed = await until(
            async () =>
              (await f.getAttribute(".a-widget", "data-state")) !== "open",
            { what: "Esc로 닫힘", timeoutMs: 5_000 },
          ).catch(() => false)
          const backTo = await f
            .evaluate(
              () =>
                document.activeElement?.classList.contains("a-launch") ?? false,
            )
            .catch(() => false)
          return judge(
            ring && open && inside && closed && backTo,
            `위젯: 여는 단추 초점 표시 ${ring} · Enter로 엶 ${open} · 초점이 창 안 ${inside} · Esc로 닫힘 ${closed} · 닫힌 뒤 여는 단추로 ${backTo}`,
          )
        }),
      )
      return out
    },
  },
  {
    id: "9 세션 끝남",
    run: (env) =>
      inContext(env, {}, async (page, ctx) => {
        await login(page, env.base, "a")
        // 다른 곳에서 세션이 끝남(로그아웃 API — 같은 쿠키) → 열어 둔 화면에서 누름
        const r = await ctx.request.post(
          `${env.base.server}/api/session/logout`,
          {
            headers: { origin: env.base.server },
            data: {},
          },
        )
        await page.locator(ROW).nth(3).click()
        const ended = await until(() => /\/login\?.*ended=1/.test(page.url()), {
          what: "다시 로그인 쪽",
          timeoutMs: 20_000,
        }).catch(() => false)
        return [
          judge(
            ended,
            `세션을 끝낸 뒤(로그아웃 ${r.status()}) 목록 줄을 누름 → 「다시 로그인」 쪽(ended=1) ${ended}`,
          ),
        ]
      }),
  },
  {
    id: "10 시계 차이",
    async run(env) {
      /** @param {string} tz */
      const times = (tz) =>
        inContext(env, signed(env, { timezoneId: tz }), async (page) => {
          await enter(page, env.base)
          return page.$$eval(ROW, (es) =>
            es
              .slice(0, 6)
              .map(
                (e) =>
                  `${e.getAttribute("data-id")} ${e.querySelector(".s-row .s-text[data-size='x']")?.textContent?.trim() ?? ""}`,
              ),
          )
        })
      const seoul = await times("Asia/Seoul")
      const la = await times("America/Los_Angeles")
      const same = JSON.stringify(seoul) === JSON.stringify(la)
      const hasTime = seoul.some((x) =>
        /\d/.test(x.split(" ").slice(1).join(" ")),
      )
      if (!hasTime)
        return [
          unknown("목록 줄에서 시각 글(.s-text[data-size=x])을 찾지 못함"),
        ]
      return [
        judge(
          same,
          `인박스 목록 시각 — 브라우저 시간대 서울 · 로스앤젤레스에서 같음 ${same}(예: ${seoul[0]} / ${la[0]})`,
        ),
      ]
    },
  },
  {
    id: "11 오프라인 — 연결",
    async run(env) {
      /** @type {Line[]} */
      const out = []
      out.push(
        await inContext(env, signed(env, {}), async (page, ctx) => {
          await enter(page, env.base)
          await ctx.setOffline(true)
          const off = await until(
            async () => {
              const b = await band(page)
              return b && b !== "live" ? b : null
            },
            { what: "오프라인 띠", timeoutMs: 45_000 },
          ).catch(() => null)
          await ctx.setOffline(false)
          const back = await until(
            async () => {
              const b = await band(page)
              return (
                (b === null || b === "live") &&
                (await page.locator(ROW).count()) > 0
              )
            },
            { what: "다시 연결", timeoutMs: 90_000 },
          ).catch(() => false)
          if (!back)
            return defect(
              `인박스: 오프라인 띠 ${off ?? "안 바뀜"} → 다시 온라인 뒤 90초 안에 돌아오지 않음`,
            )
          return off
            ? pass(`인박스: 오프라인 → 띠 「${off}」 → 다시 온라인 → 돌아옴`)
            : seen(
                "인박스: 오프라인 45초 동안 띠가 바뀌지 않음(엔진이 열린 스트림을 끊지 않은 것으로 추정) · 다시 온라인 뒤 그대로 씀",
              )
        }),
      )
      out.push(
        await inContext(env, {}, async (page, ctx) => {
          const f = await openWidget(page, env.base.shops.a)
          const text = `${MARK} 오프라인 ${env.engine} ${stamp()}`
          await widgetSay(f, text)
          const cid = await widgetConversation(f, seed.widgets.a)
          if (cid) env.created.push(cid)
          await ctx.setOffline(true)
          const off = await until(
            async () => {
              const win = await f.innerText(".a-win").catch(() => "")
              return win.includes(W.reconnecting)
                ? "다시 연결하는 중"
                : win.includes(W.failed)
                  ? "연결하지 못함"
                  : null
            },
            { what: "위젯 오프라인 안내", timeoutMs: 45_000 },
          ).catch(() => null)
          await ctx.setOffline(false)
          const back = await until(
            async () => {
              const win = await f.innerText(".a-win").catch(() => "")
              return (
                !win.includes(W.reconnecting) &&
                !win.includes(W.failed) &&
                (await bubbles(f, text)) >= 1
              )
            },
            { what: "위젯 다시 연결", timeoutMs: 90_000 },
          ).catch(() => false)
          if (!back)
            return defect(
              `위젯: 오프라인 안내 ${off ?? "없음"} → 다시 온라인 뒤 90초 안에 돌아오지 않음`,
            )
          return off
            ? pass(
                `위젯: 오프라인 → 「${off}」 → 다시 온라인 → 같은 대화로 돌아옴`,
              )
            : seen(
                "위젯: 오프라인 45초 동안 안내가 바뀌지 않음(열린 스트림을 끊지 않은 것으로 추정) · 다시 온라인 뒤 그대로 씀",
              )
        }),
      )
      return out
    },
  },
  {
    id: "11 오프라인 — 요청 하나 끊기",
    async run(env) {
      /** @type {Line[]} */
      const out = []
      const isPost = (/** @type {import("playwright").Request} */ r) =>
        r.method() === "POST" && /\/messages$/.test(new URL(r.url()).pathname)
      out.push(
        await inContext(env, signed(env, {}), async (page) => {
          const v = await visitorNew(
            env.base.server,
            `${MARK} 끊기 ${env.engine} ${stamp()}`,
            seed.widgets.a,
          )
          env.created.push(v.conversationId)
          await enter(page, env.base)
          await page.goto(`${env.base.server}/inbox/c/${v.conversationId}`)
          await page.locator(REPLY).waitFor({ timeout: 15_000 })
          let cut = 0
          await page.route("**/messages", (route) =>
            isPost(route.request()) && cut++ === 0
              ? route.abort("failed")
              : route.continue(),
          )
          const text = `${MARK} 끊긴 답 ${stamp()}`
          await page.fill(REPLY, text)
          await page.click(SEND)
          const again = page.locator(RESEND)
          const failed = await again.waitFor({ timeout: 15_000 }).then(
            () => true,
            () => false,
          )
          if (!failed)
            return defect(
              `대화 답장: 요청이 끊겼는데 답장 자리의 「${T.resend}」 띠가 15초 안에 안 보임`,
            )
          await again.click()
          const sent = await until(
            async () =>
              (await page.locator(RESEND).count()) === 0 &&
              (await bubbles(page, text)) === 1,
            { what: "다시 보내기", timeoutMs: 15_000 },
          ).catch(() => false)
          return judge(
            sent,
            `대화 답장: 요청 하나 끊김 → 「${T.sendFailed}」 · 다시 보내기 → 한 번 저장 ${sent}`,
          )
        }),
      )
      out.push(
        await inContext(env, {}, async (page, ctx) => {
          const f = await openWidget(page, env.base.shops.a)
          const first = `${MARK} 끊기 앞 ${env.engine} ${stamp()}`
          await widgetSay(f, first)
          const cid = await widgetConversation(f, seed.widgets.a)
          if (cid) env.created.push(cid)
          let cut = 0
          await ctx.route("**/messages", (route) =>
            isPost(route.request()) && cut++ === 0
              ? route.abort("failed")
              : route.continue(),
          )
          const text = `${MARK} 끊긴 손님 글 ${stamp()}`
          await f.fill("textarea", text)
          await f.getByRole("button", { name: W.send }).click()
          const failed = await until(
            async () =>
              (await f.innerText(".a-win").catch(() => "")).includes(
                W.sendFailed.replace(/ · $/, ""),
              ),
            { what: "위젯 보내지 못함", timeoutMs: 15_000 },
          ).catch(() => false)
          if (!failed)
            return defect(
              "위젯: 요청이 끊겼는데 「보내지 못했습니다」가 15초 안에 안 보임",
            )
          await f.getByRole("button", { name: W.resend }).click()
          const sent = await until(async () => (await bubbles(f, text)) === 1, {
            what: "위젯 다시 보내기",
            timeoutMs: 15_000,
          }).catch(() => false)
          return judge(
            sent,
            `위젯: 요청 하나 끊김 → 「보내지 못했습니다」 · 다시 보내기 → 한 번 붙음 ${sent}`,
          )
        }),
      )
      return out
    },
  },
  {
    id: "11 느린 연결",
    run: (env) =>
      inContext(env, signed(env, {}), async (page) => {
        await enter(page, env.base)
        let held = 0
        await page.route("**/api/inbox/conversations**", async (route) => {
          if (route.request().method() === "GET" && held++ === 0)
            await new Promise((r) => setTimeout(r, 4_000))
          await route.continue()
        })
        await page.reload()
        // 늦는 동안 자리 표시(뼈대 · aria-busy) 또는 연결 띠 — 빈 화면이 아님
        const waiting = await until(
          async () =>
            (await page
              .locator(
                "#a-list .s-skel, [aria-busy='true'], .w-top > .s-banner",
              )
              .count()) > 0 || (await page.locator(ROW).count()) > 0,
          { what: "늦는 동안 보이는 것", timeoutMs: 3_000 },
        ).catch(() => false)
        const rows = await page
          .locator(ROW)
          .first()
          .waitFor({ timeout: 30_000 })
          .then(
            () => true,
            () => false,
          )
        return [
          judge(
            waiting && rows,
            `인박스 목록 응답 4초 늦춤: 늦는 동안 자리 표시 ${waiting} · 끝나고 목록 ${rows}`,
          ),
        ]
      }),
  },
  ...[
    {
      label: "좁은 폭 320",
      o: { viewport: { width: 320, height: 640 } },
      big: false,
    },
    {
      label: "확대 200%",
      o: { viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 },
      big: false,
    },
    {
      label: "글자만 크게(기본 글자 200%)",
      o: {},
      big: true,
    },
  ].map((m) => ({
    id: `12 ${m.label}`,
    /** @param {Env} env */
    run: (env) =>
      inContext(env, signed(env, m.o), async (page) => {
        /** @type {Line[]} */
        const out = []
        // 기본 글자 200% — 쪽 CSP(style-src 'self')가 끼운 <style>을 막으므로 CSSOM으로 뿌리 글자 크기를 바꿈(쪽 스크립트가 아님 · CSP 밖)
        /** @param {import("playwright").Page | import("playwright").Frame} p */
        const enlarge = (p) =>
          p.evaluate(() =>
            document.documentElement.style.setProperty(
              "font-size",
              "200%",
              "important",
            ),
          )
        /** @param {import("playwright").Page | import("playwright").Frame} p */
        const bodyPx = (p) =>
          p.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize))
        const style = async () => {
          if (m.big) await enlarge(page)
        }
        await page.goto(`${env.base.server}/login`)
        await page
          .locator("button[data-account]")
          .first()
          .waitFor({ timeout: 30_000 })
        const before = await bodyPx(page)
        await style()
        if (m.big) {
          const after = await bodyPx(page)
          out.push(
            seen(
              `기본 글자 200%: 본문 글자 ${before}px → ${after}px${after === before ? " — 글자 크기가 px 토큰이라 그대로(글자 키우기는 브라우저 확대 200% 줄이 봄 · WCAG 1.4.4)" : ""}`,
            ),
          )
        }
        out.push(
          judge(
            (await hOverflow(page)) <= 1,
            `로그인 가로 넘침 ${await hOverflow(page)}px`,
          ),
        )
        await enter(page, env.base)
        await style()
        out.push(
          judge(
            (await hOverflow(page)) <= 1,
            `인박스 목록 가로 넘침 ${await hOverflow(page)}px`,
          ),
        )
        await page.locator(ROW).first().click()
        await page.locator(THREAD).waitFor({ timeout: 10_000 })
        await style()
        out.push(
          judge(
            (await hOverflow(page)) <= 1,
            `대화 가로 넘침 ${await hOverflow(page)}px`,
          ),
        )
        for (const t of /** @type {const} */ (["a", "b"])) {
          const f = await openWidget(page, env.base.shops[t])
          await style()
          if (m.big) await enlarge(f)
          const shop = await hOverflow(page)
          const win = await hOverflow(f)
          out.push(
            judge(
              shop <= 1 && win <= 1,
              `쇼핑몰 ${t} + 위젯 연 채 가로 넘침 쪽 ${shop}px · 위젯 ${win}px`,
            ),
          )
        }
        return out
      }),
  })),
  {
    id: "13 다크 · 강제 색",
    async run(env) {
      /** @type {Line[]} */
      const out = []
      for (const [name, o] of /** @type {const} */ ([
        ["다크", { colorScheme: "dark" }],
        ["강제 색", { forcedColors: "active" }],
      ])) {
        out.push(
          await inContext(env, signed(env, o), async (page) => {
            await page.goto(`${env.base.server}/login`)
            await page
              .locator("button[data-account]")
              .first()
              .waitFor({ timeout: 30_000 })
            const q =
              name === "다크"
                ? "(prefers-color-scheme: dark)"
                : "(forced-colors: active)"
            const on = await page.evaluate((x) => matchMedia(x).matches, q)
            if (!on)
              return seen(
                `${name}: 이 엔진이 흉내를 지원하지 않음(${q} 거짓) — 사람 몫`,
              )
            const files = [
              await shot(page, env.dir, `${env.engine}-${name}-로그인`),
            ]
            await enter(page, env.base)
            await page.locator(ROW).first().click()
            await page.locator(THREAD).waitFor({ timeout: 10_000 })
            files.push(await shot(page, env.dir, `${env.engine}-${name}-대화`))
            await openWidget(page, env.base.shops.a)
            files.push(await shot(page, env.dir, `${env.engine}-${name}-위젯`))
            return seen(
              `${name}: 그림 ${files.length}장 — 눈 판정은 사람 몫(${files.map((x) => x.split("/").pop()).join(" · ")})`,
            )
          }),
        )
      }
      return out
    },
  },
  {
    id: "13 움직임 줄이기",
    run: (env) =>
      inContext(env, signed(env, { reducedMotion: "reduce" }), async (page) => {
        /** 지금 도는 움직임 중 0.05초 넘는 것 @param {import("playwright").Page | import("playwright").Frame} p */
        const moving = (p) =>
          p.evaluate(() =>
            document
              .getAnimations()
              .map((a) => {
                const t = a.effect?.getComputedTiming()
                const name =
                  /** @type {any} */ (a).animationName ??
                  /** @type {any} */ (a).transitionProperty ??
                  "움직임"
                return { name, ms: Number(t?.duration ?? 0) }
              })
              .filter((a) => a.ms > 50),
          )
        await enter(page, env.base)
        await page.locator(ROW).first().click()
        await page.getByRole("button", { name: T.changeStatus }).click()
        const inbox = await moving(page)
        await page.keyboard.press("Escape")
        const f = await openWidget(page, env.base.shops.a)
        const widget = [...(await moving(page)), ...(await moving(f))]
        const all = [...inbox, ...widget]
        return [
          judge(
            all.length === 0,
            `움직임 줄이기에서 0.05초 넘는 움직임 — 인박스 메뉴 ${inbox.length} · 위젯 열기 ${widget.length}${
              all.length
                ? `(${all
                    .slice(0, 3)
                    .map((a) => `${a.name} ${a.ms}ms`)
                    .join(" · ")})`
                : ""
            }`,
          ),
        ]
      }),
  },
  {
    id: "14 자바스크립트 꺼짐",
    run: (env) =>
      inContext(env, { javaScriptEnabled: false }, async (page) => {
        /** @type {Line[]} */
        const out = []
        for (const [name, url] of [
          ["로그인", `${env.base.server}/login`],
          ["인박스(로그인 전)", `${env.base.server}/inbox`],
          ["쇼핑몰 A", `${env.base.shops.a}/`],
          ["위젯 문서", `${env.base.server}/w/${seed.widgets.a}`],
        ]) {
          await page.goto(url)
          const text = (
            await page
              .locator("body")
              .innerText()
              .catch(() => "")
          )
            .replace(/\s+/g, " ")
            .trim()
          const note = await page.evaluate(() =>
            [...document.querySelectorAll("noscript")]
              .map((n) => n.textContent ?? "")
              .join(" ")
              .trim()
              .slice(0, 60),
          )
          out.push(
            judge(
              text.length >= 10,
              `${name}: JS 없이 보이는 글 ${text.length}자${text ? `(「${text.slice(0, 30)}」)` : ""} · noscript 안내 ${note ? `「${note}」` : "없음"}`,
            ),
          )
        }
        return out
      }),
  },
  {
    id: "14 늦게 붙음",
    async run(env) {
      /** @type {Line[]} */
      const out = []
      for (const [name, url, script] of [
        ["로그인", `${env.base.server}/login`, "**/app/login.js"],
        ["쇼핑몰 A", `${env.base.shops.a}/`, "**/embed.js"],
      ]) {
        out.push(
          await inContext(env, {}, async (page) => {
            let release = () => {}
            const gate = new Promise((r) => {
              release = () => r(undefined)
            })
            await page.route(script, async (route) => {
              await gate
              await route.continue()
            })
            // 모듈 스크립트(defer와 같음)는 DOMContentLoaded를 붙잡는다 — 스크립트를 쥔 동안에는 그 사건이 오지 않으므로
            //   응답이 오면(commit) 파싱이 끝나 readyState가 interactive가 될 때까지 다시 봄
            await page.goto(url, { waitUntil: "commit" })
            await until(
              async () =>
                (await page
                  .evaluate(() => document.readyState)
                  .catch(() => "loading")) !== "loading",
              { what: "파싱 끝(스크립트는 쥔 채)", timeoutMs: 15_000 },
            )
            // 스크립트가 붙기 전에 누를 수 있는 것 — 있으면 누르거나 쓴 뒤 붙고 나서 그대로인지
            const early = await page.$$eval(
              "button:not([disabled]), input, textarea, [contenteditable='true']",
              (es) =>
                es
                  .filter(
                    (e) => /** @type {HTMLElement} */ (e).offsetParent !== null,
                  )
                  .map((e) => e.tagName.toLowerCase()),
            )
            release()
            await page.waitForLoadState("load")
            return early.length === 0
              ? pass(
                  `${name}: 스크립트가 붙기 전에는 누르거나 쓸 것이 없음(붙은 뒤 그림)`,
                )
              : seen(
                  `${name}: 스크립트 전에 보이는 조작 요소 ${early.length}(${[...new Set(early)].join(" · ")}) — 무반응 여부는 사람 확인`,
                )
          }),
        )
      }
      return out
    },
  },
  {
    id: "16 아이폰 입력 칸 글자",
    // 터치 기기 맥락(아이폰 폭 · 터치 — Firefox는 isMobile을 받지 않음) — 앱은 `pointer: coarse`에서만 입력 글자를 16px로(T-208)
    run: (env) =>
      inContext(
        env,
        signed(env, {
          viewport: { width: 390, height: 844 },
          hasTouch: true,
          ...(env.engine === "firefox" ? {} : { isMobile: true }),
        }),
        async (page) => {
          /** @param {import("playwright").Page | import("playwright").Frame} p */
          const sizes = (p) =>
            p.$$eval("input:not([type='hidden']), textarea, select", (es) =>
              es
                .filter(
                  (e) => /** @type {HTMLElement} */ (e).offsetParent !== null,
                )
                .map((e) => parseFloat(getComputedStyle(e).fontSize)),
            )
          await enter(page, env.base)
          const coarse = await page.evaluate(
            () => matchMedia("(pointer: coarse)").matches,
          )
          if (!coarse)
            return [
              unknown(
                `${env.engine}: 터치 맥락에서도 (pointer: coarse)가 아님 — 이 엔진으로는 아이폰 글자 크기를 흉내 내지 못함(실기기 몫)`,
              ),
            ]
          await page.locator(ROW).first().click()
          await page.locator(REPLY).waitFor({ timeout: 10_000 })
          const inbox = await sizes(page)
          const f = await openWidget(page, env.base.shops.a)
          const widget = await sizes(f)
          const small = [...inbox, ...widget].filter((x) => x < 16)
          return [
            judge(
              small.length === 0,
              `터치 맥락 보이는 입력 칸 ${inbox.length + widget.length} 가운데 16px 미만 ${small.length}${small.length ? `(${[...new Set(small)].join(" · ")}px)` : ""} — 인박스 ${inbox.join("/")} · 위젯 ${widget.join("/")}`,
            ),
          ]
        },
      ),
  },
  {
    id: "L 로그아웃 뒤 뒤로",
    run: (env) =>
      inContext(env, {}, async (page) => {
        await login(page, env.base, "a")
        await page.locator(ROW).first().click()
        await page.locator(THREAD).waitFor({ timeout: 10_000 })
        await page.getByRole("button", { name: T.logout }).first().click()
        await page.waitForURL(/\/login/, { timeout: 15_000 })
        await page.goBack()
        const hidden = await until(
          async () =>
            /\/login/.test(page.url()) ||
            ((await page.locator(ROW).count()) === 0 &&
              (await page.locator("button[data-account]").count()) > 0),
          { what: "뒤로 — 개인 화면이 안 보임", timeoutMs: 10_000 },
        ).catch(() => false)
        const rows = await page.locator(ROW).count()
        return [
          judge(
            hidden && rows === 0,
            `로그아웃 → 뒤로: 로그인 쪽 ${hidden} · 보이는 대화 줄 ${rows}`,
          ),
        ]
      }),
  },
  {
    id: "L 다른 탭에서 로그아웃",
    run: (env) =>
      inContext(env, {}, async (page, ctx) => {
        await login(page, env.base, "a")
        const other = await openPage(ctx)
        await other.goto(`${env.base.server}/inbox`)
        await other.locator(ROW).first().waitFor({ timeout: 15_000 })
        await other.getByRole("button", { name: T.logout }).first().click()
        await other.waitForURL(/\/login/, { timeout: 15_000 })
        await page.locator(ROW).nth(2).click()
        const ended = await until(() => /\/login/.test(page.url()), {
          what: "이 탭도 로그인 쪽",
          timeoutMs: 20_000,
        }).catch(() => false)
        return [
          judge(
            ended,
            `다른 탭에서 로그아웃 → 이 탭에서 목록 줄을 누름 → 로그인 쪽 ${ended}(${new URL(page.url()).search || "-"})`,
          ),
        ]
      }),
  },
  {
    id: "L 자동 완성 칸",
    run: (env) =>
      inContext(env, {}, async (page) => {
        await page.goto(`${env.base.server}/login`)
        await page
          .locator("button[data-account]")
          .first()
          .waitFor({ timeout: 30_000 })
        const fields = await page.$$eval("input", (es) =>
          es.map((e) => `${e.type}:${e.autocomplete || "-"}`),
        )
        return [
          fields.length === 0
            ? seen(
                "로그인은 데모 계정 단추뿐(입력 칸 없음) — 비밀번호 관리자 · 자동 완성은 해당 없음",
              )
            : judge(
                fields.every((x) => !x.endsWith(":-")),
                `로그인 입력 칸 ${fields.join(" · ")}`,
              ),
        ]
      }),
  },
  {
    id: "D HTTPS · Secure 쿠키 · 혼합 콘텐츠",
    run: (env) =>
      inContext(env, signed(env, {}), async (page, ctx) => {
        if (!env.secure)
          return [seen("로컬 http — 공개 주소(check:deploy after)에서 봄")]
        /** @type {string[]} */
        const http = []
        page.on("request", (r) => {
          if (r.url().startsWith("http://")) http.push(r.url().slice(0, 80))
        })
        await enter(page, env.base)
        await openWidget(page, env.base.shops.a)
        const cookies = await ctx.cookies(env.base.server)
        const weak = cookies
          .filter((c) => !c.secure || !c.httpOnly)
          .map((c) => `${c.name}(secure ${c.secure} · httpOnly ${c.httpOnly})`)
        const proto = new URL(page.url()).protocol
        return [
          judge(
            proto === "https:" &&
              cookies.length > 0 &&
              weak.length === 0 &&
              http.length === 0,
            `https ${proto === "https:"} · 서버 쿠키 ${cookies.length}(약한 것 ${weak.join(" · ") || "없음"}) · http 요청 ${http.length}${http.length ? `(${http[0]})` : ""}`,
          ),
        ]
      }),
  },
]

/**
 * 한 점검을 한 엔진에서 — 던지면 「확인 못 함」 한 줄
 * @param {Check} c @param {Env} env @returns {Promise<Line[]>}
 */
export async function runCheck(c, env) {
  try {
    const r = await c.run(env)
    return Array.isArray(r) ? r : [r]
  } catch (e) {
    return [unknown(`멈춤: ${short(e)}`)]
  }
}
