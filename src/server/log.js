// 서버 로그 — 한 줄에 JSON 하나. 사람이 읽는 msg와 기계가 거르는 event를 함께 둔다
// 모든 줄의 칸은 늘 같다(원문 9번 「데모 A와 같은 추적 칸」 · exceptions.md 「로그 추적 칸」 · README N63 · T-119):
//   t · level · event · msg · 추적 칸 여덟 · detail — 이 차례 · 없는 칸은 null · 그 밖의 것은 detail 안
// 토큰 · 세션 · 되찾기 값 · 비밀 · 서명 · 쿼리 문자열은 부르는 쪽이 싣지 않는다(T-50 · T-119가 실제 줄에서 찾음)

/** 추적 칸 — 이 차례로 싣는다 */
export const TRACE_FIELDS = /** @type {const} */ ([
  "requestId",
  "tenantId",
  "conversationId",
  "eventId",
  "generation",
  "errorType",
  "retry",
  "recoveredAt",
])

/** 모든 줄의 칸(차례 그대로) */
export const LINE_FIELDS = /** @type {const} */ ([
  "t",
  "level",
  "event",
  "msg",
  ...TRACE_FIELDS,
  "detail",
])

/**
 * @typedef {Partial<Record<(typeof TRACE_FIELDS)[number], unknown>> & Record<string, unknown>} Fields
 * @typedef {{ info: (event: string, msg: string, fields?: Fields) => void, error: (event: string, msg: string, fields?: Fields) => void }} Log
 */

/**
 * @param {(line: string) => void} [write]
 * @param {{ generation?: string }} [context] 줄마다 읽는 공통 값 — 세대는 뜰 때 정해지므로 main이 채운다(칸에 값이 있으면 칸이 이김)
 * @returns {Log}
 */
export function createLog(
  write = (line) => process.stdout.write(line),
  context = {},
) {
  /** @param {"info" | "error"} level @param {string} event @param {string} msg @param {Fields} fields */
  const emit = (level, event, msg, fields) => {
    const rest = { ...fields }
    /** @type {Record<string, unknown>} */
    const line = { t: new Date().toISOString(), level, event, msg }
    for (const k of TRACE_FIELDS) {
      line[k] = rest[k] ?? null
      delete rest[k]
    }
    line.generation ??= context.generation ?? null
    line.detail = Object.keys(rest).length ? rest : null
    write(JSON.stringify(line) + "\n")
  }
  return {
    info: (event, msg, fields = {}) => emit("info", event, msg, fields),
    error: (event, msg, fields = {}) => emit("error", event, msg, fields),
  }
}
