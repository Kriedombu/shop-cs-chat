// 재현 장면(scripts/repro/scenario.mjs)의 공용 도구 — 이 파일이 놓인 트리(옛 꼴 worktree 또는 지금 코드)의 서버 · 화면을 쓴다(순서 B9 · 결정 D-044 P1)
//   서버는 실제 프로세스(test/helpers/server.mjs — 임시 DB) · 화면은 Chrome(test/e2e/browser.mjs) · 데이터는 DB 파일을 읽기 전용으로 직접 쓴 SQL
//   포트 4318 — 서버 4310 · 쇼핑몰 4311 · 4312 · 견본 4319 · 시험 4320-4349와 겹치지 않음(결정 D-010 · D-040) · 쇼핑몰은 4316 · 4317
//   연결을 조용히 멈추는 장면(R-101)은 앞단(test/helpers/sleep-proxy.mjs)이 4318을 받고 실제 서버는 4315
import { randomBytes } from "node:crypto"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import seedData from "../../src/server/seed-data.json" with { type: "json" }
import { signatureHeader } from "../../src/server/webhook.js"
import { fontsReady, launch, openPage, visit } from "../../test/e2e/browser.mjs"
import { startServer } from "../../test/helpers/server.mjs"
import { startSleepProxy } from "../../test/helpers/sleep-proxy.mjs"
import { until } from "../../test/helpers/until.mjs"
import { visitorNew as newVisitor } from "../../test/helpers/visitor.mjs"

export const SCENE_PORT = 4318
export const SCENE_SHOP_PORTS = { a: 4316, b: 4317 }
export const SCENE_URL = `http://127.0.0.1:${SCENE_PORT}`
/** 앞단을 둔 장면의 실제 서버(앞단이 SCENE_PORT를 받음) */
export const SCENE_BACKEND_PORT = 4315

/**
 * 장면 하나의 기록 — 요약 줄 · 화면 파일
 * @param {{ name: string, which: "old" | "new", shots: string }} o
 */
export function createRecord(o) {
  const tag = o.which === "old" ? "옛꼴" : "지금"
  /** @type {string[]} */
  const summary = []
  /** @type {string[]} */
  const files = []
  mkdirSync(o.shots, { recursive: true })
  return {
    summary,
    files,
    /** 요약 한 줄(사람이 읽음) @param {string} s */
    note(s) {
      console.log(s)
      summary.push(s)
    },
    /**
     * 화면 한 장 — docs/repro/<사고>-<옛꼴|지금>-<무엇>.png
     * @param {import("puppeteer").Page} page @param {string} what @param {string} why
     */
    async shot(page, what, why) {
      // 뒤에 있는 쪽은 그리지 않아 찍기가 멈춤(쪽 둘을 쓰는 장면) — 앞으로 가져온 뒤 찍음
      await page.bringToFront()
      await fontsReady(page)
      const file = `${o.name}-${tag}-${what}.png`
      await page.screenshot({ path: join(o.shots, file), type: "png" })
      files.push(`docs/repro/${file} — ${why}`)
    },
  }
}

/** 웹훅 비밀(고객사 a × 채널) — 실행마다 무작위 */
export function sceneSecrets() {
  return {
    store: randomBytes(32).toString("base64url"),
    email: randomBytes(32).toString("base64url"),
  }
}

/**
 * 서버(실제 프로세스) — APP_ORIGIN은 4318 · 웹훅 비밀은 무작위
 * @param {{ env?: Record<string, string>, port?: number, stall?: boolean }} [o] stall이면 앞단 뒤에 띄움(연결을 조용히 멈추는 sc.stall · 잠재우고 깨우는 sc.px)
 */
export async function startScene(o = {}) {
  const port = o.port ?? SCENE_PORT
  const url = `http://127.0.0.1:${port}`
  const secrets = sceneSecrets()
  const env = {
    APP_ORIGIN: url,
    WEBHOOK_SECRET_A_STORE: secrets.store,
    WEBHOOK_SECRET_A_EMAIL: secrets.email,
    ...o.env,
  }
  if (o.stall) {
    // 앞단 뒤 실제 서버 — 잠재우지 않고(무요청 타이머 끔) 연결을 조용히 멈출 때만 씀
    const px = await startSleepProxy({
      port,
      backendPort: SCENE_BACKEND_PORT,
      env,
      idleMs: null,
      wakeDelayMs: 1500,
    })
    const b = /** @type {NonNullable<typeof px.backend>} */ (px.backend)
    // 잠든 뒤 깨어나면 실제 서버가 새것 — 로그 · DB는 지금 서버 것(px.backend)
    return {
      ...b,
      get lines() {
        return px.backend?.lines ?? b.lines
      },
      get dbPath() {
        return px.backend?.dbPath ?? b.dbPath
      },
      url,
      secrets,
      stop: () => px.stop(),
      stall: px.stall,
      px,
    }
  }
  const s = await startServer({ port, env })
  await s.waitEvent("boot.api_open")
  return { ...s, url, secrets, stall: undefined, px: undefined }
}

