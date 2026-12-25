// 재현 실행기(scripts/repro/ — 순서 B9 · 결정 D-044 P1 · 계획 판정 표 X1 · X2) 위반 주입
//   판정(reproduce.mjs)은 가짜 명령으로: 옛 꼴에서 시험이 초록 → 「재현 안 됨」 · 패치가 안 붙음 · worktree 실패 · 포트 → 「중단」(뒤 단계 안 돎) ·
//   장면이 옛 꼴에서 사고 없음 → 실패 · 지금 코드 시험이 빨강 → 실패 · 모두 맞으면 「재현됨」
//   셸(run.sh)은 가짜 node를 PATH 앞에: 시작 전 확인 실패 · 몸 0 · 1 · 3(중단) · 포트 → 판정 맨 위 · 지문 · 끝 알림 한 번(HOME을 임시 폴더로)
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
import { reproduce } from "../../scripts/repro/reproduce.mjs"
import { cleanEnv } from "../helpers/env.mjs"

const ROOT = join(import.meta.dirname, "../..")
const TMP = mkdtempSync(join(tmpdir(), "repro-runner-"))
after(() => rmSync(TMP, { recursive: true, force: true }))

/** @type {Record<string, import("../../scripts/repro/reproduce.mjs").Incident>} */
const INCIDENTS = {
  demo: {
    id: "R-900",
    title: "시험 사고",
    oldForm: "장치를 걷어냄",
    variants: [
      {
        key: "demo-a",
        device: "장치 가",
        oldForm: "가를 뺌",
        kind: "common",
        tests: [{ file: "test/x.test.mjs", grep: "T-1" }],
      },
    ],
  },
}

/**
 * 가짜 명령 — 시험 결과 · 장면 결과를 파일로 씀
 * @param {{ oldTests?: string, newTests?: string, oldScene?: boolean | null, newScene?: boolean | null, fail?: (title: string, args: string[]) => { code: number, out: string } | null }} f
 *   oldTests · newTests: "red" | "green" · oldScene · newScene: 사고가 났는지(null이면 결과 파일 없음)
 */
function fakeExec(f) {
  /** @type {string[]} */
  const calls = []
  /** @type {import("../../scripts/repro/reproduce.mjs").Exec} */
  const exec = (title, cmd, args, o = {}) => {
    calls.push(title)
    const hit = f.fail?.(title, args)
    if (hit) return { ...hit, sec: 0 }
    if (title.startsWith("시험 ")) {
      const dest = args
        .find(
          (a) =>
            a.startsWith("--test-reporter-destination=") &&
            a.endsWith(".jsonl"),
        )
        ?.split("=")[1]
      const old = o.cwd?.endsWith("wt")
      const red = (old ? f.oldTests : f.newTests) === "red"
      writeFileSync(
        /** @type {string} */ (dest),
        `${JSON.stringify({ name: "T-1 장면", status: red ? "fail" : "pass", message: red ? "Expected 1, got 2" : "" })}\n`,
      )
      return { code: red ? 1 : 0, out: "", sec: 1 }
    }
    if (title.startsWith("장면 ")) {
      const old = title.endsWith(" old")
      const incident = old ? f.oldScene : f.newScene
      const json = /** @type {string} */ (args[3])
      if (incident !== null && incident !== undefined)
        writeFileSync(
          json,
          JSON.stringify({
            incident,
            summary: ["데이터: 문의 2개"],
            shots: [],
          }),
        )
      return { code: 0, out: "", sec: 1 }
    }
    if (cmd === "git" && args[0] === "rev-parse")
      return { code: 0, out: "abc\n", sec: 0 }
    if (cmd === "git" && args[0] === "ls-files")
      return { code: 0, out: "", sec: 0 }
    return { code: 0, out: "", sec: 0 }
  }
  return { exec, calls }
}

/** @param {ReturnType<typeof fakeExec>} fx */
function go(fx) {
  const dir = mkdtempSync(join(TMP, "r-"))
  const wt = join(dir, "wt")
  mkdirSync(join(wt, ".git"), { recursive: true })
  /** @type {string[]} */
  const lines = []
  const r = reproduce({
    names: ["demo"],
    incidents: INCIDENTS,
    exec: fx.exec,
    root: ROOT,
    wt,
    tmp: join(dir, "tmp"),
    shots: join(dir, "shots"),
    reporter: "reporter.mjs",
    say: (s = "") => lines.push(s),
  })
  return { ...r, text: lines.join("\n") }
}

