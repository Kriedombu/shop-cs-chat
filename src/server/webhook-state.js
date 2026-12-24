// 웹훅 충돌 · 기록 읽기(docs/spec/api.md 「대화 상세」 `review` · `webhookLog[]` · 스냅샷 · 이벤트 `webhook.logged`)
//   inbox.js(요약 · 상세 · 스냅샷)와 webhook.js(받기)가 함께 씀 — DB 읽기만이라 둘 다 이 파일을 가져온다(서로 가져오지 않게)

/** @typedef {import("node:sqlite").DatabaseSync} DB */

/** 상세 · 스냅샷의 웹훅 기록 수(README 정한 값 「웹훅」) */
export const WEBHOOK_LOG_MAX = 20

/** 요약 칸 `needsReview`의 SQL(대화 별칭 c) */
export const NEEDS_REVIEW_COL =
  "EXISTS (SELECT 1 FROM webhook_review r WHERE r.conversation_id = c.id AND r.resolved_at IS NULL) AS needs_review"

/** 풀리지 않은 충돌 → 응답 칸(api.md 「대화 상세」 `review`) @param {any} r */
export const reviewOut = (r) =>
  r
    ? {
        currentStatus: r.current_status,
        incomingStatus: r.incoming_status,
        version: r.version,
        receivedAt: r.created_at,
      }
    : null

/** 웹훅 기록 줄 → 응답 칸(`webhookLog[]` · 이벤트 `webhook.logged`) @param {any} r */
export const logOut = (r) => ({
  eventId: r.event_id,
  version: r.version,
  status: r.status,
  result: r.result,
  receivedAt: r.received_at,
})

/** @param {DB} db @param {string} conversationId */
export const openReview = (db, conversationId) =>
  reviewOut(
    db
      .prepare(
        "SELECT * FROM webhook_review WHERE conversation_id = ? AND resolved_at IS NULL",
      )
      .get(conversationId),
  )

/** 대화 하나의 웹훅 기록 — 받은 차례 · 최근 20 @param {DB} db @param {string} conversationId */
export const webhookLogOf = (db, conversationId) =>
  /** @type {any[]} */ (
    db
      .prepare(
        `SELECT event_id, version, status, result, received_at FROM webhook_event
         WHERE conversation_id = ? ORDER BY received_at DESC, rowid DESC LIMIT ${WEBHOOK_LOG_MAX}`,
      )
      .all(conversationId)
  )
    .reverse()
    .map(logOut)

/**
 * 고객사 대화 전부의 충돌 · 웹훅 기록(스냅샷 — 한 읽기 트랜잭션 안에서 부름)
 * @param {DB} db @param {string} tenantId
 * @returns {{ reviews: Map<string, ReturnType<typeof reviewOut>>, logs: Map<string, ReturnType<typeof logOut>[]> }}
 */
export function webhookStateOf(db, tenantId) {
  /** @type {Map<string, ReturnType<typeof reviewOut>>} */
  const reviews = new Map()
  for (const r of /** @type {any[]} */ (
    db
      .prepare(
        "SELECT * FROM webhook_review WHERE tenant_id = ? AND resolved_at IS NULL",
      )
      .all(tenantId)
  ))
    reviews.set(r.conversation_id, reviewOut(r))
  /** @type {Map<string, ReturnType<typeof logOut>[]>} */
  const logs = new Map()
  for (const r of /** @type {any[]} */ (
    db
      .prepare(
        `SELECT conversation_id, event_id, version, status, result, received_at FROM (
           SELECT *, rowid AS rid, ROW_NUMBER() OVER (PARTITION BY conversation_id ORDER BY received_at DESC, rowid DESC) AS n
           FROM webhook_event WHERE tenant_id = ? AND conversation_id IS NOT NULL
         ) WHERE n <= ${WEBHOOK_LOG_MAX} ORDER BY received_at, rid`,
      )
      .all(tenantId)
  )) {
    const list = logs.get(r.conversation_id) ?? []
    list.push(logOut(r))
    logs.set(r.conversation_id, list)
  }
  return { reviews, logs }
}
