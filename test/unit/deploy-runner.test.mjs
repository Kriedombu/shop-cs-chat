// 실행기 pnpm deploy:env · deploy:prod · check:deploy(scripts/deploy/run.sh — 순서 B10 · 결정 D-045 K5) 위반 주입
//   쓸 명령이 없음 · Docker에 닿지 않음 → 「중단」 · 몸을 돌리지 않음 / 몸이 0 → 「통과」 · 요약 줄이 요약에 · 브라우저 꼴은 기계 자물쇠 /
//   몸이 1 → 「실패」 · 요약 줄이 없으면 출력 끝을 메일 · 토큰을 가려 붙임 / 남은 일을 못 쓰게 하는 실패 → 「중단」 · 판정이 맨 위 · 끝 알림 한 번
// 가짜 node · render · vercel · gh · docker를 PATH 앞에(PATH는 /usr/bin:/bin만 더함 — 진짜 CLI가 끼지 않게) ·
//   실제 요약을 덮지 않게 DEPLOY_OUT_DIR · 알림이 가지 않게 HOME을 임시 폴더로 · 자물쇠도 임시 파일(BROWSER_LOCK)
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import {
  chmodSync,
  existsSync,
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
// 가림을 볼 가짜 값 — 레포 가드가 메일 꼴을 막으므로 이어 붙여 만듦(deploy-judge 시험과 같음)
const FAKE_MAIL = ["a.b", "ex-ample.test"].join("@")
const FAKE_TOKEN = ["rnd", "ABCDEFGH1234"].join("_")
const TMP = mkdtempSync(join(tmpdir(), "deploy-runner-"))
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
 * @param {string[]} args run.sh 인자
 * @param {{ body?: string, docker?: string, missing?: string[] }} fake body: 가짜 node가 main.mjs일 때 · docker: docker 본문 · missing: 만들지 않을 명령
 */
function run(args, fake = {}) {
  const out = mkdtempSync(join(TMP, "out-"))
  const bin = join(out, "bin")
  mkdirSync(bin)
  /** @param {string} name @param {string[]} lines */
  const tool = (name, lines) => {
    writeFileSync(join(bin, name), ["#!/bin/sh", ...lines, ""].join("\n"))
    chmodSync(join(bin, name), 0o755)
  }
  tool("node", [
    `echo "$*" >> "${out}/node-args"`,
    'case "$1" in',
    "  scripts/lib/preflight.mjs) exit 0 ;;",
    `  scripts/deploy/main.mjs) ${fake.body ?? "exit 0"} ;;`,
    "esac",
  ])
  for (const c of ["render", "vercel", "gh"])
    if (!fake.missing?.includes(c)) tool(c, ["exit 0"])
  if (!fake.missing?.includes("docker"))
    tool("docker", [fake.docker ?? "exit 0"])
  const hooks = join(out, ".claude/hooks")
  mkdirSync(hooks, { recursive: true })
  writeFileSync(
    join(hooks, "notify-done.sh"),
    `#!/bin/sh\necho "$1 $2" >> "${out}/notified"\n`,
  )
  chmodSync(join(hooks, "notify-done.sh"), 0o755)
  const r = spawnSync("bash", ["scripts/deploy/run.sh", ...args], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 60_000,
    env: cleanEnv({
      PATH: `${bin}:/usr/bin:/bin`,
      DEPLOY_OUT_DIR: out,
      HOME: out,
      BROWSER_LOCK: join(out, "browser.lock"),
    }),
  })
  const name =
    args[0] === "check" ? `check-deploy-${args[1]}` : `deploy-${args[0]}`
  return {
    r,
    sum: readOr(join(out, `${name}.txt`)),
    args: readOr(join(out, "node-args")),
    notified: readOr(join(out, "notified")).split("\n").filter(Boolean),
    locked: existsSync(join(out, "browser.lock")),
  }
}

