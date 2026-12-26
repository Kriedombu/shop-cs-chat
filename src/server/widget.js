// 위젯(방문자) API(docs/spec/api.md 「위젯 대화」 · 「되찾기」 · REQ-10 · REQ-11 · REQ-12)
//   고객사는 공개 식별자(새 대화 · 되찾기) 또는 토큰 행이 정한다 — 본문 · 머리글의 고객사 값은 읽지 않는다
//   기존 대화는 토큰이 묶인 대화 하나에만 닿는다(주소의 대화 ID가 토큰 행과 다르면 404 — T-41 · T-42)
//   토큰 · 되찾기 값은 암호용 난수 32바이트 · DB에는 SHA-256만 · 토큰이 실리는 곳은 새 대화 · 되찾기 응답 본문뿐(T-50 · T-51)
//   쿠키를 읽는 곳은 되찾기 하나(결정 D-004) — 그래서 CSRF는 되찾기만 막으면 된다(전용 머리글)
import { COPY } from "../copy.js"
import { transaction } from "./db.js"
import { writeEvent } from "./events.js"
import { cookieOf, fail, guard } from "./gate.js"
import { newId, newToken, sha256 } from "./ids.js"
import {
  BODY_MAX,
  chars,
  CLIENT_ID_MAX,
  MESSAGE_COLS,
  messageOut,
  summary,
  SUMMARY_SQL,
} from "./inbox.js"

export const RECOVER_COOKIE = "__Host-scs_rv"
/** 토큰 · 되찾기 쿠키 수명(초) — 7일(README 정한 값) */
export const VISITOR_MAX_AGE = 604_800
/** 빈도 한도(README 정한 값 · N30) — 새 대화 · 되찾기는 주소마다 각각 1분 10번 · 메시지는 토큰마다 1분 30번 */
export const OPEN_LIMIT = 10
export const RECOVER_LIMIT = 10
export const VISITOR_MESSAGE_LIMIT = 30
/** 고객사 대화 수 상한(README 정한 값 · E28) */
export const TENANT_CONVERSATION_MAX = 1000

/** @typedef {import("./gate.js").Visitor} Visitor @typedef {import("./gate.js").Req} Req */
/** @typedef {import("node:sqlite").DatabaseSync} DB */

/** 방문자에게 가는 메시지 칸 — 인박스 칸에서 viaSuggestion만 뺌(api.md 「위젯 대화」) @param {import("./inbox.js").MessageRow} m */
export const visitorMessage = (m) => {
  const rest = /** @type {Record<string, unknown>} */ ({ ...messageOut(m) })
  delete rest.viaSuggestion
  return rest
}

/** @param {string} value */
export const recoverCookie = (value) =>
  `${RECOVER_COOKIE}=${value}; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=${VISITOR_MAX_AGE}`

/** 공개 식별자 → 고객사 @param {DB} db @param {string} widgetId */
export const tenantOfWidget = (db, widgetId) =>
  /** @type {{ id: string, name: string } | undefined} */ (
    db.prepare("SELECT id, name FROM tenant WHERE widget_id = ?").get(widgetId)
  )

/** 그 고객사의 허용 출처 @param {DB} db @param {string} tenantId */
export const originsOf = (db, tenantId) =>
  /** @type {{ origin: string }[]} */ (
    db
      .prepare(
        "SELECT origin FROM tenant_origin WHERE tenant_id = ? ORDER BY origin",
      )
      .all(tenantId)
  ).map((r) => r.origin)

/** @param {DB} db @param {string} conversationId */
export const visitorMessages = (db, conversationId) =>
  /** @type {any[]} */ (
    db
      .prepare(
        `SELECT ${MESSAGE_COLS}
         FROM message m LEFT JOIN agent a ON a.id = m.agent_id
         WHERE m.conversation_id = ? ORDER BY m.created_at, m.id`,
      )
      .all(conversationId)
  ).map(visitorMessage)

