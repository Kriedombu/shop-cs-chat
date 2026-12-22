// 태그 push 문턱(장부 C-036 · 결정 D-018) — 임시 레포에 실제 훅을 걸고 태그를 push해 본다
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, it } from "node:test"
import { RECORD, passed } from "../../scripts/tag-gate.mjs"

const ROOT = join(import.meta.dirname, "../..")
/** @type {string} */ let dir
/** @type {string} */ let bare
/** @type {string} */ let list

function cleanEnv() {
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env }
  for (const k of Object.keys(env))
    if (k === "GUARD_WORDS" || k.startsWith("GIT_")) delete env[k]
  return env
}
/** @param {string[]} args */
function run(args) {
  const r = spawnSync("git", args, {
    cwd: dir,
    encoding: "utf8",
    env: cleanEnv(),
  })
  return { code: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") }
}
/** @param {string} path @param {string} text @param {string} msg */
function commit(path, text, msg) {
  mkdirSync(join(dir, path, ".."), { recursive: true })
  writeFileSync(join(dir, path), text)
  run(["add", "-A"])
  return run(["commit", "-q", "-m", msg])
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tag-gate-"))
  list = join(mkdtempSync(join(tmpdir(), "tag-gate-list-")), "words.txt")
  writeFileSync(list, "zqxfakeword\n")
  for (const f of ["scripts/guard.mjs", "scripts/tag-gate.mjs"])
    cpSync(join(ROOT, f), join(dir, f))
  cpSync(join(ROOT, ".githooks"), join(dir, ".githooks"), { recursive: true })
  run(["init", "-q", "-b", "main"])
  run(["config", "user.name", "tester"])
  run(["config", "user.email", "tester@example.com"])
  run(["config", "core.hooksPath", ".githooks"])
  run(["config", "guard.listPath", list])
  run(["add", "-A"])
  run(["commit", "-q", "-m", "시작"])
  bare = mkdtempSync(join(tmpdir(), "tag-gate-remote-"))
  spawnSync("git", ["init", "-q", "--bare", bare], { env: cleanEnv() })
  run(["remote", "add", "origin", bare])
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  rmSync(bare, { recursive: true, force: true })
  rmSync(join(list, ".."), { recursive: true, force: true })
})

describe("태그 push 문턱", () => {
  it("검증 기록이 없으면 태그 push 거절 · 브랜치 push는 그대로", () => {
    assert.equal(run(["push", "-q", "origin", "main"]).code, 0)
    run(["tag", "v0.1.0"])
    const r = run(["push", "-q", "origin", "v0.1.0"])
    assert.notEqual(r.code, 0)
    assert.ok(r.out.includes("태그 push 거절"), r.out)
    assert.ok(r.out.includes("이 그 커밋에 없음"), r.out)
  })

  it("기록이 「판정: 실패」면 거절 · 「판정: 통과」면 통과(주석 태그도)", () => {
    commit(RECORD, "# 검증 기록\n\n판정: 실패 — 시나리오 2 안 됨\n", "기록")
    run(["tag", "-a", "v0.1.0", "-m", "판"])
    const bad = run(["push", "-q", "origin", "v0.1.0"])
    assert.notEqual(bad.code, 0)
    assert.ok(bad.out.includes("「판정: 통과」 줄이 없음"), bad.out)

    commit(RECORD, "# 검증 기록\n\n판정: 통과 — 시나리오 모두\n", "기록 고침")
    run(["tag", "-a", "v0.1.1", "-m", "판"])
    const ok = run(["push", "-q", "origin", "v0.1.1"])
    assert.equal(ok.code, 0, ok.out)
  })

  it("판정 줄 견본", () => {
    assert.equal(passed("판정: 통과"), true)
    assert.equal(passed("  판정: 통과 — 2026-12-30"), true)
    assert.equal(passed("판정: 통과함"), false)
    assert.equal(passed("판정: 실패"), false)
    assert.equal(passed("메모: 판정: 통과 예정"), false)
  })
})
