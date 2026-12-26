// 상담원 인박스 API(docs/spec/api.md 「문의 목록」 · 「대화 상세」 · 「답장」 · 「상태」 · REQ-05)
//   데이터 접근 함수는 고객사 인자 대신 세션을 받는다 — 고객사를 넘는 조회가 꼴로 막힌다(T-14 · T-16)
//   화면에 보이는 상태를 바꾸는 쓰기는 이벤트 기록과 한 트랜잭션(REQ-14 · events.js) · 커밋 뒤 알림은 B5
//   응답 칸은 계약 표의 이 순서 칸만(T-24) — 라벨(B7 · labels.js) · 충돌 · 웹훅 기록(B8 · webhook-state.js) · 주문(B11 · orders.js — 상세 · 스냅샷만)은 더함 · 태그 칸은 그 순서(B12)가 더한다
import { TAGS } from "../public/ui/tags.js"
import { transaction } from "./db.js"
import { writeEvent } from "./events.js"
import { fail, guard, requireSession } from "./gate.js"
import { newId } from "./ids.js"
import { orderOf, ordersOf } from "./orders.js"
import { returnsByConversation } from "./returns.js"
import { hasLabel, LABEL_ID, LABELS_COL, labelsOfJson } from "./labels.js"
import {
  NEEDS_REVIEW_COL,
  openReview,
  webhookLogOf,
  webhookStateOf,
} from "./webhook-state.js"

export const PAGE_SIZE = 50
/** 답장 빈도 한도 — 세션마다 1분 30번(README 정한 값) */
export const MESSAGE_LIMIT = 30
export const STATUSES = /** @type {const} */ ([
  "waiting",
  "in_progress",
  "done",
])
export const CHANNELS = /** @type {const} */ (["web", "store", "email"])
/** 글 길이 · clientId 길이(README 정한 값) — 위젯 글도 같다 */
export const BODY_MAX = 2000
export const CLIENT_ID_MAX = 64
const PREVIEW_LEN = 40

/** @typedef {import("./gate.js").Session} Session @typedef {import("./gate.js").Req} Req */
/** @typedef {import("node:sqlite").DatabaseSync} DB */

/** 글자 수(코드 포인트) @param {string} s */
export const chars = (s) => [...s].length

/** 목록 · 상세의 요약 칸 @param {any} r */
export const summary = (r) => ({
  id: r.id,
  channel: r.channel,
  status: r.status,
  customer: r.customer_label,
  preview: [
    ...String(r.last_body ?? "")
      .replace(/\s+/g, " ")
      .trim(),
  ]
    .slice(0, PREVIEW_LEN)
    .join(""),
  lastMessageAt: r.last_message_at,
  unread: r.unread,
  // 달린 라벨 — 단 차례(B7 · api.md 「문의 목록」)
  labels: labelsOfJson(r.labels_json),
  // 웹훅 충돌이 풀리지 않았으면 true(B8 · api.md 「문의 목록」)
  needsReview: Boolean(r.needs_review),
  // 자동 분류(B12 · api.md 「문의 목록」) — 태그 값 · 분류하는 중 null · 실패 "failed"
  tag: r.tag_state === "failed" ? "failed" : (r.tag ?? null),
})

/**
 * 메시지 DB 행(이 꼴만 받음 — 이미 바꾼 응답 꼴을 다시 넣으면 타입 검사가 막음)
 * @typedef {{ id: string, author: string, body: string, created_at: string, agent_name: string | null, via_suggestion?: string | null }} MessageRow
 */

/** 메시지 행을 읽는 칸(별칭 m · 상담원 a) — 인박스 · 위젯 · 스냅샷이 함께 씀(칸이 늘면 여기 한 곳) */
export const MESSAGE_COLS =
  "m.id, m.author, m.body, m.created_at, m.via_suggestion, a.name AS agent_name"

/** 메시지 DB 행 → 응답 칸(api.md 「대화 상세」) @param {MessageRow} m */
export const messageOut = (m) => ({
  id: m.id,
  author: m.author,
  agentName: m.agent_name ?? null,
  body: m.body,
  createdAt: m.created_at,
  // 답변 후보로 보냈는지(as_is · edited · null — 서버가 판정 · README N39) — 방문자 쪽에서는 뗌(widget.js · stream.js)
  viaSuggestion: m.via_suggestion ?? null,
})

