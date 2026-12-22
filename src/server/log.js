// 서버 로그 — 한 줄에 JSON 하나. 사람이 읽는 msg와 기계가 거르는 event를 함께 둔다
// 추적 칸(요청 ID · 고객사 ID 등 — 원문 4장 9번)은 그 일을 만들 때 fields로 더한다

/** @typedef {{ info: (event: string, msg: string, fields?: Record<string, unknown>) => void, error: (event: string, msg: string, fields?: Record<string, unknown>) => void }} Log */

/**
 * @param {(line: string) => void} [write]
 * @returns {Log}
 */
export function createLog(write = (line) => process.stdout.write(line)) {
  /** @param {"info" | "error"} level @param {string} event @param {string} msg @param {Record<string, unknown>} fields */
  const emit = (level, event, msg, fields) =>
    write(
      JSON.stringify({
        t: new Date().toISOString(),
        level,
        event,
        msg,
        ...fields,
      }) + "\n",
    )
  return {
    info: (event, msg, fields = {}) => emit("info", event, msg, fields),
    error: (event, msg, fields = {}) => emit("error", event, msg, fields),
  }
}
