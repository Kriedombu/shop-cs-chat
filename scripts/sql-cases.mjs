// 사람 실행기의 몸 — pnpm sql:cases(scripts/sql-cases.sh가 부름 · 원문 9번 「직접 쓴 SQL로 조회한 사례」 · T-116 – T-118 · 결정 D-044 P6)
//   실제 서버 프로세스(포트 4348 · 임시 DB 파일)를 띄워 장면(scripts/sql-cases/scenario.mjs)을 HTTP로 보낸 뒤,
//   서버를 띄운 채 DB 파일을 읽기 전용으로 열어 docs/sql/*.sql을 그대로 돌리고 결과를 SQL_CASES_OUT 파일에 적는다
//   사람은 이 파일을 읽고 쿼리 글 · 결과 줄 · 기대를 견준다(협업 요청 H-10). 종료 코드: 모두 맞으면 0 · 아니면 1
import { spawn } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { assertPortFree } from "./lib/port-free.mjs"
import { stopProc } from "./lib/stop-proc.mjs"
import {
  judge,
  runQueries,
  runScenario,
  scenarioSecrets,
  secretEnv,
} from "./sql-cases/scenario.mjs"

const ROOT = join(import.meta.dirname, "..")
export const SQL_CASES_PORT = 4348
const out =
  process.env.SQL_CASES_OUT ?? join(ROOT, ".test-tmp/sql-cases-detail.txt")
const url = `http://127.0.0.1:${SQL_CASES_PORT}`

await assertPortFree(SQL_CASES_PORT)
const dir = mkdtempSync(join(tmpdir(), "scs-sql-"))
const dbPath = join(dir, "db.sqlite")
const secrets = scenarioSecrets()
const env = { ...process.env }
for (const k of [
  "AI_MODE",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "ANTHROPIC_BASE_URL",
])
  delete env[k]
const proc = spawn(process.execPath, ["src/server/main.js"], {
  cwd: ROOT,
  env: {
    ...env,
    PORT: String(SQL_CASES_PORT),
    HOST: "127.0.0.1",
    APP_ORIGIN: url,
    SCS_DB_PATH: dbPath,
    ...secretEnv(secrets),
  },
  stdio: ["ignore", "ignore", "inherit"],
})
let code = 1
try {
  // 준비 끝(503이 아닌 첫 응답)까지 — 뜰 때 순서(D-008)
  const t0 = Date.now()
  for (;;) {
    const r = await fetch(`${url}/api/session`).catch(() => null)
    if (r && r.status !== 503) break
    if (Date.now() - t0 > 30000)
      throw new Error("서버가 30초 안에 준비되지 않음")
    await new Promise((res) => setTimeout(res, 200))
  }
  const sc = await runScenario(url, secrets)
  const results = runQueries(dbPath)
  const verdicts = judge(results, sc)
  const lines = [
    `장면: 위젯 대화 하나(같은 clientId 글 두 번 · 상담원 답장 같은 clientId 두 번) · 웹훅 이벤트 ${sc.events.length}줄(같은 이벤트 다시 · 함께 둘은 줄이 늘지 않음) · 남긴 충돌 ${sc.openReviews.length}`,
    "",
  ]
  for (const [i, r] of results.entries()) {
    const v = verdicts[i]
    lines.push(
      `## ${v?.ok ? "✓" : "✗"} ${r.file} · ${r.name} — ${v?.why}`,
      "",
      "```sql",
      r.sql,
      "```",
      "",
      `결과 ${r.rows.length}줄${r.rows.length ? ":" : ""}`,
      ...r.rows.slice(0, 40).map((x) => `- ${JSON.stringify(x)}`),
      ...(r.rows.length > 40 ? [`- … ${r.rows.length - 40}줄 더`] : []),
      "",
    )
  }
  writeFileSync(out, lines.join("\n"))
  const bad = verdicts.filter((v) => !v.ok)
  console.log(
    `쿼리 ${verdicts.length} · 맞음 ${verdicts.length - bad.length} · 틀림 ${bad.length}`,
  )
  for (const v of bad) console.log(`✗ ${v.file} ${v.name} — ${v.why}`)
  code = bad.length ? 1 : 0
} catch (e) {
  console.log(`✗ ${e instanceof Error ? e.message : String(e)}`)
} finally {
  await stopProc(proc)
  rmSync(dir, { recursive: true, force: true })
}
process.exit(code)
