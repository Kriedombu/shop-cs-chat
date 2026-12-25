// 재현 실행기의 판정(순서 B9 · 결정 D-044 P1 — 데모 A D-037 꼴). run.mjs가 실제 명령으로, 시험(test/unit/repro-runner.test.mjs)이 가짜 명령으로 부른다
// 사고마다:
//   ① 갈래마다 그 장치 하나만 걷어낸 옛 꼴(scripts/repro/patches/<갈래>.patch)을 레포 밖 worktree에 얹어 그 갈래의 시험 → 빨강이어야(초록이면 「재현 안 됨」)
//   ② 갈래를 모두 얹은 옛 꼴과 지금 코드에서 장면(scripts/repro/scenario.mjs — 로그 · 데이터 · 화면) → 옛 꼴은 사고가 나고 지금 코드는 나지 않아야
//   ③ 지금 코드(이 작업 트리)에서 모든 갈래의 시험 → 초록이어야
// 남은 단계를 못 쓰게 하는 실패(worktree · 의존성 · 빌드 · 패치가 안 붙음 · 포트 · 메모리 · Chrome)는 그 자리에서 멈춤 → 「중단 — 단계 · 걸린 줄」(뒤 단계는 돌지 않음)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

/** 남은 시험을 모두 빨강이거나 뜻 없게 만드는 낱말(scripts/lib/runner.sh FATAL_RE와 같음) */
export const FATAL_RE =
  /EADDRINUSE|JavaScript heap out of memory|ENOSPC|Failed to launch the browser process|Could not find Chrome/

/**
 * @typedef {{ file: string, grep?: string }} TestRef grep은 node --test --test-name-pattern(정규식)
 * @typedef {{ key: string, device: string, oldForm: string, kind: "real" | "common", fixedIn?: string, tests: TestRef[] }} Variant
 *   kind real = 이 레포에 실제로 있던 결함(fixedIn = 고친 커밋) · common = 업계에서 흔한 옛 꼴(이 레포에 있던 결함 아님 — 계획 4절)
 * @typedef {{ id: string, title: string, oldForm: string, variants: Variant[], scenario?: string[] }} Incident
 *   scenario = 장면의 옛 꼴로 차례대로 얹을 갈래(없으면 모든 갈래)
 * @typedef {{ code: number, out: string, sec: number }} ExecResult
 * @typedef {(title: string, cmd: string, args: string[], o?: { cwd?: string, input?: string }) => ExecResult} Exec
 * @typedef {{ name: string, status: string, message: string }} TestResult
 */

/** 중단(남은 단계를 못 씀) */
export class Stop extends Error {
  /** @param {string} step @param {string} line */
  constructor(step, line) {
    super(`${step} — ${line}`)
    this.step = step
    this.line = line
  }
}

/** 출력에서 FATAL 줄(없으면 "") @param {string} out */
export const fatalLine = (out) =>
  out
    .split("\n")
    .find((l) => FATAL_RE.test(l))
    ?.trim()
    .slice(0, 300) ?? ""

/** 출력 끝 줄(비지 않은 것) @param {string} out */
const lastLine = (out) =>
  out
    .trim()
    .split("\n")
    .filter((l) => l.trim())
    .at(-1)
    ?.trim()
    .slice(0, 300) ?? "(출력 없음)"

/**
 * @param {object} o
 * @param {string[]} o.names 돌릴 사고 이름
 * @param {Record<string, Incident>} o.incidents
 * @param {Exec} o.exec 명령 하나(출력은 전체 기록에 — run.mjs)
 * @param {string} o.root 지금 코드(이 작업 트리)
 * @param {string} o.wt 옛 꼴 worktree(레포 밖)
 * @param {string} o.tmp 시험 결과 · 장면 결과 파일 폴더
 * @param {string} o.shots 화면 증거 폴더(docs/repro)
 * @param {string} o.reporter 시험 결과 보고기(scripts/repro/reporter.mjs — 지금 코드의 것)
 * @param {(s?: string) => void} o.say 요약 한 줄
 * @returns {{ verdicts: string[], stop: Stop | null }}
 */
