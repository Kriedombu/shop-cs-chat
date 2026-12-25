#!/usr/bin/env node
// 재현 장면(순서 B9 · 결정 D-044 P1) — 사고 하나를 실제 서버 · Chrome으로 일으켜 로그(추적 칸) · 데이터(직접 쓴 SQL) · 화면(PNG)을 남긴다
//   이 파일이 놓인 트리(옛 꼴 worktree 또는 지금 코드)의 코드로 돈다 · 장면 몸은 scripts/repro/scenes/<사고>.mjs
//   쓰는 법: node scripts/repro/scenario.mjs <사고> <old|new> <결과 JSON> <화면 폴더>
//   결과 JSON: { incident: 사고가 났는지, summary: 요약 줄, shots: 화면 파일 } — 판정은 reproduce.mjs(옛 꼴은 사고가 나야 · 지금 코드는 나지 않아야)
import { writeFileSync } from "node:fs"
import { INCIDENTS } from "./incidents.mjs"
import { createRecord } from "./kit.mjs"

const [NAME = "", WHICH = "", OUT = "", SHOTS = ""] = process.argv.slice(2)
if (!(NAME in INCIDENTS) || !["old", "new"].includes(WHICH) || !OUT || !SHOTS) {
  console.error(
    `쓰는 법: scenario.mjs <${Object.keys(INCIDENTS).join("|")}> <old|new> <결과 JSON> <화면 폴더>`,
  )
  process.exit(2)
}
const which = /** @type {"old" | "new"} */ (WHICH)
const rec = createRecord({ name: NAME, which, shots: SHOTS })
/** @type {{ run: (rec: ReturnType<typeof createRecord>, which: "old" | "new") => Promise<{ incident: boolean }> }} */
const scene = await import(`./scenes/${NAME}.mjs`)
const { incident } = await scene.run(rec, which)
writeFileSync(
  OUT,
  JSON.stringify({ incident, summary: rec.summary, shots: rec.files }),
)
// 띄운 서버 · Chrome이 남아도 끝냄(장면 몸이 finally에서 끔 — 혹시 남은 손잡이 때문에 멈추지 않게)
process.exit(0)