/**
 * 새 토큰 한 줄 — 토큰 원문은 돌려주기만 하고 DB에는 해시만
 * @param {DB} db @param {{ visitorId: string, conversationId: string, tenantId: string }} o @param {number} nowMs
 */
function issueToken(db, { visitorId, conversationId, tenantId }, nowMs) {
  const token = newToken()
  db.prepare(
    `INSERT INTO visitor_token (token_hash, visitor_id, conversation_id, tenant_id, created_at, expires_at, revoked_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL)`,
  ).run(
    sha256(token),
    visitorId,
    conversationId,
    tenantId,
    new Date(nowMs).toISOString(),
    new Date(nowMs + VISITOR_MAX_AGE * 1000).toISOString(),
  )
  return token
}

/** 방문자 표시 이름 「방문자 #1234」(목록의 손님 칸 — 화면 표시용 · 고유하지 않아도 됨) */
const visitorLabel = () =>
  COPY.widget.visitorLabel(1000 + Math.floor(Math.random() * 9000))

/**
 * 새 대화 — 방문자(유효한 같은 고객사 토큰이면 그 방문자 · 아니면 새로 — README N28) · 토큰 · 대화 · 메시지 · 이벤트 둘을 한 트랜잭션
 * @param {DB} db @param {{ id: string }} tenant @param {Visitor | undefined} known
 * @param {{ body: string, clientId: string }} input @param {number} nowMs
 * @returns {Promise<{ full: true } | { conversationId: string, token: string, recover: string, message: ReturnType<typeof visitorMessage> }>}
 */
export async function openWidgetConversation(db, tenant, known, input, nowMs) {
  const at = new Date(nowMs).toISOString()
  return transaction(db, () => {
    const count = /** @type {{ n: number }} */ (
      db
        .prepare("SELECT COUNT(*) AS n FROM conversation WHERE tenant_id = ?")
        .get(tenant.id)
    ).n
    if (count >= TENANT_CONVERSATION_MAX) return { full: true }
    const recover = newToken()
    let visitorId
    if (known) {
      visitorId = known.visitorId
      db.prepare("UPDATE visitor SET recover_hash = ? WHERE id = ?").run(
        sha256(recover),
        visitorId,
      )
    } else {
      visitorId = newId("v")
      db.prepare(
        "INSERT INTO visitor (id, tenant_id, recover_hash, created_at) VALUES (?, ?, ?, ?)",
      ).run(visitorId, tenant.id, sha256(recover), at)
    }
    const conversationId = newId("c")
    db.prepare(
      `INSERT INTO conversation (id, tenant_id, channel, status, customer_label, visitor_id, external_id, subject, unread, tag_state, created_at, last_message_at)
       VALUES (?, ?, 'web', 'waiting', ?, ?, NULL, NULL, 1, 'pending', ?, ?)`,
    ).run(conversationId, tenant.id, visitorLabel(), visitorId, at, at)
    const mid = newId("m")
    const body = input.body.trim()
    db.prepare(
      "INSERT INTO message (id, conversation_id, tenant_id, author, agent_id, body, client_id, created_at) VALUES (?, ?, ?, 'customer', NULL, ?, ?, ?)",
    ).run(mid, conversationId, tenant.id, body, input.clientId, at)
    const token = issueToken(
      db,
      { visitorId, conversationId, tenantId: tenant.id },
      nowMs,
    )
    const sum = /** @type {any} */ (
      db.prepare(`${SUMMARY_SQL} WHERE c.id = ?`).get(conversationId)
    )
    writeEvent(db, {
      tenantId: tenant.id,
      conversationId,
      type: "conversation.created",
      // 웹 채팅은 새로 만들 때 이어진 주문이 없음(상담원이 연결 — B11)
      data: { ...summary(sum), order: null },
      at,
    })
    /** @type {import("./inbox.js").MessageRow} */
    const row = {
      id: mid,
      author: "customer",
      body,
      created_at: at,
      agent_name: null,
    }
    const message = messageOut(row)
    writeEvent(db, {
      tenantId: tenant.id,
      conversationId,
      type: "message.created",
      scope: "visitor",
      data: { conversationId, message },
      at,
    })
    return { conversationId, token, recover, message: visitorMessage(row) }
  })
}