describe("T-110 – T-115 재현 실행기 판정(X1 · X2)", () => {
  it("옛 꼴 빨강 · 장면 옛 꼴 사고 · 지금 코드 사고 없음 · 지금 코드 초록 → 「재현됨」", () => {
    const r = go(
      fakeExec({
        oldTests: "red",
        newTests: "green",
        oldScene: true,
        newScene: false,
      }),
    )
    assert.equal(r.stop, null)
    assert.deepEqual(r.verdicts, ["R-900 재현됨"])
    assert.match(r.text, /✓ 빨강 test\/x\.test\.mjs 「T-1」/)
    assert.match(r.text, /× T-1 장면 — Expected 1, got 2/)
    assert.match(r.text, /데이터: 문의 2개/)
  })

  it("X1 옛 꼴에서 시험이 초록 → 「재현 안 됨」", () => {
    const r = go(
      fakeExec({
        oldTests: "green",
        newTests: "green",
        oldScene: true,
        newScene: false,
      }),
    )
    assert.equal(r.stop, null)
    assert.match(r.verdicts[0] ?? "", /R-900 ✗ demo-a 재현 안 됨/)
    assert.match(r.text, /✗ 재현 안 됨\(빨강이 아님\)/)
  })

  it("옛 꼴 장면에서 사고가 나지 않음 · 지금 코드 시험이 빨강 → 실패", () => {
    const r = go(
      fakeExec({
        oldTests: "red",
        newTests: "red",
        oldScene: false,
        newScene: false,
      }),
    )
    assert.match(r.verdicts[0] ?? "", /옛 꼴 장면에서 사고가 나지 않음/)
    assert.match(r.verdicts[0] ?? "", /지금 코드 시험이 초록이 아님/)
  })

  it("장면이 결과를 남기지 않음 → 실패(끝 몇 줄)", () => {
    const r = go(
      fakeExec({
        oldTests: "red",
        newTests: "green",
        oldScene: null,
        newScene: false,
      }),
    )
    assert.match(r.text, /✗ 장면이 끝나지 않음/)
    assert.match(r.verdicts[0] ?? "", /옛 꼴 장면에서 사고가 나지 않음/)
  })

  it("X2 패치가 안 붙음 → 「중단 — 패치」 · 시험 · 장면을 돌리지 않음", () => {
    const fx = fakeExec({
      oldTests: "red",
      newTests: "green",
      oldScene: true,
      newScene: false,
      fail: (title) =>
        title.startsWith("패치 ")
          ? { code: 1, out: "error: patch failed: src/server/webhook.js:152" }
          : null,
    })
    const r = go(fx)
    assert.ok(r.stop)
    assert.equal(r.stop.step, "패치 demo-a")
    assert.match(r.stop.line, /patch failed: src\/server\/webhook\.js:152/)
    assert.ok(
      !fx.calls.some((c) => c.startsWith("시험 ") || c.startsWith("장면 ")),
    )
  })

  it("X2 worktree · 의존성 실패 → 「중단」 · 뒤 단계 안 돎", () => {
    const fx = fakeExec({
      oldTests: "red",
      newTests: "green",
      oldScene: true,
      newScene: false,
      fail: (title) =>
        title.endsWith("의존성")
          ? { code: 1, out: "ERR_PNPM_OUTDATED_LOCKFILE" }
          : null,
    })
    const r = go(fx)
    assert.match(r.stop?.message ?? "", /의존성 — ERR_PNPM_OUTDATED_LOCKFILE/)
    assert.ok(
      !fx.calls.some((c) => c.startsWith("패치 ") || c.startsWith("시험 ")),
    )
  })

  it("X2 시험 출력에 포트 충돌 → 「중단」(빨강으로 세지 않음)", () => {
    const fx = fakeExec({
      oldTests: "red",
      newTests: "green",
      oldScene: true,
      newScene: false,
      fail: (title) =>
        title.startsWith("시험 ")
          ? {
              code: 1,
              out: "Error: listen EADDRINUSE: address already in use 127.0.0.1:4340",
            }
          : null,
    })
    const r = go(fx)
    assert.match(r.stop?.line ?? "", /EADDRINUSE/)
    assert.deepEqual(r.verdicts, [])
  })
})

