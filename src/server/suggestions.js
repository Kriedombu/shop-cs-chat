// 답변 후보 API(docs/spec/api.md 「답변 후보」 · REQ-17 · 결정 D-038)
//   처리 순서: 빈도 한도(상담원마다 1분 10번 — 실패도 셈 · 429는 기록 안 함) → 같은 고객사 대화(아니면 404) → 모델 호출(트랜잭션 밖)
//   → suggestion_run · suggestion 기록 한 트랜잭션(실패도 result = failed · error_type) → 응답(계약 칸만 — 지시문 · 원본 응답 없음 · T-85)
//   이벤트는 쓰지 않는다 — 받은 상담원만 본다(보낸 글은 답장 API가 message.created로)
//   실제 모드 실패를 모의 후보로 바꾸지 않는다(원문 2장 5번 · T-84)
import { transaction } from "./db.js"
import { fail, guard } from "./gate.js"
import { newId } from "./ids.js"
import { AiError } from "./ai/live.js"
import { RECENT } from "./ai/suggest.js"

/** 답변 후보 빈도 한도 — 상담원마다 1분 10번(README 정한 값) */
export const SUGGEST_LIMIT = 10

/** 실패 까닭 → 응답(api.md 실패 표) @param {import("./ai/live.js").AiErrorType} t @returns {[number, "ai_unavailable" | "ai_timeout" | "ai_failed"]} */
export const failureOf = (t) =>
  t === "no_key" || t === "auth"
    ? [503, "ai_unavailable"]
    : t === "timeout"
      ? [504, "ai_timeout"]
      : [502, "ai_failed"]

/**
 * 모델에 넘길 대화(README N41 — 고객사 표시 이름 · 채널 · 손님 표시 · 최근 메시지 20개의 글쓴이 · 글만)
 * @param {import("node:sqlite").DatabaseSync} db @param {import("./gate.js").Session} s @param {string} id
 * @returns {import("./ai/mock.js").ConvInput | null}
 */
function conversationInput(db, s, id) {
  const c = /** @type {any} */ (
    db
      .prepare(
        `SELECT c.channel, c.customer_label, t.name AS tenant_name
         FROM conversation c JOIN tenant t ON t.id = c.tenant_id
         WHERE c.id = ? AND c.tenant_id = ?`,
      )
      .get(id, s.tenantId)
  )
  if (!c) return null
  const messages = /** @type {any[]} */ (
    db
      .prepare(
        `SELECT author, body FROM (
           SELECT author, body, created_at, id FROM message WHERE conversation_id = ?
           ORDER BY created_at DESC, id DESC LIMIT ${RECENT}
         ) ORDER BY created_at, id`,
      )
      .all(id)
  ).map((m) => ({ author: m.author, body: m.body }))
  return {
    customer: c.customer_label,
    channel: c.channel,
    tenantName: c.tenant_name,
    messages,
  }
}

/**
 * @param {import("express").Router} api
 * @param {{
 *   appOrigin: string,
 *   db: () => import("node:sqlite").DatabaseSync,
 *   now: () => number,
 *   limiter: ReturnType<typeof import("./gate.js").createLimiter>,
 *   suggester: ReturnType<typeof import("./ai/suggest.js").createSuggester>,
 *   mode: "mock" | "live",
 *   log?: import("./log.js").Log,
 * }} o
 */
export function mountSuggestions(
  api,
  { appOrigin, db, now, limiter, suggester, mode, log },
) {
  api.post(
    "/inbox/conversations/:id/suggestions",
    ...guard({
      appOrigin,
      db,
      now,
      auth: "session",
      limit: { limiter, key: (req) => `suggest:${req.session?.agentId}` },
      shape: {},
    }),
    async (req, res) => {
      const s = /** @type {import("./gate.js").Session} */ (
        /** @type {import("./gate.js").Req} */ (req).session
      )
      const id = String(req.params.id)
      const input = conversationInput(db(), s, id)
      if (!input) return fail(res, 404, "not_found")
      /** @type {Awaited<ReturnType<typeof suggester>> | null} */
      let out = null
      /** @type {import("./ai/live.js").AiErrorType | null} */
      let errorType = null
      const started = Date.now()
      try {
        out = await suggester(input)
      } catch (e) {
        if (!(e instanceof AiError)) throw e
        errorType = /** @type {import("./ai/live.js").AiErrorType} */ (e.type)
      }
      const runId = newId("sr")
      const at = new Date(now()).toISOString()
      const result = out ? (out.partial ? "partial" : "ok") : "failed"
      // 대화가 그 사이 없어질 수 없음(세대 안에서 대화는 지우지 않음) — 기록은 한 트랜잭션
      await transaction(db(), () => {
        db()
          .prepare(
            "INSERT INTO suggestion_run (id, tenant_id, conversation_id, agent_id, mode, result, error_type, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          )
          .run(
            runId,
            s.tenantId,
            id,
            s.agentId,
            out?.mode ?? mode,
            result,
            errorType,
            at,
          )
        for (const it of out?.items ?? [])
          db()
            .prepare(
              "INSERT INTO suggestion (run_id, idx, approach, body) VALUES (?, ?, ?, ?)",
            )
            .run(runId, it.index, it.approach, it.body)
      })
      if (!out) {
        const [status, error] = failureOf(
          /** @type {import("./ai/live.js").AiErrorType} */ (errorType),
        )
        if (log)
          log.info("suggest.failed", "답변 후보 실패 — 모의로 바꾸지 않음", {
            requestId: /** @type {import("./gate.js").Req} */ (req).requestId,
            tenantId: s.tenantId,
            runId,
            errorType,
          })
        return fail(res, status, error)
      }
      // 실제 호출 성공 — 토큰 수 · 걸린 시간(실행기 suggest:live 요약 · 비용). 글 · 지시문은 싣지 않음(T-85)
      if (log && out.usage)
        log.info("suggest.done", "답변 후보 — 실제 호출", {
          requestId: /** @type {import("./gate.js").Req} */ (req).requestId,
          tenantId: s.tenantId,
          runId,
          result,
          model: out.model,
          inputTokens: out.usage.input,
          outputTokens: out.usage.output,
          ms: Date.now() - started,
        })
      res.set("Cache-Control", "no-store")
      res.json({
        runId,
        mode: out.mode,
        items: out.items.map((it) => ({
          index: it.index,
          approach: it.approach,
          body: it.body,
        })),
        partial: out.partial,
      })
    },
  )
}
