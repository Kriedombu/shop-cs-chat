// 실행기 pnpm suggest:live(scripts/suggest-live.sh — 순서 B6 · 계획 3-E ④ · 결정 D-038 A13) 위반 주입
//   키 파일 없음 → 몇 초 안 「중단」 · 모델을 부르지 않음 · sk-ant- 가림 · 작업 트리 지문 · 끝 알림 한 번 · 키 파일은 경로로만 넘김(내용을 읽지 않음)
// 가짜 node를 PATH 앞에 — 실제 요약을 덮지 않게 SUGGEST_OUT_DIR · 알림이 가지 않게 HOME을 임시 폴더로(가짜 notify-done.sh가 부른 수를 셈)
import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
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
const TMP = mkdtempSync(join(tmpdir(), "suggest-live-test-"))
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
 * 실행기를 가짜 node로 돌림 — node가 받은 인자는 out/node-args에 · 알림은 out/notified에
 * @param {string} nodeBody 가짜 node 본문(sh) @param {{ keyFile?: string }} [o]
 */
function run(nodeBody, o = {}) {
  const out = mkdtempSync(join(TMP, "out-"))
  const bin = join(out, "bin")
  mkdirSync(bin)
  writeFileSync(
    join(bin, "node"),
    `#!/bin/sh\necho "$*" >> "${out}/node-args"\n${nodeBody}\n`,
  )
  chmodSync(join(bin, "node"), 0o755)
  const hooks = join(out, ".claude/hooks")
  mkdirSync(hooks, { recursive: true })
  writeFileSync(
    join(hooks, "notify-done.sh"),
    `#!/bin/sh\necho "$1 $2" >> "${out}/notified"\n`,
  )
  chmodSync(join(hooks, "notify-done.sh"), 0o755)
  const t = Date.now()
  const r = spawnSync("bash", ["scripts/suggest-live.sh"], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 60_000,
    env: cleanEnv({
      PATH: `${bin}:${process.env.PATH}`,
      SUGGEST_OUT_DIR: out,
      HOME: out,
      SCS_AI_ENV: o.keyFile ?? join(out, "없는-키-파일.env"),
    }),
  })
  return {
    r,
    ms: Date.now() - t,
    sum: readOr(join(out, "suggest-live.txt")),
    log: readOr(join(out, "suggest-live.log")),
    args: readOr(join(out, "node-args")),
    notified: readOr(join(out, "notified")).split("\n").filter(Boolean),
    out,
  }
}

/** 실행마다 무작위 가짜 키(실제 키 꼴 — 가림 확인용) */
const fakeKey = () => `sk-ant-fake${randomBytes(12).toString("hex")}`

/** 가짜 키 파일(시험이 만든 파일 — 실행기는 경로만 넘겨야 함) */
function keyFile() {
  const f = join(mkdtempSync(join(TMP, "key-")), "ai.env")
  const key = fakeKey()
  writeFileSync(f, `ANTHROPIC_API_KEY=${key}\n`)
  return { f, key }
}

describe("suggest-live.sh — 위반 주입(가짜 node)", () => {
  it("키 파일이 없으면 몇 초 안 「판정: 중단 — 시작 전 확인」 · 모델 시험을 돌리지 않음 · 지문 · 알림 한 번", () => {
    const { r, sum, ms, args, notified } = run("exit 0")
    assert.equal(r.status, 1)
    assert.match(sum.split("\n")[0], /^판정: 중단 — 시작 전 확인/)
    assert.ok(sum.includes("키 파일이 없습니다"))
    assert.equal(args.includes("--env-file"), false, "모델 시험이 돎")
    assert.match(sum, /트리 [0-9a-f]{12}/)
    assert.ok(ms < 15_000, `${ms}ms`)
    assert.equal(notified.length, 1)
    assert.match(notified[0], /^suggest:live /)
  })

  it("시험 실패 — 출력 · 자세히 파일에 섞인 sk-ant- 낱말을 요약 · 기록에서 가림 · 키 파일은 --env-file 경로로만 · 알림 한 번", () => {
    const { f, key } = keyFile()
    const leak = fakeKey()
    const { r, sum, log, args, notified } = run(
      `case "$*" in
  *--env-file*) echo "AssertionError: 401 ${leak} 이 키로 실패"; printf '%s\\n' "- 바로 답: ${leak}" > "$SUGGEST_LIVE_OUT"; exit 1;;
  *) exit 0;;
esac`,
      { keyFile: f },
    )
    assert.equal(r.status, 1)
    assert.match(sum.split("\n")[0], /^판정: 실패/)
    for (const [name, text] of [
      ["요약", sum],
      ["기록", log],
      ["터미널", r.stdout],
    ]) {
      assert.equal(text.includes(leak), false, `${name}에 키 낱말`)
      assert.equal(text.includes(key), false, `${name}에 키 파일 값`)
    }
    assert.ok(sum.includes("sk-ant-(가림)"))
    // 키 파일은 경로로만(실행기가 읽어 값을 넘기지 않음)
    assert.ok(args.includes(`--env-file=${f}`), args)
    assert.equal(args.includes(key), false)
    assert.equal(notified.length, 1)
  })

  it("통과 — 후보 글(자세히 파일)을 요약에 붙임 · 판정 통과 · 알림 한 번", () => {
    const { f } = keyFile()
    const { r, sum, notified } = run(
      `case "$*" in
  *--env-file*) printf '%s\\n' "## delivery · 손님 · 걸린 시간 900ms" "- 바로 답: 글" > "$SUGGEST_LIVE_OUT"; echo "ℹ pass 1"; exit 0;;
  *) exit 0;;
esac`,
      { keyFile: f },
    )
    assert.equal(r.status, 0)
    assert.match(sum.split("\n")[0], /^판정: 통과/)
    assert.ok(sum.includes("## delivery · 손님 · 걸린 시간 900ms"))
    assert.equal(notified.length, 1)
  })

  it("도중 중단 낱말(포트가 이미 쓰임) → 끊고 「판정: 중단 — T-86」 · 알림 한 번", () => {
    const { f } = keyFile()
    const { r, sum, ms, notified } = run(
      `case "$*" in
  *--env-file*) echo "Error: listen EADDRINUSE: address already in use 127.0.0.1:4339"; sleep 30; exit 0;;
  *) exit 0;;
esac`,
      { keyFile: f },
    )
    assert.equal(r.status, 1)
    assert.match(sum.split("\n")[0], /^판정: 중단 — T-86/)
    assert.ok(ms < 15_000, `${ms}ms`)
    assert.equal(notified.length, 1)
  })
})
