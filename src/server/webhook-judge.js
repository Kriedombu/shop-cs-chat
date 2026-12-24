// 웹훅 판정 — DB를 모르는 순수 함수(docs/spec/data-model.md 「웹훅 상태 전이 표와 충돌 규칙」 · REQ-20 · T-101)
//   전이 표는 이 파일의 TRANSITIONS 하나 — 단위 시험이 명세 표와 칸마다 같은지 본다
//   판정 규칙 W01 – W06은 위에서부터 처음 맞는 줄 하나(같은 이벤트 → 버전 낮음 → 같은 버전 같은 상태 → 같은 버전 다른 상태 → 높은 버전 표 밖 → 반영)
//   「없음」(대화가 아직 없음)에는 지금 버전이 없어 W02 – W04를 건너뜀: 대기면 반영 · 처리 중 · 완료면 기록만(README N55)
//   「지금」은 상담원이 바꾼 상태를 포함하고, 버전은 마지막 반영(applied)의 것(README N2)

/** @typedef {"waiting" | "in_progress" | "done"} Status */
/** @typedef {"accept" | "same" | "missing"} Cell 받음 · 같은 상태 · 전이 표에 없음 */
/** @typedef {"applied" | "duplicate" | "stale" | "same" | "conflict" | "not_allowed"} Result */
/** @typedef {"W01" | "W02" | "W03" | "W04" | "W05" | "W06"} Rule */

export const STATUSES = /** @type {const} */ ([
  "waiting",
  "in_progress",
  "done",
])

/** 전이 표 — 지금(없음 · 대기 · 처리 중 · 완료) × 들어온 것(대기 · 처리 중 · 완료) */
export const TRANSITIONS =
  /** @type {Readonly<Record<"none" | Status, Readonly<Record<Status, Cell>>>>} */ ({
    none: { waiting: "accept", in_progress: "missing", done: "missing" },
    waiting: { waiting: "same", in_progress: "accept", done: "accept" },
    in_progress: { waiting: "accept", in_progress: "same", done: "accept" },
    done: { waiting: "accept", in_progress: "missing", done: "same" },
  })

/** @type {Readonly<Record<Rule, Result>>} */
export const RESULT_OF = {
  W01: "duplicate",
  W02: "stale",
  W03: "same",
  W04: "conflict",
  W05: "not_allowed",
  W06: "applied",
}

/**
 * @param {{
 *   seen: boolean,
 *   current: { status: Status, version: number } | null,
 *   incoming: { status: Status, version: number },
 * }} o seen — 같은 고객사 · 채널에 같은 이벤트 ID가 이미 있음 · current — 그 문의의 대화(없으면 null)
 * @returns {{ rule: Rule, result: Result }}
 */
export function judge({ seen, current, incoming }) {
  /** @param {Rule} rule */
  const out = (rule) => ({ rule, result: RESULT_OF[rule] })
  if (seen) return out("W01")
  if (!current)
    return out(TRANSITIONS.none[incoming.status] === "accept" ? "W06" : "W05")
  if (incoming.version < current.version) return out("W02")
  if (incoming.version === current.version)
    return out(incoming.status === current.status ? "W03" : "W04")
  return out(
    TRANSITIONS[current.status][incoming.status] === "missing" ? "W05" : "W06",
  )
}