export const SUMMARY_SQL = `SELECT c.id, c.channel, c.status, c.customer_label, c.unread, c.last_message_at, c.order_no, c.tag, c.tag_state,
  (SELECT body FROM message m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_body,
  ${LABELS_COL},
  ${NEEDS_REVIEW_COL}
  FROM conversation c`

/** 커서 = (마지막 글 시각, 대화 ID)를 담은 불투명 글 @param {any} r */
const cursorOf = (r) =>
  Buffer.from(JSON.stringify([r.last_message_at, r.id])).toString("base64url")
/** @param {string} c @returns {[string, string] | null} */
function parseCursor(c) {
  try {
    const v = JSON.parse(Buffer.from(c, "base64url").toString("utf8"))
    if (
      Array.isArray(v) &&
      v.length === 2 &&
      typeof v[0] === "string" &&
      typeof v[1] === "string" &&
      !Number.isNaN(Date.parse(v[0]))
    )
      return [v[0], v[1]]
  } catch {
    // 꼴이 틀린 커서 — 아래에서 null
  }
  return null
}

/**
 * @param {DB} db
 * @param {Session} s
 * @param {{ status?: string, channel?: string, tag?: string, label?: string, cursor?: [string, string] | null }} q
 */
export function listConversations(db, s, q) {
  const where = ["c.tenant_id = ?"]
  /** @type {string[]} */
  const args = [s.tenantId]
  if (q.status) (where.push("c.status = ?"), args.push(q.status))
  if (q.channel) (where.push("c.channel = ?"), args.push(q.channel))
  // 태그 거르기는 분류가 끝난 값만(분류하는 중 · 실패는 거르기 값이 아님 — 결정 D-049 P9)
  if (q.tag)
    (where.push("c.tag_state = 'done' AND c.tag = ?"), args.push(q.tag))
  if (q.label)
    (where.push(
      "EXISTS (SELECT 1 FROM conversation_label cl WHERE cl.conversation_id = c.id AND cl.label_id = ?)",
    ),
      args.push(q.label))
  if (q.cursor) {
    where.push(
      "(c.last_message_at < ? OR (c.last_message_at = ? AND c.id < ?))",
    )
    args.push(q.cursor[0], q.cursor[0], q.cursor[1])
  }
  const rows = /** @type {any[]} */ (
    db
      .prepare(
        `${SUMMARY_SQL} WHERE ${where.join(" AND ")} ORDER BY c.last_message_at DESC, c.id DESC LIMIT ${PAGE_SIZE + 1}`,
      )
      .all(...args)
  )
  const page = rows.slice(0, PAGE_SIZE)
  return {
    items: page.map(summary),
    nextCursor:
      rows.length > PAGE_SIZE ? cursorOf(page[page.length - 1]) : null,
  }
}

/** 세션 고객사의 대화 한 줄 — 다른 고객사 것은 없는 것과 같다 @param {DB} db @param {Session} s @param {string} id */
const findConversation = (db, s, id) =>
  /** @type {any} */ (
    db
      .prepare(`${SUMMARY_SQL} WHERE c.id = ? AND c.tenant_id = ?`)
      .get(id, s.tenantId)
  )

/** @param {DB} db @param {string} conversationId */
const messagesOf = (db, conversationId) =>
  /** @type {any[]} */ (
    db
      .prepare(
        `SELECT ${MESSAGE_COLS}
         FROM message m LEFT JOIN agent a ON a.id = m.agent_id
         WHERE m.conversation_id = ? ORDER BY m.created_at, m.id`,
      )
      .all(conversationId)
  ).map(messageOut)

/** 인박스 스냅샷의 대화 상한(README N4 · 고객사 대화 수 상한과 같음) */
export const SNAPSHOT_MAX = 1000

