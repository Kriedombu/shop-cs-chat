// 브라우저 점검의 공용 손 — 엔진 셋(Playwright Chromium · Firefox · WebKit) · 로그인 · 위젯 열기 · 가로 넘침 · 초점 표시 · 쪽 감시
//   Puppeteer(게이트 · 배포 뒤 Chrome 흐름)와 따로 — 엔진 셋을 한 API로 돌리려고 점검만 Playwright(결정 D-047 · 데모 A와 같은 판 1.66.1)
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import * as pw from "playwright"
import seed from "../../src/server/seed-data.json" with { type: "json" }
import { until } from "../../test/helpers/until.mjs"

export { seed, until }

/** @typedef {"chromium" | "firefox" | "webkit"} Engine */
/** @typedef {import("playwright").Page} Page */
/** @typedef {import("playwright").Frame} Frame */
/** @typedef {import("playwright").BrowserContext} Context */
/** @typedef {{ server: string, shops: { a: string, b: string }, selfSigned?: boolean }} Base selfSigned: 로컬 HTTPS 앞단(자체 서명 — 인증서 오류를 받아 넘김) */

export const ENGINES = /** @type {const} */ (["chromium", "firefox", "webkit"])

/** @param {Engine} engine */
export const launchEngine = (engine) =>
  pw[engine].launch({ headless: true, timeout: 60_000 })

/**
 * 맥락 — 한국어 · 서울 시각 · 1280×800(점검이 바꿀 때만 다름)
 * @param {import("playwright").Browser} browser @param {import("playwright").BrowserContextOptions} [o]
 */
export const newContext = (browser, o = {}) =>
  browser.newContext({
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    viewport: { width: 1280, height: 800 },
    ...o,
  })

/** 새 쪽 — Playwright 쪽을 여는 곳은 여기 하나(시험 위생 ④ — Puppeteer는 test/e2e/browser.mjs 하나) @param {Context} ctx */
export const openPage = (ctx) => ctx.newPage()

/**
 * 쪽을 지켜봄 — 콘솔 오류 · 쪽 오류 · 5xx · 실패한 요청(떠나며 끊은 것 뺌)
 * @param {Page} page @param {RegExp} [allow] 이 쪽에서 나야 맞는 콘솔 오류
 */
export function watch(page, allow) {
  /** @type {string[]} */
  const bad = []
  page.on("console", (m) => {
    const t = m.text()
    if (m.type() !== "error" || /Failed to load resource/.test(t)) return
    if (allow?.test(t)) return
    bad.push(`콘솔 오류: ${t.slice(0, 140)}`)
  })
  page.on("pageerror", (e) => bad.push(`쪽 오류: ${String(e).slice(0, 140)}`))
  page.on("response", (r) => {
    if (r.status() >= 500)
      bad.push(`${r.status()} ${new URL(r.url()).pathname}`)
  })
  return bad
}

/** 데모 계정 로그인 → 인박스 목록 @param {Page} page @param {Base} base @param {"a" | "b"} t */
export async function login(page, base, t) {
  await page.goto(`${base.server}/login`)
  const btn = page.locator(`button[data-account="${seed.agents[t].account}"]`)
  await btn.click({ timeout: 30_000 })
  await page.locator("a.s-item").first().waitFor({ timeout: 30_000 })
}

/** 공용 로그인 상태로 연 맥락 → 인박스 목록(로그인 요청을 보내지 않음 — 서버 로그인 빈도 한도 · 2026-12-26 Firefox 10 429) @param {Page} page @param {Base} base */
export async function enter(page, base) {
  await page.goto(`${base.server}/inbox`)
  await page.locator("a.s-item").first().waitFor({ timeout: 30_000 })
}

/**
 * 엔진마다 한 번 로그인해 상태를 저장 — 로그인한 인박스만 필요한 점검은 이 상태로 시작(Playwright 공식 「Authentication — reuse signed-in state」)
 * @param {import("playwright").Browser} browser @param {Base} base
 * @returns {Promise<Awaited<ReturnType<Context["storageState"]>>>}
 */
export async function authState(browser, base) {
  const ctx = await newContext(browser, {
    ...(base.selfSigned ? { ignoreHTTPSErrors: true } : {}),
  })
  try {
    await login(await openPage(ctx), base, "a")
    return await ctx.storageState()
  } finally {
    await ctx.close().catch(() => {})
  }
}

/** 로그인 빈도 한도(서버 LOGIN_LIMIT — 같은 IP 1분)의 절반 — 점검 도구가 넘으면 결함(한도에 걸려 점검이 멈추기 전에 알림) */
export const LOGIN_BUDGET = 10

/** 어느 1분 창 안의 로그인 요청 최대 수 @param {number[]} times ms */
export function loginBurst(times) {
  const t = [...times].sort((a, b) => a - b)
  let most = 0
  for (let i = 0, j = 0; i < t.length; i++) {
    while (t[i] - t[j] >= 60_000) j++
    most = Math.max(most, i - j + 1)
  }
  return most
}

/** 위젯 틀(쇼핑몰 쪽 안 iframe) @param {Page} page */
export async function widgetFrame(page) {
  return until(
    async () => {
      const f = page.frames().find((x) => /\/w\/w_/.test(x.url()))
      return f && (await f.$(".a-launch:not([disabled])").catch(() => null))
        ? f
        : null
    },
    { what: "위젯 준비", timeoutMs: 30_000 },
  )
}

/** 쇼핑몰 쪽 → 위젯을 엶 @param {Page} page @param {string} shopUrl */
export async function openWidget(page, shopUrl) {
  await page.goto(`${shopUrl}/`)
  const f = await widgetFrame(page)
  await f.click(".a-launch")
  await f.waitForSelector(".a-widget[data-state='open']", { timeout: 10_000 })
  return f
}

/** 말풍선 중 이 글 수(보내는 중 뺌) @param {Page | Frame} p @param {string} text */
export const bubbles = (p, text) =>
  p.$$eval(
    ".a-msgs .s-msg:not([data-pending]) .s-bub",
    (es, x) =>
      es.filter((e) => /** @type {HTMLElement} */ (e).innerText.trim() === x)
        .length,
    text,
  )

/** 쪽의 가로 넘침(px — 0이면 가로 스크롤 없음) @param {Page | Frame} p */
export const hOverflow = (p) =>
  p.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  )

/**
 * 지금 초점 — 무엇 · 초점 표시가 보이는지(outline 또는 box-shadow — 테마 초점 고리)
 * @param {Page | Frame} p
 */
export const focused = (p) =>
  p.evaluate(() => {
    const el = /** @type {HTMLElement | null} */ (document.activeElement)
    if (!el || el === document.body) return null
    const cs = getComputedStyle(el)
    const ring =
      (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) ||
      cs.boxShadow !== "none"
    return {
      tag: el.tagName.toLowerCase(),
      label: (
        el.getAttribute("aria-label") ??
        el.innerText ??
        el.getAttribute("placeholder") ??
        ""
      )
        .trim()
        .slice(0, 30),
      ring,
    }
  })

/** 그림(사람 눈 판정 몫) @param {Page} page @param {string} dir @param {string} name */
export async function shot(page, dir, name) {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${name}.png`)
  await page.screenshot({ path: file, fullPage: false })
  return file
}

/** 한 줄 오류 @param {unknown} e */
export const short = (e) =>
  String(/** @type {Error} */ (e)?.message ?? e)
    .split("\n")[0]
    .slice(0, 200)
