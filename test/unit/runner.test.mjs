// 결정 D-017(데모 A D-043의 꼴) — 사람이 돌리는 긴 실행기(scripts/verify-run.sh)가 시간을 헛되이 쓰지 않음
// - 남은 단계를 못 쓰게 하는 실패(포트 · 메모리 · 디스크 · Chrome)가 출력에 보이면 그 자리에서 묶음째 끊고 「중단」
// - 보통 실패는 끊지 않음(한 번에 모든 실패를 봄) · 시작 전 확인 · 요약 머리의 작업 트리 지문 · 도는 중 고쳐도 안전(main)
// - 사람이 멈춤(Ctrl-C): 단계는 새 세션이라 터미널 신호가 닿지 않음 → 감시 고리가 받아 단계를 끊고 「중단」 · 알림
// 가짜 node · pnpm을 PATH 앞에 두는 위반 주입 — 실제 요약 파일을 덮지 않게 VERIFY_OUT_DIR · 알림이 가지 않게 HOME을 임시 폴더로
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, describe, it } from "node:test"
import { nodeOk } from "../../scripts/lib/preflight.mjs"
import { exitOf, until } from "../helpers/until.mjs"
import { cleanEnv } from "../helpers/env.mjs"

const ROOT = join(import.meta.dirname, "../..")
const LIB = join(ROOT, "scripts/lib/runner.sh")
const TMP = mkdtempSync(join(tmpdir(), "runner-test-"))
after(() => rmSync(TMP, { recursive: true, force: true }))

/** @param {string} script @param {Record<string, string>} [env] */
const bash = (script, env = {}) =>
  spawnSync("bash", ["-c", script], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 60_000,
    env: cleanEnv(env),
  })

/** PATH 앞에 둘 가짜 명령 폴더 @param {Record<string, string>} bins */
function fakeBin(bins) {
  const dir = mkdtempSync(join(TMP, "bin-"))
  for (const [name, body] of Object.entries(bins)) {
    const f = join(dir, name)
    writeFileSync(f, `#!/bin/sh\n${body}\n`)
    chmodSync(f, 0o755)
  }
  return dir
}
/** 시작 전 확인을 통과시키는 가짜 node */
const NODE_OK = "exit 0"

/** 남은 sleep(줄 처음부터 맞춤 — 이 시험 명령 글 자체를 찾지 않게) */
const leftover = (/** @type {string} */ secs) =>
  spawnSync("pgrep", ["-f", `^sleep ${secs.replace(".", "\\.")}$`]).status === 0

/** @param {string} file */
const readOr = (file) => {
  try {
    return readFileSync(file, "utf8")
  } catch {
    return ""
  }
}

describe("watch_run — 중단 낱말이면 묶음째 끊음", () => {
  it("포트가 이미 쓰임이 나오면 바로 99 · 걸린 줄 · 손주 프로세스까지 끊김", () => {
    const part = join(TMP, "a.txt")
    const t = Date.now()
    const r = bash(
      `source ${LIB}; watch_run ${part} sh -c 'sleep $((40+1)).3 & echo 시작; echo "Error: listen EADDRINUSE: address already in use :::4320"; sleep 30; echo 끝'; echo "code=$? line=$FATAL_LINE"`,
    )
    assert.ok(
      r.stdout.includes("code=99 line=Error: listen EADDRINUSE"),
      r.stdout,
    )
    assert.ok(Date.now() - t < 10_000)
    assert.equal(readFileSync(part, "utf8").includes("끝"), false)
    assert.equal(leftover("41.3"), false)
  })

  it("보통 실패는 끊지 않고 종료 코드 · 출력 그대로", () => {
    const part = join(TMP, "b.txt")
    const r = bash(
      `source ${LIB}; watch_run ${part} sh -c 'echo 하나; echo "✖ 어떤 시험"; echo 둘; exit 3'; echo "code=$? line=$FATAL_LINE"`,
    )
    assert.equal(r.stdout.trim(), "code=3 line=")
    assert.equal(readFileSync(part, "utf8"), "하나\n✖ 어떤 시험\n둘\n")
  })

  it("중단 낱말 견본 — 포트 · 메모리 · 디스크 · Chrome은 걸리고, 시험 안의 일부러 낸 연결 실패는 걸리지 않음", () => {
    const hit = (/** @type {string} */ line) =>
      // 줄은 환경 변수로 — 따옴표 안에 넣으면 백틱 · $를 bash가 풀어 버림
      bash(`source ${LIB}; [[ $LINE =~ $FATAL_RE ]]`, { LINE: line }).status ===
      0
    for (const line of [
      "Error: listen EADDRINUSE: address already in use 127.0.0.1:4320",
      "FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory",
      "ENOSPC: no space left on device",
      "Error: Failed to launch the browser process!",
      "Error: Could not find Chrome (ver. 160.0.0.0)",
    ])
      assert.equal(hit(line), true, line)
    for (const line of [
      "connect ECONNREFUSED 127.0.0.1:59999",
      "✖ 채우기 실패면 API를 열지 않고 종료 코드 1",
      "주입한 채우기 실패(SCS_FAULT_FILL=fail)",
    ])
      assert.equal(hit(line), false, line)
  })
})