/** @param {string} file */
const readOr = (file) => {
  try {
    return readFileSync(file, "utf8")
  } catch {
    return ""
  }
}

/**
 * 셸 실행기 — 가짜 node(첫 인자가 preflight면 preflight 본문 · run.mjs면 body 본문 — REPRO_OUT에 쓸 수 있음)
 * @param {{ preflight?: string, body?: string }} fake
 */
function runShell(fake) {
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
      `  scripts/repro/run.mjs) ${fake.body ?? "exit 0"} ;;`,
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
  const r = spawnSync("bash", ["scripts/repro/run.sh", "webhook"], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 60_000,
    env: cleanEnv({
      PATH: `${bin}:${process.env.PATH}`,
      REPRO_OUT_DIR: out,
      HOME: out,
    }),
  })
  return {
    r,
    sum: readOr(join(out, "repro-webhook.txt")),
    args: readOr(join(out, "node-args")),
    notified: readOr(join(out, "notified")).split("\n").filter(Boolean),
  }
}

describe("T-110 – T-115 사람 실행기 repro(run.sh)", () => {
  it("시작 전 확인 실패 → 「판정: 중단 — 시작 전 확인」 · 몸을 돌리지 않음 · 알림 한 번", () => {
    const x = runShell({ preflight: 'echo "포트 4340 쓰는 중"; exit 1' })
    assert.equal(x.r.status, 1)
    assert.match(x.sum.split("\n")[0] ?? "", /^판정: 중단 — 시작 전 확인/)
    assert.match(x.sum, /포트 4340 쓰는 중/)
    assert.ok(!x.args.includes("scripts/repro/run.mjs"))
    assert.equal(x.notified.length, 1)
  })

  it("몸이 0 → 「판정: 통과」 · 지문 · 사고 줄 · 자세한 줄 · 알림 한 번", () => {
    const x = runShell({
      body: 'printf "## R-105 웹훅 중복\\n✓ 빨강 test/server/webhook.test.mjs\\n" > "$REPRO_OUT"; echo "사고 1 · R-105 재현됨"; exit 0',
    })
    assert.equal(x.r.status, 0)
    const lines = x.sum.split("\n")
    assert.match(lines[0] ?? "", /^판정: 통과/)
    assert.match(lines[1] ?? "", /트리 [0-9a-f]{12}/)
    assert.match(x.sum, /✓ 재현 \d+초 · 사고 1 · R-105 재현됨/)
    assert.match(x.sum, /✓ 빨강 test\/server\/webhook\.test\.mjs/)
    assert.equal(x.notified.length, 1)
  })

  it("X1 몸이 1(재현 안 됨) → 「판정: 실패」 · 사고 줄", () => {
    const x = runShell({
      body: 'echo "사고 1 · R-105 ✗ webhook-find 재현 안 됨(test/server/webhook.test.mjs)"; exit 1',
    })
    assert.equal(x.r.status, 1)
    assert.match(x.sum.split("\n")[0] ?? "", /^판정: 실패/)
    assert.match(x.sum, /webhook-find 재현 안 됨/)
    assert.equal(x.notified.length, 1)
  })

  it("X2 몸이 3(패치가 안 붙음) → 「판정: 중단 — 재현 — 단계 — 걸린 줄」", () => {
    const x = runShell({
      body: 'echo "중단 — 패치 webhook-find — 옛 꼴 패치가 지금 코드에 맞지 않음"; exit 3',
    })
    assert.equal(x.r.status, 1)
    assert.match(
      x.sum.split("\n")[0] ?? "",
      /^판정: 중단 — 재현 — 패치 webhook-find — 옛 꼴 패치가 지금 코드에 맞지 않음/,
    )
    assert.equal(x.notified.length, 1)
  })

  it("X2 남은 일을 못 쓰게 하는 실패(포트) → 「판정: 중단 — 재현」 · 걸린 줄", () => {
    const x = runShell({
      body: 'echo "Error: listen EADDRINUSE: address already in use 127.0.0.1:4318"; exit 1',
    })
    assert.equal(x.r.status, 1)
    assert.match(x.sum.split("\n")[0] ?? "", /^판정: 중단 — 재현/)
    assert.match(x.sum, /EADDRINUSE/)
    assert.equal(x.notified.length, 1)
  })
})