/**
 * 인박스 스냅샷의 대화 — 그 고객사 대화 전부(요약(달린 라벨 포함) + 메시지 + 연결된 주문 + 충돌 + 웹훅 기록 · api.md 이벤트 표 `snapshot`)
 * 스트림이 읽기 연결의 한 트랜잭션 안에서 부른다(기준 ID와 같은 시점 — data-model.md 「이벤트 ID 확인」)
 * 처리 건(B13 · 결정 D-050 R7)은 대화마다 요약 `returns` — 대조 결과는 그때 시각으로 계산(now)
 * @param {DB} db @param {string} tenantId @param {number} [now]
 */
export function agentSnapshot(db, tenantId, now = Date.now()) {
  const rows = /** @type {any[]} */ (
    db
      .prepare(
        `${SUMMARY_SQL} WHERE c.tenant_id = ? ORDER BY c.last_message_at DESC, c.id DESC LIMIT ${SNAPSHOT_MAX}`,
      )
      .all(tenantId)
  )
  /** @type {Map<string, ReturnType<typeof messageOut>[]>} */
  const by = new Map()
  for (const m of /** @type {any[]} */ (
    db
      .prepare(
        `SELECT m.conversation_id, ${MESSAGE_COLS}
         FROM message m LEFT JOIN agent a ON a.id = m.agent_id
         WHERE m.tenant_id = ? ORDER BY m.created_at, m.id`,
      )
      .all(tenantId)
  )) {
    const list = by.get(m.conversation_id) ?? []
    list.push(messageOut(m))
    by.set(m.conversation_id, list)
  }
  const hooks = webhookStateOf(db, tenantId)
  const orders = ordersOf(db, tenantId)
  const returns = returnsByConversation(db, tenantId, now)
  return rows.map((r) => ({
    ...summary(r),
    messages: by.get(r.id) ?? [],
    order: (r.order_no && orders.get(r.order_no)) ?? null,
    review: hooks.reviews.get(r.id) ?? null,
    webhookLog: hooks.logs.get(r.id) ?? [],
    returns: returns.get(r.id) ?? [],
  }))
}

/**
 * 대화 상세 — 열면 안 읽은 수를 0으로(바뀔 때만 이벤트 conversation.read · 한 트랜잭션)
 * @param {DB} db @param {Session} s @param {string} id @param {string} at
 */
export async function openConversation(db, s, id, at) {
  return transaction(db, () => {
    const c = findConversation(db, s, id)
    if (!c) return null
    if (c.unread > 0) {
      db.prepare("UPDATE conversation SET unread = 0 WHERE id = ?").run(id)
      writeEvent(db, {
        tenantId: s.tenantId,
        conversationId: id,
        type: "conversation.read",
        data: { conversationId: id },
        at,
      })
      c.unread = 0
    }
    return {
      ...summary(c),
      messages: messagesOf(db, id),
      // 연결된 주문(B11) — 없으면 null
      order: orderOf(db, s.tenantId, c.order_no),
      // 웹훅 충돌 · 기록(B8) — 웹 채팅은 null · []
      review: openReview(db, id),
      webhookLog: webhookLogOf(db, id),
      // 처리 건(B13) — 그 대화의 요약
      returns:
        returnsByConversation(db, s.tenantId, Date.parse(at)).get(id) ?? [],
    }
  })
}

/**
 * 답장 — 같은 대화 · 같은 clientId면 처음 것을 그대로(T-22). 한 트랜잭션에 메시지 · 마지막 글 시각 · 대기면 처리 중 · 이벤트
 * 고른 답변 후보(B6): 같은 고객사 · 같은 대화 · 보내는 상담원의 ok · partial 실행의 그 번호 후보여야 함(아니면 invalidSuggestion — E66)
 *   「고쳐 보냄」은 서버가 판정 — 저장할 글이 후보 글(앞뒤 공백 뺌)과 같으면 as_is · 다르면 edited(README N39)
 * @param {DB} db @param {Session} s @param {string} id
 * @param {{ body: string, clientId: string, suggestion?: { runId: string, index: number } | null }} input @param {string} at
 * @returns {Promise<{ message: ReturnType<typeof messageOut>, created: boolean } | { invalidSuggestion: true } | null>}
 */