describe("watch_run — 감시 고리가 비정상으로 끝나면 단계 결과를 믿지 않음", () => {
  it("감시 고리를 SIGKILL → 쓰기 실패를 무시하고 0으로 끝나는 단계도 99 · 「출력 감시가 끊김」(거짓 통과 없음)", async () => {
    const part = join(TMP, "lost.txt")
    const child = spawn(
      "bash",
      [
        "-c",
        `source ${LIB}; watch_run ${part} sh -c 'trap "" PIPE; echo 시작; sleep 2; echo 끝 2>/dev/null; exit 0'; echo "code=$? line=$FATAL_LINE"`,
      ],
      { cwd: ROOT },
    )
    let stdout = ""
    child.stdout.on("data", (d) => (stdout += d))
    await until(() => readOr(part).includes("시작"), { what: "단계 시작" })
    // 감시 고리 = 실행기 bash의 자식 중 bash(단계는 sh)
    const kids = spawnSync("pgrep", ["-P", String(child.pid), "-x", "bash"], {
      encoding: "utf8",
    }).stdout.trim()
    assert.match(kids, /^\d+$/)
    process.kill(Number(kids), "SIGKILL")
    try {
      await exitOf(child, { what: "실행기 끝남" })
    } finally {
      child.kill("SIGKILL")
    }
    assert.match(
      stdout.trim(),
      /^code=99 line=출력 감시가 끊김 — 이 단계 결과를 믿을 수 없음 \(감시 종료 코드 137\)$/,
    )
  })
})

describe("fingerprint — 커밋 안 한 변경 · 새 파일까지 담은 작업 트리 지문", () => {
  it("새 파일이 생기면 바뀌고 지우면 돌아옴", () => {
    const repo = mkdtempSync(join(TMP, "repo-"))
    const git = (/** @type {string} */ s) =>
      bash(`cd ${repo} && git -c user.name=t -c user.email=t@t.invalid ${s}`)
    git("init -q")
    writeFileSync(join(repo, "a.txt"), "a")
    git("add -A")
    git("commit -qm a")
    const fp = () => bash(`cd ${repo} && bash ${LIB} fingerprint`).stdout.trim()
    const a = fp()
    assert.match(a, /^[0-9a-f]{12}$/)
    writeFileSync(join(repo, "b.txt"), "b")
    const b = fp()
    assert.notEqual(b, a)
    rmSync(join(repo, "b.txt"))
    assert.equal(fp(), a)
    // 지문을 재도 실제 스테이징은 그대로
    assert.equal(git("status --porcelain").stdout, "")
  })
})

describe("verify-run.sh — 위반 주입(가짜 node · pnpm)", () => {
  const run = (/** @type {string} */ mode, /** @type {string} */ bin) => {
    const out = mkdtempSync(join(TMP, "out-"))
    const t = Date.now()
    const r = bash(`bash scripts/verify-run.sh ${mode}`, {
      PATH: `${bin}:${process.env.PATH}`,
      VERIFY_OUT_DIR: out,
      HOME: out,
    })
    return {
      r,
      ms: Date.now() - t,
      sum: readFileSync(join(out, `verify-${mode}.txt`), "utf8"),
      out,
    }
  }

  it("시작 전 확인이 실패하면(포트 · Chrome · Node 판) 멈춤 — 긴 단계는 돌지 않음", () => {
    const bin = fakeBin({
      node: 'echo "포트 4320번을 이미 다른 프로세스가 쓰고 있습니다"; exit 1',
      pnpm: 'echo "pnpm $*" >> "$VERIFY_OUT_DIR/pnpm-called"; exit 0',
    })
    const { r, sum, ms, out } = run("server", bin)
    assert.equal(r.status, 1)
    assert.match(sum.split("\n")[0], /^판정: 중단 — 시작 전 확인/)
    assert.ok(sum.includes("포트 4320번"))
    assert.equal(sum.includes("test:server"), false)
    assert.equal(readOr(join(out, "pnpm-called")), "")
    assert.ok(ms < 15_000)
    assert.match(sum, /트리 [0-9a-f]{12}/)
  })

  it("단계 도중 중단 낱말 → 그 단계를 끊고 뒤 단계는 돌지 않음 · 보통 실패는 뒤 단계가 돎", () => {
    const fatal = fakeBin({
      node: NODE_OK,
      pnpm: 'if [ "$1" = guard ]; then echo "Error: listen EADDRINUSE :::4320"; sleep 30; fi; echo "pnpm $*"; exit 0',
    })
    const a = run("fast", fatal)
    assert.equal(
      a.sum.split("\n")[0],
      `판정: 중단 — guard · 모두 ${a.sum.match(/모두 (\d+)초/)?.[1]}초`,
    )
    assert.ok(a.sum.includes("✗ guard 중단"))
    assert.equal(a.sum.includes("theme:check"), false)
    assert.ok(a.ms < 15_000)

    const plain = fakeBin({
      node: NODE_OK,
      pnpm: 'if [ "$1" = guard ]; then echo "가드 걸림 1곳"; exit 1; fi; if [ "$1" = test:unit ]; then printf "✖ 어떤 시험 (3.2ms)\\nℹ tests 5\\nℹ fail 1\\n"; exit 1; fi; exit 0',
    })
    const b = run("fast", plain)
    assert.match(b.sum.split("\n")[0], /^판정: 실패 2단계/)
    assert.ok(b.sum.includes("✗ guard 종료 코드 1"))
    assert.ok(
      b.sum.includes("✗ test:unit 종료 코드 1 · 1초") ||
        b.sum.includes("✗ test:unit 종료 코드 1 · 0초"),
      b.sum,
    )
    assert.ok(b.sum.includes("시험 5 · 실패 1"), b.sum)
    assert.ok(b.sum.includes("    ✖ 어떤 시험\n"), b.sum)
    assert.ok(b.sum.includes("✓ lint"))
  })
})

