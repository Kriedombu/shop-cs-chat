// 이벤트 기록 쓰기(docs/spec/data-model.md 「이벤트 기록」 · REQ-14)
//   화면에 보이는 상태를 바꾸는 쓰기는 이 함수로 같은 트랜잭션 안에서 이벤트를 남긴다 — 트랜잭션 밖에서 부르면 던진다
//   커밋 뒤 메모리 구독자 알림(data-model.md 「실시간 알림은 커밋 뒤」): 쓴 줄은 그 트랜잭션의 대기 목록에 두고
//   db.js transaction()이 COMMIT한 뒤에만 낸다(ROLLBACK이면 버림) — 이벤트를 받았다는 것이 저장됐다는 뜻이 되게
//   B4: 위젯 스트림(widget-stream.js)이 구독 · B5: 인박스 스트림 · 다시 붙기 · 재생 · 보존 정리

/** @typedef {"conversation.created" | "message.created" | "conversation.status" | "conversation.read"} EventType */
/** @typedef {{ seq: number, tenantId: string, conversationId: string | null, scope: "agent" | "visitor", type: EventType, data: Record<string, unknown> }} EventRow */

/** @type {WeakMap<import("node:sqlite").DatabaseSync, EventRow[]>} */
const pending = new WeakMap()
/** @type {Set<(e: EventRow) => void>} */
const listeners = new Set()

/**
 * 커밋된 이벤트 구독 — 돌려준 함수로 끊는다
 * @param {(e: EventRow) => void} fn
 */
export function subscribe(fn) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/** transaction()이 COMMIT 뒤에 부름 @param {import("node:sqlite").DatabaseSync} db */
export function publishCommitted(db) {
  const rows = pending.get(db)
  pending.delete(db)
  for (const e of rows ?? [])
    for (const fn of [...listeners])
      try {
        fn(e)
      } catch (err) {
        // 구독자(스트림 하나)의 오류는 그 연결 몫 — 이미 커밋된 쓰기와 다른 구독자를 막지 않는다
        process.emitWarning(err instanceof Error ? err : String(err))
      }
}

/** transaction()이 ROLLBACK 뒤에 부름 @param {import("node:sqlite").DatabaseSync} db */
export function dropPending(db) {
  pending.delete(db)
}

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
  const seq = Number(r.lastInsertRowid)
  const list = pending.get(db) ?? []
  list.push({
    seq,
    tenantId: e.tenantId,
    conversationId: e.conversationId,
    scope: e.scope ?? "agent",
    type: e.type,
    data: e.data,
  })
  pending.set(db, list)
  return seq
}