export function reproduce(o) {
  const { exec, root, wt, tmp, say } = o
  mkdirSync(tmp, { recursive: true })

  /** 명령 — 실패면 중단 @param {string} step @param {string} cmd @param {string[]} args @param {{ cwd?: string, input?: string }} [x] */
  const must = (step, cmd, args, x) => {
    const r = exec(step, cmd, args, x)
    const f = fatalLine(r.out)
    if (f) throw new Stop(step, f)
    if (r.code !== 0) throw new Stop(step, lastLine(r.out))
    return r
  }

  /** 지금 코드의 빌드(테마 CSS · 쇼핑몰 — git 밖) — 처음 한 번 */
  let builtRoot = false
  const buildRoot = () => {
    if (builtRoot) return
    must("빌드(지금 코드)", "pnpm", ["build"], { cwd: root })
    builtRoot = true
  }

  /**
   * 옛 꼴 worktree를 지금 작업 트리(커밋 안 한 변경 · 새 파일 포함)로 맞춘 뒤 갈래 패치를 차례로 얹고 빌드
   * (이 worktree는 실행기 전용 — 맞출 때 그 안의 변경을 버림)
   * @param {string[]} keys
   */
  const prepareOld = (keys) => {
    const label = `옛 꼴 준비(${keys.join(" + ")})`
    if (!existsSync(join(wt, ".git"))) {
      mkdirSync(dirname(wt), { recursive: true })
      exec("git worktree prune", "git", ["worktree", "prune"], { cwd: root })
      must(label, "git", ["worktree", "add", "--detach", wt, "HEAD"], {
        cwd: root,
      })
    }
    const head = must(label, "git", ["rev-parse", "HEAD"], {
      cwd: root,
    }).out.trim()
    must(label, "git", ["checkout", "--detach", "--force", "-q", head], {
      cwd: wt,
    })
    must(label, "git", ["reset", "--hard", "-q", head], { cwd: wt })
    must(label, "git", ["clean", "-fdq"], { cwd: wt })
    const diff = must(label, "git", ["diff", "HEAD", "--binary"], {
      cwd: root,
    }).out
    if (diff.trim())
      must(
        `${label} — 커밋 안 한 변경 옮기기`,
        "git",
        ["apply", "--whitespace=nowarn"],
        {
          cwd: wt,
          input: diff,
        },
      )
    const untracked = must(
      label,
      "git",
      ["ls-files", "-o", "--exclude-standard", "-z"],
      {
        cwd: root,
      },
    )
      .out.split("\0")
      .filter(Boolean)
    for (const f of untracked) {
      mkdirSync(dirname(join(wt, f)), { recursive: true })
      writeFileSync(join(wt, f), readFileSync(join(root, f)))
    }
    must(
      `${label} — 의존성`,
      "pnpm",
      ["install", "--frozen-lockfile", "--prefer-offline"],
      {
        cwd: wt,
      },
    )
    for (const k of keys) {
      const patch = join(root, "scripts/repro/patches", `${k}.patch`)
      const r = exec(
        `패치 ${k}`,
        "git",
        ["apply", "--whitespace=nowarn", patch],
        {
          cwd: wt,
        },
      )
      if (r.code !== 0)
        throw new Stop(
          `패치 ${k}`,
          `옛 꼴 패치가 지금 코드에 맞지 않음 — ${lastLine(r.out)}(막는 장치가 옮겨졌으면 패치를 다시 만든다)`,
        )
    }
    must(`${label} — 빌드`, "pnpm", ["build"], { cwd: wt })
  }

  /**
   * 시험 — 결과(시험마다)를 보고기 파일로 받음
   * @param {string} cwd @param {TestRef} t @param {string} tag
   * @returns {{ code: number, sec: number, tests: TestResult[] }}
   */
  const runTests = (cwd, t, tag) => {
    const json = join(tmp, `tests-${tag}.jsonl`)
    writeFileSync(json, "")
    const r = exec(
      `시험 ${tag}`,
      process.execPath,
      [
        "--test",
        "--test-reporter=spec",
        "--test-reporter-destination=stdout",
        `--test-reporter=${o.reporter}`,
        `--test-reporter-destination=${json}`,
        "--test-timeout=180000",
        "--test-concurrency=1",
        ...(t.grep ? [`--test-name-pattern=${t.grep}`] : []),
        t.file,
      ],
      { cwd },
    )
    const f = fatalLine(r.out)
    if (f) throw new Stop(`시험 ${tag}`, f)
    /** @type {TestResult[]} */
    const tests = readFileSync(json, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .filter((x) => x.status !== "skip")
    return { code: r.code, sec: r.sec, tests }
  }

  /** @param {TestRef} t */
  const label = (t) => `${t.file}${t.grep ? ` 「${t.grep}」` : ""}`

  /**
   * 장면 — scenario.mjs가 로그 · 데이터 줄을 찍고 판정을 JSON으로 남김
   * @param {string} cwd @param {string} name @param {"old" | "new"} which
   */
  const scenario = (cwd, name, which) => {
    const json = join(tmp, `scenario-${name}-${which}.json`)
    writeFileSync(json, "")
    const r = exec(
      `장면 ${name} ${which}`,
      process.execPath,
      ["scripts/repro/scenario.mjs", name, which, json, o.shots],
      { cwd },
    )
    const f = fatalLine(r.out)
    if (f) throw new Stop(`장면 ${name} ${which}`, f)
    const text = readFileSync(json, "utf8")
    /** @type {{ incident: boolean, summary: string[], shots: string[] } | null} */
    const res = text ? JSON.parse(text) : null
    return { code: r.code, out: r.out, res }
  }

  /** @type {string[]} */
  const verdicts = []
  try {
    for (const name of o.names) {
      const inc = o.incidents[name]
      if (!inc) throw new Stop("사고 이름", `모르는 사고 ${name}`)
      say(`\n## ${inc.id} ${inc.title} (repro:${name})`)
      say(`옛 꼴: ${inc.oldForm}`)
      /** @type {string[]} */
      const problems = []
      // ① 갈래마다 옛 꼴 → 빨강
      for (const v of inc.variants) {
        say(`\n### 옛 꼴 ${v.key} — ${v.oldForm}`)
        say(
          `막는 장치: ${v.device} · ${v.kind === "real" ? `실제로 있던 결함(고친 커밋 ${v.fixedIn})` : "흔한 꼴(이 레포에 있던 결함 아님)"}`,
        )
        prepareOld([v.key])
        for (const [i, t] of v.tests.entries()) {
          const r = runTests(wt, t, `${v.key}-old-${i}`)
          const failed = r.tests.filter((x) => x.status === "fail")
          const red = r.code !== 0 && failed.length > 0
          say(
            `${red ? "✓ 빨강" : "✗ 재현 안 됨(빨강이 아님)"} ${label(t)} · ${r.tests.length}건 중 실패 ${failed.length} · ${r.sec}초`,
          )
          for (const x of failed.slice(0, 6))
            say(`    × ${x.name}${x.message ? ` — ${x.message}` : ""}`)
          if (!red) problems.push(`${v.key} 재현 안 됨(${t.file})`)
        }
      }
      // ② 장면 — 갈래를 모두 얹은 옛 꼴 · 지금 코드
      const keys = inc.scenario ?? inc.variants.map((v) => v.key)
      for (const which of /** @type {const} */ (["old", "new"])) {
        say(
          `\n### ${which === "old" ? `옛 꼴(${keys.join(" + ")})` : "지금 코드"} 장면 — 로그 · 데이터 · 화면`,
        )
        if (which === "old") prepareOld(keys)
        else buildRoot()
        const s = scenario(which === "old" ? wt : root, name, which)
        for (const l of s.res?.summary ?? []) say(l)
        for (const p of s.res?.shots ?? []) say(`    화면 ${p}`)
        if (!s.res) {
          say(`✗ 장면이 끝나지 않음(종료 코드 ${s.code}) — 끝 몇 줄:`)
          for (const l of s.out.trim().split("\n").slice(-8)) say(`    ${l}`)
        }
        const ok =
          s.res !== null &&
          (which === "old" ? s.res.incident === true : s.res.incident === false)
        say(
          ok
            ? `✓ ${which === "old" ? "사고가 남" : "사고가 나지 않음"}`
            : `✗ ${which === "old" ? "옛 꼴에서 사고가 나지 않음" : "지금 코드에서 사고가 남"}`,
        )
        if (!ok)
          problems.push(
            which === "old"
              ? "옛 꼴 장면에서 사고가 나지 않음"
              : "지금 코드 장면에서 사고가 남",
          )
      }
      // ③ 지금 코드 → 초록
      say("\n### 지금 코드 — 시험이 초록이어야 함")
      buildRoot()
      const seen = new Set()
      for (const v of inc.variants)
        for (const t of v.tests) {
          const k = `${t.file}|${t.grep ?? ""}`
          if (seen.has(k)) continue
          seen.add(k)
          const r = runTests(root, t, `${name}-new-${seen.size}`)
          const failed = r.tests.filter((x) => x.status === "fail")
          const green =
            r.code === 0 && r.tests.length > 0 && failed.length === 0
          say(
            `${green ? "✓ 초록" : "✗ 초록이 아님"} ${label(t)} · ${r.tests.length}건 중 실패 ${failed.length} · ${r.sec}초`,
          )
          for (const x of failed.slice(0, 6))
            say(`    × ${x.name}${x.message ? ` — ${x.message}` : ""}`)
          if (!green) problems.push(`지금 코드 시험이 초록이 아님(${label(t)})`)
        }
      verdicts.push(
        problems.length === 0
          ? `${inc.id} 재현됨`
          : `${inc.id} ✗ ${problems.join(" · ")}`,
      )
      say(
        `\n${problems.length === 0 ? "✓" : "✗"} ${inc.id}: ${problems.length === 0 ? "옛 꼴에서 사고 · 지금 코드에서 막힘" : problems.join(" · ")}`,
      )
    }
  } catch (e) {
    if (e instanceof Stop) {
      say(`\n✗ 중단 — ${e.message}`)
      return { verdicts, stop: e }
    }
    throw e
  }
  return { verdicts, stop: null }
}