describe("기계 자물쇠 browser_lock(데모 A 협업 S-1 · H-10 2차 겹침)", () => {
  /** 다른 실행기 흉내 — flock 명령이 자물쇠를 쥔 채 secs초(node spawn · 셸 백그라운드 없음) @param {string} lock @param {string} secs */
  async function holder(lock, secs) {
    const p = spawn("flock", [lock, "sleep", secs], { stdio: "ignore" })
    // 실제로 쥘 때까지(고정 시간 기다림 없음)
    await until(() => spawnSync("flock", ["-n", lock, "true"]).status !== 0, {
      what: "다른 실행기가 자물쇠를 쥠",
      timeoutMs: 10_000,
    })
    return p
  }

  it("다른 실행기가 쥐고 있으면 풀릴 때까지 기다리고 기다린 초를 남김 · 단계의 자식은 자물쇠를 물려받지 않음", async () => {
    const lock = join(mkdtempSync(join(TMP, "lock-")), "browser-tests.lock")
    const p = await holder(lock, "1.5")
    const part = join(TMP, "lock-step.log")
    const r = bash(
      `source "${LIB}"; browser_lock; echo "기다림 $BROWSER_LOCK_WAITED · 쥠 $BROWSER_LOCK_HELD"; watch_run "${part}" bash -c '[ -e /proc/self/fd/8 ] && echo "자식이 fd 8을 받음" || echo "자식은 fd 8 없음"'; cat "${part}"`,
      { BROWSER_LOCK: lock },
    )
    await exitOf(p)
    assert.equal(r.status, 0, r.stderr)
    assert.match(
      r.stdout,
      /기계 자물쇠\(.*\)를 쥐고 있어 풀릴 때까지 기다립니다/,
    )
    assert.match(r.stdout, /기다림 [12] · 쥠 1/)
    assert.ok(r.stdout.includes("자식은 fd 8 없음"), r.stdout)
  })

  it("verify-run.sh — 브라우저 시험 꼴(e2e)은 자물쇠를 기다린 줄을 요약에 · 빠른 꼴(fast)은 자물쇠를 쓰지 않음", async () => {
    const bin = fakeBin({ node: NODE_OK, pnpm: "exit 0" })
    /** @param {string} mode */
    const run = (mode) => {
      const out = mkdtempSync(join(TMP, "out-"))
      const r = bash(`bash scripts/verify-run.sh ${mode}`, {
        PATH: `${bin}:${process.env.PATH}`,
        VERIFY_OUT_DIR: out,
        HOME: out,
        BROWSER_LOCK: lock,
      })
      return { r, sum: readFileSync(join(out, `verify-${mode}.txt`), "utf8") }
    }
    const lock = join(mkdtempSync(join(TMP, "lock-")), "browser-tests.lock")
    let p = await holder(lock, "1.5")
    const e2e = run("e2e")
    await exitOf(p)
    assert.equal(e2e.r.status, 0, e2e.sum)
    assert.match(e2e.sum, /⏳ 기계 자물쇠를 [12]초 기다림/)

    p = await holder(lock, "5")
    const t = Date.now()
    const fast = run("fast")
    const ms = Date.now() - t
    p.kill()
    await exitOf(p)
    assert.equal(fast.r.status, 0, fast.sum)
    assert.equal(fast.sum.includes("기계 자물쇠"), false)
    assert.ok(ms < 5_000, `빠른 꼴이 자물쇠를 기다림(${ms}ms)`)
  })

  it("repro 실행기(scripts/repro/run.sh)도 재현 몸을 돌리기 전에 자물쇠를 쥠", () => {
    const src = readFileSync(join(ROOT, "scripts/repro/run.sh"), "utf8")
    const at = src.search(/^\s*browser_lock$/m)
    assert.ok(at >= 0, "browser_lock 부름 없음")
    assert.ok(at < src.indexOf("watch_run "), "watch_run보다 뒤에 쥠")
  })
})