export async function reply(db, s, id, input, at) {
  return transaction(db, () => {
    const c = findConversation(db, s, id)
    if (!c) return null
    const same = /** @type {any} */ (
      db
        .prepare(
          `SELECT ${MESSAGE_COLS}
           FROM message m LEFT JOIN agent a ON a.id = m.agent_id
           WHERE m.conversation_id = ? AND m.client_id = ?`,
        )
        .get(id, input.clientId)
    )
    if (same) return { message: messageOut(same), created: false }
    const mid = newId("m")
    const body = input.body.trim()
    /** @type {"as_is" | "edited" | null} */
    let via = null
    if (input.suggestion) {
      const picked = /** @type {{ body: string } | undefined} */ (
        db
          .prepare(
            `SELECT g.body FROM suggestion_run r JOIN suggestion g ON g.run_id = r.id AND g.idx = ?
             WHERE r.id = ? AND r.tenant_id = ? AND r.conversation_id = ? AND r.agent_id = ? AND r.result IN ('ok', 'partial')`,
          )
          .get(
            input.suggestion.index,
            input.suggestion.runId,
            s.tenantId,
            id,
            s.agentId,
          )
      )
      if (!picked) return { invalidSuggestion: true }
      via = picked.body.trim() === body ? "as_is" : "edited"
    }
    db.prepare(
      "INSERT INTO message (id, conversation_id, tenant_id, author, agent_id, body, client_id, via_suggestion, suggestion_run_id, created_at) VALUES (?, ?, ?, 'agent', ?, ?, ?, ?, ?, ?)",
    ).run(
      mid,
      id,
      s.tenantId,
      s.agentId,
      body,
      input.clientId,
      via,
      via ? /** @type {{ runId: string }} */ (input.suggestion).runId : null,
      at,
    )
    const next = c.status === "waiting" ? "in_progress" : c.status
    db.prepare(
      "UPDATE conversation SET last_message_at = ?, status = ? WHERE id = ?",
    ).run(at, next, id)
    const message = messageOut({
      id: mid,
      author: "agent",
      body,
      created_at: at,
      agent_name: s.agentName,
      via_suggestion: via,
    })
    writeEvent(db, {
      tenantId: s.tenantId,
      conversationId: id,
      type: "message.created",
      // 웹 채팅 대화의 메시지는 방문자 스트림에도 간다(data-model.md 「이벤트 기록」 · README N5)
      scope: c.channel === "web" ? "visitor" : "agent",
      data: { conversationId: id, message },
      at,
    })
    if (next !== c.status)
      writeEvent(db, {
        tenantId: s.tenantId,
        conversationId: id,
        type: "conversation.status",
        data: { conversationId: id, status: next },
        at,
      })
    return { message, created: true }
  })
}

/**
 * 상태 바꾸기 — 같은 상태면 변경 0 · 이벤트 0(T-23)
 * @param {DB} db @param {Session} s @param {string} id @param {string} status @param {string} at
 */
export async function setStatus(db, s, id, status, at) {
  return transaction(db, () => {
    const c = findConversation(db, s, id)
    if (!c) return null
    if (c.status === status) return { changed: false }
    db.prepare("UPDATE conversation SET status = ? WHERE id = ?").run(
      status,
      id,
    )
    writeEvent(db, {
      tenantId: s.tenantId,
      conversationId: id,
      type: "conversation.status",
      data: { conversationId: id, status },
      at,
    })
    return { changed: true, status }
  })
}

/**
 * @param {import("express").Router} api
 * @param {{ appOrigin: string, db: () => DB, now: () => number, limiter: ReturnType<typeof import("./gate.js").createLimiter> }} o
 */
