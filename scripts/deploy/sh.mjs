// 배포 실행기가 바깥 명령(render · vercel · docker · gh · git)을 부르는 곳 — 여기 하나(결정 D-045 K5)
//   출력은 요약 · 기록에 넣기 전에 가림(mask): 메일 주소(Render whoami 등) · Render API 토큰 꼴(rnd_…)
//   명령마다 한도(timeoutMs)를 둔다 — 한도를 넘기면 code 124 · timedOut
import { spawnSync } from "node:child_process"

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g
const TOKEN = /\brnd_[A-Za-z0-9]{8,}/g

/** 요약 · 기록에 넣을 글 — 메일 · 토큰 꼴을 가림 @param {string} s */
export const mask = (s) => s.replace(EMAIL, "<메일>").replace(TOKEN, "<토큰>")

/**
 * @typedef {{ code: number, out: string, err: string, timedOut: boolean }} ShResult
 * @param {string} cmd @param {string[]} args
 * @param {{ timeoutMs?: number, env?: NodeJS.ProcessEnv, cwd?: string }} [o]
 * @returns {ShResult}
 */
export function sh(cmd, args, o = {}) {
  const r = spawnSync(cmd, args, {
    encoding: "utf8",
    timeout: o.timeoutMs ?? 120_000,
    env: o.env ?? process.env,
    cwd: o.cwd,
    maxBuffer: 64 * 1024 * 1024,
  })
  const timedOut =
    /** @type {NodeJS.ErrnoException | undefined} */ (r.error)?.code ===
    "ETIMEDOUT"
  return {
    code: timedOut ? 124 : (r.status ?? (r.error ? 127 : 1)),
    out: r.stdout ?? "",
    err: r.stderr ?? (r.error ? String(r.error.message) : ""),
    timedOut,
  }
}

/** 실패한 명령의 한 줄(가린 뒤 · 300자) @param {string} what @param {ShResult} r */
export const failLine = (what, r) =>
  `${what} — 종료 코드 ${r.code}${r.timedOut ? "(한도 넘음)" : ""}: ${mask(
    (r.err || r.out).trim().split("\n").slice(-3).join(" / "),
  ).slice(0, 300)}`

/** JSON 출력 읽기 — 앞에 안내 줄이 붙어도 첫 `[` · `{`부터 @param {string} out */
export function parseJson(out) {
  const i = out.search(/[[{]/)
  if (i < 0) throw new Error("JSON 출력이 없음")
  return JSON.parse(out.slice(i))
}
