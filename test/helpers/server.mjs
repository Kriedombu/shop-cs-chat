// 시험이 서버 프로세스(src/server/main.js)를 띄우는 곳 — 여기 하나(시험 위생 ①: 띄우기 전에 포트가 비었는지)
// 시험 포트는 4320-4349(결정 D-010 · D-040). 서버 로그(JSON 한 줄씩)를 모아 event로 기다린다
// 띄운 서버는 모두 기억해 두고 파일 끝(after)에 남은 것을 끈다 — 시험이 시간 한도로 끊기면 그 시험의 finally가 돌지 않기 때문(위반 주입 때 드러남)
import { spawn } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after } from "node:test"
import { assertPortFree } from "../../scripts/lib/port-free.mjs"
import { stopProc } from "../../scripts/lib/stop-proc.mjs"
import { exitOf, until } from "./until.mjs"

const ROOT = join(import.meta.dirname, "../..")
/** 물려받지 않는 AI 환경 변수 */
export const AI_ENV = /** @type {const} */ ([
  "AI_MODE",
  "AI_TIMEOUT_MS",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "ANTHROPIC_BASE_URL",
])

/** 서버 로그 한 줄(README N63 — 추적 칸 · 그 밖은 detail) @typedef {{ event: string, msg: string, detail: Record<string, any> | null, [k: string]: unknown }} LogLine */

/** @type {Set<() => Promise<void>>} */
const live = new Set()
after(async () => {
  for (const stop of live) await stop()
})

/**
 * @param {{ port: number, env?: Record<string, string> }} o
 */
export async function startServer({ port, env = {} }) {
  await assertPortFree(port)
  const dir = mkdtempSync(join(tmpdir(), "scs-server-"))
  const dbPath = join(dir, "db.sqlite")
  // 셸에 AI_MODE · 키가 있어도 시험이 실제 호출을 하지 않게 — 시험이 env로 준 값만(README N38 · 결정 D-038)
  const inherited = { ...process.env }
  for (const k of AI_ENV) delete inherited[k]
  const proc = spawn(process.execPath, ["src/server/main.js"], {
    cwd: ROOT,
    env: {
      ...inherited,
      PORT: String(port),
      HOST: "127.0.0.1",
      SCS_DB_PATH: dbPath,
      ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  })
  /** @type {LogLine[]} */
  const lines = []
  let rest = ""
  let stderr = ""
  proc.stdout.setEncoding("utf8")
  proc.stdout.on("data", (/** @type {string} */ d) => {
    rest += d
    const parts = rest.split("\n")
    rest = parts.pop() ?? ""
    for (const p of parts) if (p.trim()) lines.push(JSON.parse(p))
  })
  proc.stderr.on("data", (d) => (stderr += d))
  const events = () => lines.map((l) => l.event)
  const stop = async () => {
    live.delete(stop)
    await stopProc(proc)
    rmSync(dir, { recursive: true, force: true })
  }
  live.add(stop)
  return {
    proc,
    url: `http://127.0.0.1:${port}`,
    /** DB 파일(재현 장면이 읽기 전용으로 엶 — env로 SCS_DB_PATH를 주면 그 값이 쓰임) */
    dbPath: env.SCS_DB_PATH ?? dbPath,
    lines,
    events,
    stderr: () => stderr,
    /** 서버가 스스로 끝나기를 한도 안에서 기다림(종료 코드) */
    waitExit: () => exitOf(proc, { what: "서버 프로세스 끝남" }),
    /** @param {string} name */
    waitEvent: (name) =>
      until(() => events().includes(name), {
        what: `서버 로그 ${name}`,
      }),
    stop,
  }
}