export function mountInbox(api, { appOrigin, db, now, limiter }) {
  const base = { appOrigin, db, now }
  const iso = () => new Date(now()).toISOString()
  const sessionOf = (/** @type {import("express").Request} */ req) =>
    /** @type {Session} */ (/** @type {Req} */ (req).session)

  api.get("/inbox/conversations", requireSession({ db, now }), (req, res) => {
    const q = /** @type {Record<string, unknown>} */ (req.query)
    const allowed = ["status", "channel", "tag", "label", "cursor"]
    const bad = Object.keys(q).filter((k) => !allowed.includes(k))
    const one = (/** @type {string} */ k) =>
      typeof q[k] === "string" ? /** @type {string} */ (q[k]) : undefined
    for (const k of allowed)
      if (q[k] !== undefined && typeof q[k] !== "string") bad.push(k)
    const status = one("status")
    const channel = one("channel")
    const tag = one("tag")
    const label = one("label")
    const rawCursor = one("cursor")
    if (
      status &&
      !(/** @type {readonly string[]} */ (STATUSES).includes(status))
    )
      bad.push("status")
    if (
      channel &&
      !(/** @type {readonly string[]} */ (CHANNELS).includes(channel))
    )
      bad.push("channel")
    if (tag && !(/** @type {readonly string[]} */ (TAGS).includes(tag)))
      bad.push("tag")
    if (label !== undefined && !LABEL_ID.test(label)) bad.push("label")
    const cursor = rawCursor ? parseCursor(rawCursor) : null
    if (rawCursor && !cursor) bad.push("cursor")
    if (bad.length)
      return fail(res, 400, "invalid", { fields: [...new Set(bad)] })
    // 꼴은 맞는데 이 고객사 라벨이 아니면 404 — 남의 것인지 알리지 않음(api.md 「문의 목록」 · 결정 D-039 L12)
    if (label && !hasLabel(db(), sessionOf(req), label))
      return fail(res, 404, "not_found")
    res.set("Cache-Control", "no-store")
    res.json(
      listConversations(db(), sessionOf(req), {
        status,
        channel,
        tag,
        label,
        cursor,
      }),
    )
  })

  api.get(
    "/inbox/conversations/:id",
    requireSession({ db, now }),
    async (req, res) => {
      const out = await openConversation(
        db(),
        sessionOf(req),
        String(req.params.id),
        iso(),
      )
      if (!out) return fail(res, 404, "not_found")
      res.set("Cache-Control", "no-store")
      res.json(out)
    },
  )

  api.post(
    "/inbox/conversations/:id/messages",
    ...guard({
      ...base,
      auth: "session",
      limit: { limiter, key: (req) => `message:${req.session?.tokenHash}` },
      shape: {
        body: (v) =>
          typeof v === "string" &&
          chars(v.trim()) >= 1 &&
          chars(v.trim()) <= BODY_MAX,
        clientId: (v) =>
          typeof v === "string" && v.length >= 1 && v.length <= CLIENT_ID_MAX,
        // 고른 답변 후보(B6) — { runId, index }만(edited 칸은 받지 않음 — 판정은 서버 · README N39)
        suggestion: (v) =>
          v === undefined ||
          v === null ||
          (typeof v === "object" &&
            !Array.isArray(v) &&
            Object.keys(v).sort().join(",") === "index,runId" &&
            typeof (/** @type {any} */ (v).runId) === "string" &&
            /** @type {any} */ (v).runId.length <= CLIENT_ID_MAX &&
            [0, 1, 2].includes(/** @type {any} */ (v).index)),
      },
    }),
    async (req, res) => {
      const out = await reply(
        db(),
        sessionOf(req),
        String(req.params.id),
        /** @type {Req} */ (req).input,
        iso(),
      )
      if (!out) return fail(res, 404, "not_found")
      if ("invalidSuggestion" in out)
        return fail(res, 400, "invalid_suggestion")
      res.status(out.created ? 201 : 200).json({ message: out.message })
    },
  )

  api.post(
    "/inbox/conversations/:id/status",
    ...guard({
      ...base,
      auth: "session",
      shape: {
        status: (v) =>
          typeof v === "string" &&
          /** @type {readonly string[]} */ (STATUSES).includes(v),
      },
    }),
    async (req, res) => {
      const out = await setStatus(
        db(),
        sessionOf(req),
        String(req.params.id),
        /** @type {Req} */ (req).input.status,
        iso(),
      )
      if (!out) return fail(res, 404, "not_found")
      res.json(out)
    },
  )
}
