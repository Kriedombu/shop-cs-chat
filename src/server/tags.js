// 자동 분류 결과 쓰기(docs/spec/data-model.md 「자동 분류」 · REQ-27 · 결정 D-049 P2 · P3)
//   새 문의를 만드는 세 곳(위젯 새 대화 · 스토어 · 이메일 새 문의 웹훅)은 tag_state = pending으로 넣고 conversation.created를 쓰기만 한다
//   여기서 커밋된 conversation.created를 받아 → 트랜잭션 밖에서 분류(모델 호출을 트랜잭션 안에 두지 않음 — README N9)
//   → 둘째 트랜잭션: 아직 pending인 대화만 tag · tag_state + 이벤트 conversation.tag(실패면 tag "failed" — 모의로 바꾸지 않음 · T-133)
//   둘째 트랜잭션이 실패해도 문의는 그대로(로그만) · 시드 대화는 이미 done이라 건너뜀(P6)
import { transaction } from "./db.js"
import { subscribe, writeEvent } from "./events.js"
import { AiError } from "./ai/live.js"

/**
 * 분류 재료 — 아직 분류하는 중인 대화만(채널 · 제목 · 첫 손님 글 · 고객사 표시 이름)
 * @param {import("node:sqlite").DatabaseSync} db @param {string} id
 * @returns {{ tenantId: string, input: import("./ai/tag.js").TagInput } | null}
 */
export function tagInputOf(db, id) {
  const r = /** @type {any} */ (
    db
      .prepare(
        `SELECT c.tenant_id, c.channel, c.subject, t.name AS tenant_name,
           (SELECT body FROM message m WHERE m.conversation_id = c.id AND m.author = 'customer'
            ORDER BY m.created_at, m.id LIMIT 1) AS first_body
         FROM conversation c JOIN tenant t ON t.id = c.tenant_id
         WHERE c.id = ? AND c.tag_state = 'pending'`,
      )
      .get(id)
  )
  if (!r) return null
  return {
    tenantId: r.tenant_id,
    input: {
      tenantName: r.tenant_name,
      channel: r.channel,
      subject: r.subject ?? null,
      body: r.first_body ?? "",
    },
  }
}

/**
 * @typedef {{
 *   db: () => import("node:sqlite").DatabaseSync,
 *   tagger: ReturnType<typeof import("./ai/tag.js").createTagger>,
 *   now: () => number,
 *   log?: import("./log.js").Log,
 * }} TagDeps
 */

/**
 * 대화 하나 분류 — 이미 끝났거나 없는 대화면 아무것도 하지 않음
 * @param {TagDeps} o @param {string} id
 */
export async function tagConversation({ db, tagger, now, log }, id) {
  const got = tagInputOf(db(), id)
  if (!got) return
  /** @type {import("../public/ui/tags.js").Tag | null} */
  let tag = null
  /** @type {string | null} */
  let errorType = null
  /** @type {Awaited<ReturnType<typeof tagger>> | null} */
  let out = null
  const started = Date.now()
  try {
    out = await tagger(got.input)
    tag = out.tag
  } catch (e) {
    if (!(e instanceof AiError)) throw e
    errorType = String(e.type)
  }
  const at = new Date(now()).toISOString()
  const changed = await transaction(db(), () => {
    const r = db()
      .prepare(
        "UPDATE conversation SET tag = ?, tag_state = ? WHERE id = ? AND tag_state = 'pending'",
      )
      .run(tag, tag ? "done" : "failed", id)
    if (!r.changes) return false
    writeEvent(db(), {
      tenantId: got.tenantId,
      conversationId: id,
      type: "conversation.tag",
      data: { conversationId: id, tag: tag ?? "failed" },
      at,
    })
    return true
  })
  if (!log || !changed) return
  if (errorType)
    log.info("tag.failed", "자동 분류 실패 — 모의로 바꾸지 않음", {
      tenantId: got.tenantId,
      conversationId: id,
      errorType,
    })
  else if (out?.usage)
    // 실제 호출 성공 — 토큰 수 · 걸린 시간(실행기 요약 · 비용). 글 · 지시문은 싣지 않음
    log.info("tag.done", "자동 분류 — 실제 호출", {
      tenantId: got.tenantId,
      conversationId: id,
      tag,
      model: out.model,
      inputTokens: out.usage.input,
      outputTokens: out.usage.output,
      ms: Date.now() - started,
    })
}

/**
 * 커밋된 새 문의를 받아 분류 시작 — 돌려준 stop으로 끊음 · idle()은 지금 도는 분류가 모두 끝날 때까지(시험 · 끄기)
 * @param {TagDeps} o
 */
export function startTagging(o) {
  /** @type {Set<Promise<void>>} */
  const running = new Set()
  const stop = subscribe((e) => {
    if (e.type !== "conversation.created" || !e.conversationId) return
    const p = tagConversation(o, e.conversationId)
      .catch((err) => {
        // 둘째 트랜잭션 실패 등 — 문의는 이미 커밋됨 · 그 대화는 「분류하는 중」으로 남음(T-133 꼴 밖 · 로그로 봄)
        if (o.log)
          o.log.error("tag.error", "자동 분류 결과를 쓰지 못함", {
            conversationId: e.conversationId,
            error: err instanceof Error ? err.message : String(err),
          })
        else process.emitWarning(err instanceof Error ? err : String(err))
      })
      .finally(() => running.delete(p))
    running.add(p)
  })
  return { stop, idle: () => Promise.all([...running]).then(() => {}) }
}