describe("verify-run.sh — 사람이 멈춤(Ctrl-C)이면 단계를 끊고 「중단」", () => {
  it("터미널 묶음에 SIGINT → 곧 끝남 · 요약 머리 「중단 — guard」 · 손주 sleep까지 끊김 · 뒤 단계 안 돎", async () => {
    const out = mkdtempSync(join(TMP, "out-"))
    const bin = fakeBin({
      node: NODE_OK,
      pnpm: 'if [ "$1" = guard ]; then sleep $((42+1)).7 & echo 시작; sleep 30; fi; echo "pnpm $*"; exit 0',
    })
    // detached: 터미널처럼 실행기만의 묶음(process group) — 그 묶음에 보낸 신호 = 터미널의 Ctrl-C
    const child = spawn("bash", ["scripts/verify-run.sh", "fast"], {
      cwd: ROOT,
      detached: true,
      env: cleanEnv({
        PATH: `${bin}:${process.env.PATH}`,
        VERIFY_OUT_DIR: out,
        HOME: out,
      }),
    })
    let stdout = ""
    child.stdout.on("data", (d) => (stdout += d))
    await until(() => readOr(join(out, "verify-step.log")).includes("시작"), {
      what: "guard 단계 시작",
    })
    assert.match(stdout, /… guard 도는 중 — [0-9]{2}:[0-9]{2}:[0-9]{2} 시작/)
    const t = Date.now()
    process.kill(-(/** @type {number} */ (child.pid)), "SIGINT")
    /** @type {number | null | undefined} */
    let code
    try {
      code = await exitOf(child, { timeoutMs: 15_000, what: "실행기 끝남" })
    } finally {
      if (code === undefined)
        process.kill(-(/** @type {number} */ (child.pid)), "SIGKILL")
    }
    assert.equal(code, 1)
    assert.ok(Date.now() - t < 10_000)
    const sum = readFileSync(join(out, "verify-fast.txt"), "utf8")
    assert.match(sum.split("\n")[0], /^판정: 중단 — guard/)
    assert.ok(sum.includes("사람이 멈춤"))
    assert.equal(sum.includes("theme:check"), false)
    assert.equal(leftover("43.7"), false)
  })
})

describe("실행기는 main 안에서 돌고 공용 감시를 씀(도는 중 고쳐도 안전)", () => {
  /** @param {string} src */
  const problems = (src) => {
    const bad = []
    if (!/^main\(\) \{$/m.test(src)) bad.push("main 없음")
    if (!/^main "\$@"\nexit \$\?\n?$/m.test(src))
      bad.push("끝이 main 부름이 아님")
    if (!src.includes("scripts/lib/runner.sh")) bad.push("공용 감시를 안 씀")
    if (!src.includes("watch_run ")) bad.push("watch_run 없음")
    if (!src.includes("$(fingerprint)")) bad.push("트리 지문 없음")
    if (!src.includes("notify-done.sh")) bad.push("끝 알림 없음")
    return bad
  }
  it("verify-run.sh", () => {
    assert.deepEqual(
      problems(readFileSync(join(ROOT, "scripts/verify-run.sh"), "utf8")),
      [],
    )
  })
  it("검사가 위반을 잡음(견본)", () => {
    assert.deepEqual(problems('set -u\nstep() { "$@" > x; }\n'), [
      "main 없음",
      "끝이 main 부름이 아님",
      "공용 감시를 안 씀",
      "watch_run 없음",
      "트리 지문 없음",
      "끝 알림 없음",
    ])
  })
})

describe("시작 전 확인 — Node 판 범위", () => {
  it("engines 「>=26.13.1 <27」", () => {
    const r = ">=26.13.1 <27"
    assert.equal(nodeOk("v26.13.1", r), true)
    assert.equal(nodeOk("v26.20.0", r), true)
    assert.equal(nodeOk("v26.13.0", r), false)
    assert.equal(nodeOk("v24.22.3", r), false)
    assert.equal(nodeOk("v27.0.0", r), false)
  })
})