describe("T-120 T-123 배포 실행기 run.sh", () => {
  it("쓸 명령이 없음 → 「판정: 중단 — 시작 전 확인」 · 몸을 돌리지 않음 · 알림 한 번", () => {
    const x = run(["prod"], { missing: ["vercel"] })
    assert.equal(x.r.status, 1)
    assert.match(x.sum.split("\n")[0] ?? "", /^판정: 중단 — 시작 전 확인/)
    assert.match(x.sum, /명령 vercel 없음/)
    assert.ok(!x.args.includes("scripts/deploy/main.mjs"), "몸을 돌리지 않음")
    assert.equal(x.notified.length, 1)
  })

  it("env인데 Docker에 닿지 않음 → 「중단」 · 몸을 돌리지 않음", () => {
    const x = run(["env"], { docker: "exit 1" })
    assert.equal(x.r.status, 1)
    assert.match(x.sum.split("\n")[0] ?? "", /^판정: 중단 — 시작 전 확인/)
    assert.match(x.sum, /Docker에 닿지 않음/)
    assert.ok(!x.args.includes("scripts/deploy/main.mjs"))
  })

  it("check local은 Render CLI 없이 돎 · 브라우저 꼴이라 기계 자물쇠를 쥠", () => {
    const x = run(["check", "local"], {
      missing: ["render", "vercel", "gh", "docker"],
    })
    assert.equal(x.r.status, 0)
    assert.match(x.args, /scripts\/deploy\/main\.mjs check local/)
    assert.ok(x.locked, "자물쇠 파일")
  })

  it("몸이 0 → 「판정: 통과」 · 요약 줄이 요약에 · 지문 · 알림 한 번 · prod는 자물쇠 없음", () => {
    const x = run(["prod"], {
      body: 'printf "✓ Render /healthz 커밋 = HEAD\\n" > "$DEPLOY_OUT"; exit 0',
    })
    assert.equal(x.r.status, 0)
    const lines = x.sum.split("\n")
    assert.match(lines[0] ?? "", /^판정: 통과/)
    assert.match(lines[1] ?? "", /deploy-prod · .* 트리 [0-9a-f]{12}/)
    assert.match(x.sum, /✓ Render \/healthz 커밋 = HEAD/)
    assert.ok(!x.locked)
    assert.equal(x.notified.length, 1)
    assert.match(x.notified[0] ?? "", /^deploy-prod /)
  })

  it("몸이 1 → 「판정: 실패」 · 요약 줄이 있으면 그것을", () => {
    const x = run(["check", "after"], {
      body: 'printf "✗ D4 — 오류 줄 1\\n" > "$DEPLOY_OUT"; exit 1',
    })
    assert.equal(x.r.status, 1)
    assert.match(x.sum.split("\n")[0] ?? "", /^판정: 실패/)
    assert.match(x.sum, /✗ D4 — 오류 줄 1/)
    assert.ok(x.locked)
    assert.equal(x.notified.length, 1)
  })

  it("요약 줄 없이 멈춤 → 출력 끝을 붙이되 메일 · Render 토큰 꼴은 가림", () => {
    const x = run(["check", "before"], {
      body: `echo "로그인: ${FAKE_MAIL} 토큰 ${FAKE_TOKEN}"; exit 1`,
    })
    assert.equal(x.r.status, 1)
    assert.match(x.sum, /로그인: <메일> 토큰 <토큰>/)
    assert.ok(!x.sum.includes(FAKE_MAIL) && !x.sum.includes(FAKE_TOKEN), x.sum)
  })

  it("남은 일을 못 쓰게 하는 실패(Chrome 못 뜸) → 「판정: 중단 — check-deploy-after」", () => {
    const x = run(["check", "after"], {
      body: 'echo "Error: Failed to launch the browser process"; exit 1',
    })
    assert.equal(x.r.status, 1)
    assert.match(x.sum.split("\n")[0] ?? "", /^판정: 중단 — check-deploy-after/)
    assert.equal(x.notified.length, 1)
  })

  it("모르는 할 일 → 쓰는 법 · 종료 2", () => {
    const x = run(["nope"])
    assert.equal(x.r.status, 2)
  })
})
