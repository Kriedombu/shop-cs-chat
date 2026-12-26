// 브라우저 점검 실행 — 엔진마다 점검 목록 전부 · 결과 표 · 만든 대화를 닫음(결정 D-047)
//   부르는 곳: scripts/deploy/check.mjs — local(배포 전 · 로컬 서버 · 원문 「W7 배포 전에 엔진 셋으로 한 번」) · after(공개 주소 · 계획 B10)
//   환경 변수: ENGINES(기본 「chromium firefox webkit」) · ONLY(점검 이름 앞부분 · 쉼표) · LIMITS=0(알려진 한계 안 씀)
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { call, login as apiLogin } from "../deploy/probe.mjs"
import { CHECKS, runCheck } from "./checks.mjs"
import {
  authState,
  ENGINES,
  launchEngine,
  LOGIN_BUDGET,
  loginBurst,
  short,
} from "./kit.mjs"
import { classify, failing, table } from "./limits.mjs"

/** 원문의 사람 몫 · 게이트 몫 — 여기서 돌리지 않음(표 아래 · 협업 요청) */
export const HUMAN = [
  "5 한글 조합 중 Enter — 사람(실제 입력기)",
  "7 키보드 — 초점 표시 눈 판정은 사람(자동은 outline · box-shadow 유무만)",
  "8 다른 창에서 이미 바뀐 상태로 누르기 — 게이트(늦게 온 응답 · 충돌 띠 e2e)",
  "13 다크 · 고대비 — 그림 눈 판정은 사람",
  "16 아이폰 사파리 · 안드로이드 크롬 실기기 — 사람(확대 · 키보드 가림 · 주소창 · 길게 눌러 새 탭)",
  "17 화면 읽기 프로그램 — 사람 · 게이트(axe 구조)",
]

/**
 * @param {import("./kit.mjs").Base} base
 * @param {{ secure: boolean, dir: string, say: (line: string) => void }} o
 * @returns {Promise<{ problems: string[], changed: string[] }>}
 */
export async function runChecklist(base, o) {
  const engines = /** @type {import("./kit.mjs").Engine[]} */ (
    (process.env.ENGINES ?? ENGINES.join(" ")).split(/[\s,]+/).filter(Boolean)
  )
  for (const e of engines)
    if (!(/** @type {readonly string[]} */ (ENGINES).includes(e)))
      throw new Error(`모르는 엔진: ${e}`)
  const only = (process.env.ONLY ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean)
  const checks = only.length
    ? CHECKS.filter((c) => only.some((p) => c.id.startsWith(p)))
    : CHECKS
  mkdirSync(o.dir, { recursive: true })
  /** @type {import("./limits.mjs").Result[]} */
  const results = []
  /** @type {string[]} */
  const created = []
  for (const engine of engines) {
    const t0 = Date.now()
    let browser
    try {
      browser = await launchEngine(engine)
    } catch (e) {
      results.push({
        id: "엔진 띄우기",
        engine,
        verdict: "확인 못 함",
        detail: short(e),
      })
      continue
    }
    /** @type {number[]} */
    const logins = []
    try {
      let auth
      try {
        logins.push(Date.now())
        auth = await authState(browser, base)
      } catch (e) {
        results.push({
          id: "공용 로그인",
          engine,
          verdict: "확인 못 함",
          detail: short(e),
        })
        continue
      }
      for (const c of checks) {
        const lines = await runCheck(c, {
          browser,
          engine,
          base,
          dir: o.dir,
          secure: o.secure,
          created,
          auth,
          logins,
        })
        for (const l of lines)
          results.push({
            id: c.id,
            engine,
            ...classify(c.id, engine, l.verdict, l.detail),
          })
      }
      // 점검 도구가 로그인 빈도 한도에 다가가면 결함 — 한도에 걸린 점검은 「확인 못 함」으로 멈추므로 그 전에 알림
      const burst = loginBurst(logins)
      results.push({
        id: "도구 로그인 빈도",
        engine,
        verdict: burst <= LOGIN_BUDGET ? "통과" : "결함",
        detail: `1분 창 로그인 최대 ${burst}번(예산 ${LOGIN_BUDGET} — 서버 한도 20의 절반) · 모두 ${logins.length}번`,
      })
    } finally {
      await browser.close().catch(() => {})
    }
    o.say(`· 브라우저 점검 ${engine} ${Math.round((Date.now() - t0) / 1000)}초`)
  }
  // 만든 대화를 닫음(완료) — 공개 데모 자료가 쌓이지 않게
  /** @type {string[]} */
  const changed = []
  for (const t of /** @type {const} */ (["a", "b"])) {
    const { jar, r } = await apiLogin(base, t)
    if (r.status !== 200) continue
    for (const id of created) {
      const s = await call(base, `/api/inbox/conversations/${id}/status`, {
        method: "POST",
        body: { status: "done" },
        jar,
      })
      if (s.status === 200) changed.push(`닫음(완료) ${id}`)
    }
  }
  const md = [
    `# 브라우저 점검 — ${new Date().toISOString()} · ${base.server}`,
    "",
    table(results, engines),
    "",
    "## 줄",
    "",
    ...results.map(
      (r) => `- [${r.engine}] ${r.verdict} · ${r.id} — ${r.detail}`,
    ),
    "",
    "## 여기서 돌리지 않는 것",
    "",
    ...HUMAN.map((h) => `- ${h}`),
    "",
  ].join("\n")
  writeFileSync(join(o.dir, "summary.md"), md)
  writeFileSync(
    join(o.dir, "results.json"),
    `${JSON.stringify(results, null, 2)}\n`,
  )
  for (const r of results)
    if (r.verdict === "관찰" || r.verdict === "한계")
      o.say(`· [${r.engine}] ${r.verdict} ${r.id} — ${r.detail}`)
  o.say(
    `· 브라우저 점검 표 ${join(o.dir, "summary.md")} · 만든 대화 ${created.length} · 닫음 ${changed.length}`,
  )
  return {
    problems: failing(results).map(
      (r) => `[${r.engine}] ${r.verdict} ${r.id} — ${r.detail}`,
    ),
    changed,
  }
}
