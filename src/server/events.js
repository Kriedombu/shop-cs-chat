// 이벤트 기록 쓰기(docs/spec/data-model.md 「이벤트 기록」 · REQ-14)
//   화면에 보이는 상태를 바꾸는 쓰기는 이 함수로 같은 트랜잭션 안에서 이벤트를 남긴다 — 트랜잭션 밖에서 부르면 던진다
//   읽기(SSE · 스냅샷)와 커밋 뒤 구독자 알림은 B5가 더한다

/** @typedef {"message.created" | "conversation.status" | "conversation.read"} EventType */

/**
 * @param {import("node:sqlite").DatabaseSync} db
 * @param {{ tenantId: string, conversationId: string | null, type: EventType, scope?: "agent" | "visitor", data: Record<string, unknown>, at: string }} e
 * @returns {number} seq
 */
export function writeEvent(db, e) {
  if (!db.isTransaction)
    throw new Error("이벤트는 상태 변경과 같은 트랜잭션 안에서만 쓴다")
  const r = db
    .prepare(
      "INSERT INTO event (tenant_id, conversation_id, scope, type, data, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .run(
      e.tenantId,
      e.conversationId,
      e.scope ?? "agent",
      e.type,
      JSON.stringify(e.data),
      e.at,
    )
  return Number(r.lastInsertRowid)
}
