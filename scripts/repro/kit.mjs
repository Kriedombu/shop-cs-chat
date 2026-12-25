// 재현 장면(scripts/repro/scenario.mjs)의 공용 도구 — 이 파일이 놓인 트리(옛 꼴 worktree 또는 지금 코드)의 서버 · 화면을 쓴다(순서 B9 · 결정 D-044 P1)
//   서버는 실제 프로세스(test/helpers/server.mjs — 임시 DB) · 화면은 Chrome(test/e2e/browser.mjs) · 데이터는 DB 파일을 읽기 전용으로 직접 쓴 SQL
//   포트 4318 — 서버 4310 · 쇼핑몰 4311 · 4312 · 견본 4319 · 시험 4320-4349와 겹치지 않음(결정 D-010 · D-040) · 쇼핑몰은 4316 · 4317
import { randomBytes } from "node:crypto"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import seedData from "../../src/server/seed-data.json" with { type: "json" }
import { signatureHeader } from "../../src/server/webhook.js"
import { fontsReady, launch, openPage, visit } from "../../test/e2e/browser.mjs"
import { startServer } from "../../test/helpers/server.mjs"
import { until } from "../../test/helpers/until.mjs"

export const SCENE_PORT = 4318
export const SCENE_SHOP_PORTS = { a: 4316, b: 4317 }
export const SCENE_URL = `http://127.0.0.1:${SCENE_PORT}`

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
 * @param {{ env?: Record<string, string>, port?: number }} [o]
 */
export async function startScene(o = {}) {
  const port = o.port ?? SCENE_PORT
  const url = `http://127.0.0.1:${port}`
  const secrets = sceneSecrets()
  const s = await startServer({
    port,
    env: {
      APP_ORIGIN: url,
      WEBHOOK_SECRET_A_STORE: secrets.store,
      WEBHOOK_SECRET_A_EMAIL: secrets.email,
      ...o.env,
    },
  })
  await s.waitEvent("boot.api_open")
  return { ...s, url, secrets }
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

export { seedData, until, visit }