/** @typedef {Awaited<ReturnType<typeof startScene>>} Scene */

/**
 * 서명한 웹훅 하나(고객사 a)
 * @param {Scene} sc @param {"store" | "email"} channel @param {string} raw 보낼 바이트
 */
export async function sendHook(sc, channel, raw) {
  const r = await fetch(`${sc.url}/hooks/${channel}/${seedData.hooks.a}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-signature": signatureHeader(
        Buffer.from(sc.secrets[channel], "utf8"),
        Math.floor(Date.now() / 1000),
        raw,
      ),
    },
    body: raw,
  })
  return {
    status: r.status,
    text: await r.text(),
    replay: r.headers.get("x-webhook-replay"),
  }
}

/**
 * DB 파일을 읽기 전용으로 열어 쿼리 하나(서버를 띄운 채)
 * @param {Scene} sc @param {string} sql @param {...(string | number | null)} params
 * @returns {Record<string, unknown>[]}
 */
export function query(sc, sql, ...params) {
  const db = new DatabaseSync(sc.dbPath, { readOnly: true })
  try {
    return /** @type {any[]} */ (db.prepare(sql).all(...params))
  } finally {
    db.close()
  }
}

/** 서버 로그에서 그 사건 줄 @param {Scene} sc @param {string} event */
export const logLines = (sc, event) => sc.lines.filter((l) => l.event === event)

/** 로그 한 줄을 요약용으로(추적 칸 · detail) @param {Record<string, unknown>} l */
export function logLine(l) {
  const keep = Object.entries(l).filter(
    ([k, v]) => v !== null && !["t", "level", "msg", "generation"].includes(k),
  )
  return JSON.stringify(Object.fromEntries(keep))
}

/**
 * 보이는 요소가 있는지 — 옮겨 가는 동안(실행 맥락이 바뀜) 던지는 오류는 「아직 없음」으로(test/e2e의 shown과 같음)
 * @param {import("puppeteer").Page} page @param {string} sel
 */
export const present = (page, sel) =>
  page
    .$eval(sel, (e) => {
      const r = e.getBoundingClientRect()
      return r.width > 0 && r.height > 0
    })
    .catch(() => false)

/** Chrome · 상담원 로그인한 쪽 @param {Scene} sc */
export async function agentPage(sc) {
  const browser = await launch()
  const page = await openPage(browser)
  await visit(page, `${sc.url}/login`)
  await until(() => present(page, 'button[data-account="agent-a"]'), {
    what: "로그인 단추",
  })
  await fontsReady(page)
  await page.click('button[data-account="agent-a"]')
  await until(() => present(page, "a.s-item"), { what: "목록 줄" })
  return { browser, page }
}

// ───── 쪽 밖의 사람(손님 · 다른 탭의 상담원) ─────

/** @param {Scene} sc @param {string} path @param {unknown} body @param {Record<string, string>} [headers] */
export const post = (sc, path, body, headers = {}) =>
  fetch(`${sc.url}${path}`, {
    method: "POST",
    headers: { origin: sc.url, "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  })

/** 손님이 위젯으로 새 문의 @param {Scene} sc @param {string} body */
export const visitorNew = (sc, body) => newVisitor(sc.url, body)

/** 손님 글 @param {Scene} sc @param {{ conversationId: string, token: string }} v @param {string} body */
export async function visitorSay(sc, v, body) {
  const r = await post(
    sc,
    `/api/w/conversations/${v.conversationId}/messages`,
    { body, clientId: crypto.randomUUID() },
    { authorization: `Bearer ${v.token}` },
  )
  if (r.status !== 201) throw new Error(`손님 글 ${r.status}`)
}

/** 다른 탭의 상담원 세션 @type {WeakMap<Scene, string>} */
const others = new WeakMap()
/** @param {Scene} sc */
async function otherCookie(sc) {
  const had = others.get(sc)
  if (had) return had
  const r = await post(sc, "/api/session", { account: "agent-a" })
  if (r.status !== 200) throw new Error(`다른 탭 로그인 ${r.status}`)
  const c = (r.headers.get("set-cookie") ?? "").split(";")[0] ?? ""
  others.set(sc, c)
  return c
}

/** 다른 탭에서 상태 바꿈 @param {Scene} sc @param {string} id @param {string} status */
export async function otherStatus(sc, id, status) {
  const r = await post(
    sc,
    `/api/inbox/conversations/${id}/status`,
    { status },
    { cookie: await otherCookie(sc) },
  )
  if (r.status !== 200) throw new Error(`다른 탭 상태 ${r.status}`)
}

/** 다른 탭에서 답장 @param {Scene} sc @param {string} id @param {string} body */
export async function otherReply(sc, id, body) {
  const r = await post(
    sc,
    `/api/inbox/conversations/${id}/messages`,
    { body, clientId: crypto.randomUUID() },
    { cookie: await otherCookie(sc) },
  )
  if (r.status !== 201) throw new Error(`다른 탭 답장 ${r.status}`)
}

// ───── 화면 세기 ─────

/** 인박스 목록 줄 ID(위부터) @param {import("puppeteer").Page} page */
export const rowIds = (page) =>
  page.$$eval("#a-list a.s-item", (a) =>
    a.map((x) => /** @type {HTMLElement} */ (x).dataset.id ?? ""),
  )

/** 인박스 메시지 줄에서 이 글인 말풍선 수 @param {import("puppeteer").Page} page @param {string} body */
export const bubbles = (page, body) =>
  page.$$eval(
    ".a-msgs .s-bub",
    (b, t) => b.filter((x) => x.textContent === t).length,
    body,
  )

/**
 * 한도 안에 조건이 서는지(서지 않으면 false — 옛 꼴에서는 서지 않는 것이 사고)
 * @param {() => Promise<unknown> | unknown} cond @param {number} timeoutMs @param {string} what
 */
export async function within(cond, timeoutMs, what) {
  try {
    await until(cond, { what, timeoutMs })
    return true
  } catch {
    return false
  }
}

/**
 * 장면 정리(시험 위생 ⑮) — 단계마다 한도를 두고, 실패하거나 한도를 넘으면 요약에 한 줄 남기고 다음 단계로(던지지 않음)
 *   까닭(H-10 2차 R-106): 정리의 `await ctx.close()`가 과부하에 CDP 시간 초과로 던져, 이미 본 판정(사고가 남)이 버려졌다 —
 *   finally에서 던진 오류는 try의 return을 덮는다. 남은 Chrome은 scenario.mjs가 끝나며 함께 끝남(파이프로 붙음 — 시험 위생 ④)
 * @param {{ note: (s: string) => void }} rec @param {[string, () => unknown][]} steps @param {number} [limitMs]
 */
export async function cleanup(rec, steps, limitMs = 20_000) {
  for (const [what, step] of steps) {
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer
    const over = new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`${limitMs / 1000}초 안에 끝나지 않음`)),
        limitMs,
      )
    })
    try {
      await Promise.race([Promise.resolve().then(step), over])
    } catch (e) {
      rec.note(
        `정리: ${what} — ${e instanceof Error ? e.message.split("\n")[0] : String(e)}(판정에는 넣지 않음)`,
      )
    } finally {
      clearTimeout(timer)
    }
  }
}

// ───── 쇼핑몰 쪽 위젯 · 인박스 연결 띠 ─────

/**
 * 쇼핑몰 쪽(새 쪽)의 위젯을 엶 — 누르기 자리 맞춤은 위젯 시험의 일 · 장면은 단추를 DOM으로 누름
 * @param {import("puppeteer").Browser} browser @param {string} shopUrl
 */
export async function shopWidget(browser, shopUrl) {
  const page = await openPage(browser)
  await visit(page, `${shopUrl}/`)
  const f = await until(
    async () => {
      const el = await page.$("iframe")
      const fr = await el?.contentFrame()
      return fr && (await fr.$(".a-launch:not([disabled])").catch(() => null))
        ? fr
        : null
    },
    { what: "위젯 준비" },
  )
  await f.evaluate(() =>
    /** @type {HTMLElement} */ (document.querySelector(".a-launch")).click(),
  )
  await until(() => f.$(".a-widget[data-state='open']"), { what: "위젯 열림" })
  /** 위젯 말풍선 중 이 글 수 @param {string} t */
  const count = (t) =>
    f.$$eval(
      ".a-msgs .s-msg:not([data-pending]) .s-bub",
      (es, x) =>
        es.filter((e) => /** @type {HTMLElement} */ (e).innerText.trim() === x)
          .length,
      t,
    )
  return {
    page,
    f,
    count,
    /** 입력 칸에 쓰고 Enter → 서버 메시지로 붙을 때까지 @param {string} t */
    async send(t) {
      await f.focus("textarea")
      await f.type("textarea", t)
      await page.keyboard.press("Enter")
      await until(async () => (await count(t)) >= 1, { what: t })
    },
    /** 위젯 저장소의 토큰 · 대화(visitorSay에 그대로) */
    auth: () =>
      /** @type {Promise<{ token: string, conversationId: string }>} */ (
        until(
          () =>
            f.evaluate(
              (k) => JSON.parse(localStorage.getItem(k) ?? "null"),
              `scs:${seedData.widgets.a}`,
            ),
          { what: "위젯 토큰" },
        )
      ),
    /** 창 글(연결 띠 포함) */
    winText: () =>
      f.$eval(".a-win", (e) => /** @type {HTMLElement} */ (e).innerText),
  }
}

/** 인박스 연결 띠의 상태(화면 명세 — .w-top > .s-banner data-phase · 없으면 null) @param {import("puppeteer").Page} page */
export const inboxBand = (page) =>
  page
    .$eval(
      ".w-top > .s-banner",
      (e) => /** @type {HTMLElement} */ (e).dataset.phase ?? "",
    )
    .catch(() => null)

export { seedData, until, visit }
