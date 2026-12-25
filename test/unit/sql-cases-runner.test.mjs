// 실행기 pnpm sql:cases(scripts/sql-cases.sh — 순서 B9 · 결정 D-044 P6) 위반 주입
//   시작 전 확인 실패 → 「중단」 · 서버를 띄우지 않음 / 몸이 0 → 「통과」 · 쿼리 결과가 요약에 / 몸이 1 → 「실패」 · 틀린 줄이 요약에 /
//   남은 일을 못 쓰게 하는 실패(포트) → 「중단」 · 작업 트리 지문 · 판정이 맨 위 · 끝 알림 한 번
// 가짜 node를 PATH 앞에 — 실제 요약을 덮지 않게 SQL_CASES_OUT_DIR · 알림이 가지 않게 HOME을 임시 폴더로(가짜 notify-done.sh가 부른 수를 셈)
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, describe, it } from "node:test"
import { cleanEnv } from "../helpers/env.mjs"

const ROOT = join(import.meta.dirname, "../..")
const TMP = mkdtempSync(join(tmpdir(), "sql-cases-runner-"))
after(() => rmSync(TMP, { recursive: true, force: true }))

/** @param {string} file */
const readOr = (file) => {
  try {
    return readFileSync(file, "utf8")
  } catch {
    return ""
  }
}

/**
 * 가짜 node — 첫 인자가 preflight면 preflight 본문 · sql-cases.mjs면 body 본문(SQL_CASES_OUT에 쓸 수 있음)
 * @param {{ preflight?: string, body?: string }} fake
 */
function run(fake) {
  const out = mkdtempSync(join(TMP, "out-"))
  const bin = join(out, "bin")
  mkdirSync(bin)
  writeFileSync(
    join(bin, "node"),
    [
      "#!/bin/sh",
      `echo "$*" >> "${out}/node-args"`,
      'case "$1" in',
      `  scripts/lib/preflight.mjs) ${fake.preflight ?? "exit 0"} ;;`,
      `  scripts/sql-cases.mjs) ${fake.body ?? "exit 0"} ;;`,
      "esac",
      "",
    ].join("\n"),
  )
  chmodSync(join(bin, "node"), 0o755)
  const hooks = join(out, ".claude/hooks")
  mkdirSync(hooks, { recursive: true })
  writeFileSync(
    join(hooks, "notify-done.sh"),
    `#!/bin/sh\necho "$1 $2" >> "${out}/notified"\n`,
  )
  chmodSync(join(hooks, "notify-done.sh"), 0o755)
  const r = spawnSync("bash", ["scripts/sql-cases.sh"], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 60_000,
    env: cleanEnv({
      PATH: `${bin}:${process.env.PATH}`,
      SQL_CASES_OUT_DIR: out,
      HOME: out,
    }),
  })
  return {
    r,
    sum: readOr(join(out, "sql-cases.txt")),
    args: readOr(join(out, "node-args")),
    notified: readOr(join(out, "notified")).split("\n").filter(Boolean),
  }
}

describe("T-116 T-117 T-118 사람 실행기 sql:cases", () => {
  it("시작 전 확인 실패 → 「판정: 중단」 · 서버를 띄우지 않음 · 알림 한 번", () => {
    const x = run({ preflight: 'echo "포트 4348 쓰는 중"; exit 1' })
    assert.equal(x.r.status, 1)
    assert.match(x.sum.split("\n")[0] ?? "", /^판정: 중단 — 시작 전 확인/)
    assert.match(x.sum, /포트 4348 쓰는 중/)
    assert.ok(!x.args.includes("scripts/sql-cases.mjs"), "몸을 돌리지 않음")
    assert.equal(x.notified.length, 1)
  })

  it("몸이 0 → 「판정: 통과」 · 쿼리 결과가 요약에 · 지문 · 알림 한 번", () => {
    const x = run({
      body: 'echo "쿼리 13 · 맞음 13 · 틀림 0"; printf "## ✓ a.sql · q — 0줄\\n" > "$SQL_CASES_OUT"; exit 0',
    })
    assert.equal(x.r.status, 0)
    const lines = x.sum.split("\n")
    assert.match(lines[0] ?? "", /^판정: 통과/)
    assert.match(lines[1] ?? "", /트리 [0-9a-f]{12}/)
    assert.match(x.sum, /✓ SQL 사례 \d+초 · 쿼리 13 · 맞음 13/)
    assert.match(x.sum, /## ✓ a\.sql · q — 0줄/)
    assert.equal(x.notified.length, 1)
  })

  it("몸이 1 → 「판정: 실패」 · 틀린 쿼리 줄이 요약에", () => {
    const x = run({
      body: 'echo "✗ webhook-state.sql version-matches-applied — 1줄(기대 0줄)"; exit 1',
    })
    assert.equal(x.r.status, 1)
    assert.match(x.sum.split("\n")[0] ?? "", /^판정: 실패/)
    assert.match(x.sum, /version-matches-applied — 1줄/)
    assert.equal(x.notified.length, 1)
  })

  it("남은 일을 못 쓰게 하는 실패(포트) → 「판정: 중단 — SQL 사례」", () => {
    const x = run({
      body: 'echo "Error: listen EADDRINUSE: address already in use 127.0.0.1:4348"; exit 1',
    })
    assert.equal(x.r.status, 1)
    assert.match(x.sum.split("\n")[0] ?? "", /^판정: 중단 — SQL 사례/)
    assert.match(x.sum, /EADDRINUSE/)
    assert.equal(x.notified.length, 1)
  })
})