/**
 * 손님 글 — 같은 clientId면 처음 것 · 메시지 · 대화(unread + 1 · 완료면 대기 — README N17) · 이벤트를 한 트랜잭션
 * @param {DB} db @param {Visitor} v @param {{ body: string, clientId: string }} input @param {string} at
 */
export async function visitorReply(db, v, input, at) {
  return transaction(db, () => {
    const c = /** @type {{ status: string } | undefined} */ (
      db
        .prepare(
          "SELECT status FROM conversation WHERE id = ? AND tenant_id = ?",
        )
        .get(v.conversationId, v.tenantId)
    )
    if (!c) return null
    const same = /** @type {any} */ (
      db
        .prepare(
          `SELECT ${MESSAGE_COLS}
           FROM message m LEFT JOIN agent a ON a.id = m.agent_id
           WHERE m.conversation_id = ? AND m.client_id = ?`,
        )
        .get(v.conversationId, input.clientId)
    )
    if (same) return { message: visitorMessage(same), created: false }
    const mid = newId("m")
    const body = input.body.trim()
    db.prepare(
      "INSERT INTO message (id, conversation_id, tenant_id, author, agent_id, body, client_id, created_at) VALUES (?, ?, ?, 'customer', NULL, ?, ?, ?)",
    ).run(mid, v.conversationId, v.tenantId, body, input.clientId, at)
    const next = c.status === "done" ? "waiting" : c.status
    db.prepare(
      "UPDATE conversation SET last_message_at = ?, unread = unread + 1, status = ? WHERE id = ?",
    ).run(at, next, v.conversationId)
    /** @type {import("./inbox.js").MessageRow} */
    const row = {
      id: mid,
      author: "customer",
      body,
      created_at: at,
      agent_name: null,
    }
    const message = messageOut(row)
    writeEvent(db, {
      tenantId: v.tenantId,
      conversationId: v.conversationId,
      type: "message.created",
      scope: "visitor",
      data: { conversationId: v.conversationId, message },
      at,
    })
    if (next !== c.status)
      writeEvent(db, {
        tenantId: v.tenantId,
        conversationId: v.conversationId,
        type: "conversation.status",
        data: { conversationId: v.conversationId, status: next },
        at,
      })
    return { message: visitorMessage(row), created: true }
  })
}

/**
 * 되찾기 — 쿠키 해시로 그 고객사의 방문자를 찾아 가장 최근 대화에 새 토큰 · 옛 토큰 없앰 · 되찾기 값도 새로(한 트랜잭션)
 * @param {DB} db @param {{ id: string }} tenant @param {string | undefined} cookieValue @param {number} nowMs
 */
export async function recoverVisitor(db, tenant, cookieValue, nowMs) {
  if (!cookieValue) return null
  const at = new Date(nowMs).toISOString()
  return transaction(db, () => {
    const v = /** @type {{ id: string } | undefined} */ (
      db
        .prepare(
          "SELECT id FROM visitor WHERE recover_hash = ? AND tenant_id = ?",
        )
        .get(sha256(cookieValue), tenant.id)
    )
    if (!v) return null
    const c = /** @type {{ id: string } | undefined} */ (
      db
        .prepare(
          "SELECT id FROM conversation WHERE visitor_id = ? ORDER BY last_message_at DESC, id DESC LIMIT 1",
        )
        .get(v.id)
    )
    if (!c) return null
    db.prepare(
      "UPDATE visitor_token SET revoked_at = ? WHERE visitor_id = ? AND revoked_at IS NULL",
    ).run(at, v.id)
    const recover = newToken()
    db.prepare("UPDATE visitor SET recover_hash = ? WHERE id = ?").run(
      sha256(recover),
      v.id,
    )
    const token = issueToken(
      db,
      { visitorId: v.id, conversationId: c.id, tenantId: tenant.id },
      nowMs,
    )
    return { conversationId: c.id, token, recover }
  })
}

