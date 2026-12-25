// 브라우저 점검의 판정 — 데모 A scripts/browser-check/limits.mjs와 같은 꼴(읽고 옮김)
//   결함 줄 가운데 「알려진 한계」(결정 · 재현 기록에 까닭을 적은 것)는 줄 모양이 그대로일 때만 「한계」로 바꿔 종료 코드에서 뺀다.
//   모양이 달라지면(새 화면 · 다른 수치) 다시 결함으로 남는다. LIMITS=0이면 한계를 쓰지 않는다(전체 보기 · 위반 주입)

/** @typedef {"통과" | "결함" | "확인 못 함" | "관찰" | "한계"} Verdict */
/** @typedef {{ id: string, engine: string, verdict: Verdict, detail: string }} Result */

/**
 * 알려진 한계 — id(점검 이름 앞부분) · 엔진(없으면 모두) · 결함 줄이 맞아야 할 꼴 · 근거
 * @type {{ id: string, engine?: string, match: RegExp, why: string }[]}
 */
export const KNOWN_LIMITS = []

/**
 * @param {string} id @param {string} engine @param {Verdict} verdict @param {string} detail
 * @param {{ known?: typeof KNOWN_LIMITS, useLimits?: boolean }} [opts]
 * @returns {{ verdict: Verdict, detail: string }}
 */
export function classify(id, engine, verdict, detail, opts = {}) {
  const known = opts.known ?? KNOWN_LIMITS
  const useLimits = opts.useLimits ?? process.env.LIMITS !== "0"
  if (verdict !== "결함" || !useLimits) return { verdict, detail }
  const k = known.find(
    (x) =>
      id.startsWith(x.id) &&
      (!x.engine || x.engine === engine) &&
      x.match.test(detail),
  )
  return k
    ? { verdict: "한계", detail: `${detail} — 알려진 한계(${k.why})` }
    : { verdict, detail }
}

/** 결함 · 확인 못 함이 하나라도 있으면 문제 @param {Result[]} results */
export const failing = (results) =>
  results.filter((r) => r.verdict === "결함" || r.verdict === "확인 못 함")

/**
 * 점검 × 엔진 표(마크다운). 칸에는 판정 · 줄이 여럿이면 판정별 수
 * @param {Result[]} results @param {string[]} engines
 */
export function table(results, engines) {
  const ids = [...new Set(results.map((r) => r.id))]
  const order = /** @type {Verdict[]} */ ([
    "결함",
    "확인 못 함",
    "한계",
    "관찰",
    "통과",
  ])
  const cell = (/** @type {string} */ id, /** @type {string} */ e) => {
    const rs = results.filter((r) => r.id === id && r.engine === e)
    if (!rs.length) return "—"
    /** @type {Partial<Record<Verdict, number>>} */
    const n = {}
    for (const r of rs) n[r.verdict] = (n[r.verdict] ?? 0) + 1
    return order
      .filter((v) => n[v])
      .map((v) => {
        const name = v === "결함" ? "**결함**" : v
        return rs.length === 1 ? name : `${name} ${n[v]}`
      })
      .join(" · ")
  }
  return [
    `| 점검 | ${engines.join(" | ")} |`,
    `| --- | ${engines.map(() => "---").join(" | ")} |`,
    ...ids.map(
      (id) => `| ${id} | ${engines.map((e) => cell(id, e)).join(" | ")} |`,
    ),
  ].join("\n")
}
