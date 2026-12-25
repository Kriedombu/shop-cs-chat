// 배포 실행기 공용 — 요약 줄 · git · Render 서비스 · /healthz 기다리기(결정 D-045 K5)
//   요약 줄은 say로만 — 가린 뒤(mask) 화면과 DEPLOY_OUT(실행기 요약에 붙는 자세한 줄)에 함께 씀
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { findService } from "./judge.mjs"
import { failLine, mask, parseJson, sh } from "./sh.mjs"
import { RENDER } from "./target.mjs"

export const ROOT = join(import.meta.dirname, "../..")
/** 실행기 사이에 넘기는 기록(.test-tmp — git 밖) */
export const STATE = {
  before: join(ROOT, ".test-tmp/deploy-before.json"),
  prod: join(ROOT, ".test-tmp/deploy-state.json"),
}

/** 요약 한 줄(✓ · ✗ · · ) — 화면과 DEPLOY_OUT에 @param {string} line */
export function say(line) {
  const m = mask(line)
  console.log(m)
  if (process.env.DEPLOY_OUT) appendFileSync(process.env.DEPLOY_OUT, `${m}\n`)
}

/** 문제 줄을 내고 그 수를 돌려줌 @param {string} what @param {string[]} problems */
export function report(what, problems) {
  if (!problems.length) say(`✓ ${what}`)
  for (const p of problems) say(`✗ ${what} — ${p}`)
  return problems.length
}

/** @param {string} file @param {unknown} v */
export function writeState(file, v) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(v, null, 2)}\n`)
}

/** @param {string} file @returns {any} */
export function readState(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"))
  } catch {
    return null
  }
}

/** 지금 HEAD(40자) */
export const head = () =>
  sh("git", ["rev-parse", "HEAD"], { cwd: ROOT }).out.trim()

/** @param {number} ms */
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Render 서비스(이름으로) — 목록을 못 읽으면 던짐(로그인 · 작업 공간)
 * @returns {import("./judge.mjs").RenderService | null}
 */
export function renderService() {
  const r = sh("render", ["services", "-o", "json"], { timeoutMs: 60_000 })
  if (r.code !== 0) throw new Error(failLine("render services", r))
  return findService(parseJson(r.out), RENDER.name)
}

/**
 * /healthz 한 번(한도 15초 · 잠든 서버를 깨우는 첫 요청은 오래 걸릴 수 있어 부르는 쪽이 되풀이)
 * @param {string} server @returns {Promise<{ status: number, body: any }>}
 */
export async function health(server) {
  try {
    const res = await fetch(`${server}/healthz`, {
      signal: AbortSignal.timeout(15_000),
      headers: { "cache-control": "no-cache" },
    })
    let body = null
    try {
      body = await res.json()
    } catch {
      // Render 앞단의 글 응답(잠듦 · 없는 서비스)
    }
    return { status: res.status, body }
  } catch (e) {
    return {
      status: 0,
      body: { error: String(/** @type {Error} */ (e).message) },
    }
  }
}

/**
 * 조건이 설 때까지 /healthz를 다시 봄 — 한도를 넘기면 마지막 응답과 함께 null
 * @param {string} server @param {(h: { status: number, body: any }) => boolean} ok @param {{ timeoutMs: number, everyMs?: number, what: string }} o
 */
export async function waitHealth(server, ok, o) {
  const t0 = Date.now()
  let last = await health(server)
  let shown = 0
  while (!ok(last)) {
    if (Date.now() - t0 > o.timeoutMs)
      return { ok: false, last, ms: Date.now() - t0 }
    // 30초마다 한 줄 — 사람이 멈춘 줄 알지 않게(요약에는 넣지 않음)
    if (Date.now() - shown > 30_000) {
      console.log(
        `… ${o.what} 기다리는 중 ${Math.round((Date.now() - t0) / 1000)}초 — /healthz ${last.status} ${last.body?.state ?? ""}`,
      )
      shown = Date.now()
    }
    await sleep(o.everyMs ?? 5_000)
    last = await health(server)
  }
  return { ok: true, last, ms: Date.now() - t0 }
}