/** 글 · clientId 입력 꼴(인박스 답장과 같은 값) */
const MESSAGE_SHAPE = {
  body: (/** @type {unknown} */ v) =>
    typeof v === "string" &&
    chars(v.trim()) >= 1 &&
    chars(v.trim()) <= BODY_MAX,
  clientId: (/** @type {unknown} */ v) =>
    typeof v === "string" && v.length >= 1 && v.length <= CLIENT_ID_MAX,
}

/**
 * @param {import("express").Router} api
 * @param {{
 *   appOrigin: string, db: () => DB, now: () => number,
 *   limiters: Record<"open" | "recover" | "message", ReturnType<typeof import("./gate.js").createLimiter>>,
 * }} o
 */
export function mountWidget(api, { appOrigin, db, now, limiters }) {
  const base = { appOrigin, db, now }
  const visitorOf = (/** @type {import("express").Request} */ req) =>
    /** @type {Req} */ (req).visitor

  api.post(
    "/w/:widgetId/conversations",
    ...guard({
      ...base,
      auth: "visitor?",
      limit: { limiter: limiters.open, key: (req) => `wopen:${req.ip}` },
      shape: MESSAGE_SHAPE,
    }),
    async (req, res) => {
      const tenant = tenantOfWidget(db(), String(req.params.widgetId))
      if (!tenant) return fail(res, 404, "not_found")
      // 다른 고객사의 토큰을 들고 온 새 대화는 거절(T-41) — 쇼핑몰마다 저장소가 나뉘어 정상 위젯은 그런 토큰을 갖지 않는다
      const known = visitorOf(req)
      if (known && known.tenantId !== tenant.id)
        return fail(res, 404, "not_found")
      const out = await openWidgetConversation(
        db(),
        tenant,
        known,
        /** @type {Req} */ (req).input,
        now(),
      )
      if ("full" in out) return fail(res, 429, "tenant_full")
      res.set({
        "Set-Cookie": recoverCookie(out.recover),
        "Cache-Control": "no-store",
      })
      res.status(201).json({
        conversationId: out.conversationId,
        token: out.token,
        message: out.message,
      })
    },
  )

  api.post(
    "/w/conversations/:id/messages",
    ...guard({
      ...base,
      auth: "visitor",
      limit: {
        limiter: limiters.message,
        key: (req) => `wmsg:${req.visitor?.tokenHash}`,
      },
      shape: MESSAGE_SHAPE,
    }),
    async (req, res) => {
      const v = /** @type {Visitor} */ (visitorOf(req))
      // 토큰이 묶인 대화가 아니면 남의 대화가 있는지 알리지 않는다(T-41 · T-42)
      if (String(req.params.id) !== v.conversationId)
        return fail(res, 404, "not_found")
      const out = await visitorReply(
        db(),
        v,
        /** @type {Req} */ (req).input,
        new Date(now()).toISOString(),
      )
      if (!out) return fail(res, 404, "not_found")
      res.set("Cache-Control", "no-store")
      res.status(out.created ? 201 : 200).json({ message: out.message })
    },
  )

  api.post(
    "/w/:widgetId/recover",
    ...guard({
      ...base,
      auth: "none",
      header: "X-SCS-Recover",
      limit: { limiter: limiters.recover, key: (req) => `wrec:${req.ip}` },
      shape: {},
    }),
    async (req, res) => {
      const tenant = tenantOfWidget(db(), String(req.params.widgetId))
      if (!tenant) return fail(res, 404, "not_found")
      const out = await recoverVisitor(
        db(),
        tenant,
        cookieOf(req.get("cookie"), RECOVER_COOKIE),
        now(),
      )
      if (!out) return fail(res, 404, "not_found")
      res.set({
        "Set-Cookie": recoverCookie(out.recover),
        "Cache-Control": "no-store",
      })
      res.json({ conversationId: out.conversationId, token: out.token })
    },
  )
}
