#!/usr/bin/env node
// 재현 실행기 몸(scripts/repro/run.sh가 부름 · 순서 B9 · 결정 D-044 P1) — 판정은 reproduce.mjs
//   node scripts/repro/run.mjs <사고|all>
//   환경 변수: REPRO_OUT(요약 줄을 쓸 파일 — run.sh가 요약에 붙임) · REPRO_LOG(명령 출력 전체) · REPRO_WT(옛 꼴 worktree — 기본 ~/.cache/shop-cs-chat/repro-wt)
//   종료 코드: 0 모두 재현됨 · 1 재현 안 됨 · 장면 · 초록이 아님 · 2 쓰는 법 · 3 중단(남은 단계를 못 씀 — 첫 줄 「중단 — 단계 — 걸린 줄」)
import { spawnSync } from "node:child_process"
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { INCIDENTS } from "./incidents.mjs"
import { reproduce } from "./reproduce.mjs"

const ROOT = join(import.meta.dirname, "../..")
const NAME = process.argv[2] ?? ""
const OUT = process.env.REPRO_OUT ?? ""
const LOG = process.env.REPRO_LOG ?? ""
if (!(NAME === "all" || NAME in INCIDENTS) || !OUT || !LOG) {
  console.error(
    `쓰는 법: REPRO_OUT=<요약> REPRO_LOG=<기록> run.mjs <${[...Object.keys(INCIDENTS), "all"].join(" · ")}>`,
  )
  process.exit(2)
}
// 옛 꼴 worktree — 레포 밖(빌드 도구가 바깥 레포를 뿌리로 잡지 않게) · 의존성 · 빌드는 남겨 다음 실행을 빠르게
const WT =
  process.env.REPRO_WT ?? join(homedir(), ".cache/shop-cs-chat/repro-wt")
const TMP = join(ROOT, ".test-tmp/repro")
const SHOTS = join(ROOT, "docs/repro")
mkdirSync(SHOTS, { recursive: true })

/** @type {string[]} */
const lines = []
/** @param {string} [s] */
const say = (s = "") => {
  lines.push(s)
  console.log(s)
}

/** @type {import("./reproduce.mjs").Exec} */
const exec = (title, cmd, args, o = {}) => {
  const t0 = Date.now()
  const r = spawnSync(cmd, args, {
    cwd: o.cwd ?? ROOT,
    env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
    input: o.input,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  })
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}${r.error ? `\n${r.error.message}` : ""}`
  const sec = Math.round((Date.now() - t0) / 1000)
  appendFileSync(
    LOG,
    `===== ${title} (${o.cwd ?? ROOT}): ${cmd} ${args.join(" ")}\n${out}\n종료 코드 ${r.status} · ${sec}초\n`,
  )
  return { code: r.status ?? 1, out, sec }
}

const names = NAME === "all" ? Object.keys(INCIDENTS) : [NAME]
const { verdicts, stop } = reproduce({
  names,
  incidents: INCIDENTS,
  exec,
  root: ROOT,
  wt: WT,
  tmp: TMP,
  shots: SHOTS,
  reporter: join(ROOT, "scripts/repro/reporter.mjs"),
  say,
})
writeFileSync(OUT, `${lines.join("\n")}\n`)
if (stop) {
  // 첫 줄로 — run.sh가 「판정: 중단」의 까닭으로 씀
  console.log(`중단 — ${stop.message}`)
  process.exit(3)
}
const pass = verdicts.length > 0 && verdicts.every((v) => v.endsWith("재현됨"))
console.log(`사고 ${verdicts.length} · ${verdicts.join(" · ")}`)
process.exit(pass ? 0 : 1)
