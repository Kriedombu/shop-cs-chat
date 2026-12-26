// 모의 스토어 · 이메일 웹훅 받기(docs/spec/api.md 「웹훅 받기」 · REQ-19 · REQ-20 · 결정 D-041)
//   앱 공통 처리(JSON 해석 · Origin · json_only · 세션) 앞에 따로 붙고 본문을 원문 바이트로 받는다(README N53)
//   검사 차례: ① 채널 · 훅 키 404 ② 64KB 413 ③ 서명 400 ④ 시각 ±300초 400 ⑤ JSON · 칸 400 — 거절은 아무것도 바꾸지 않음
//   처리: 한 쓰기 트랜잭션에 「같은 이벤트 찾기 → 판정(webhook-judge.js) → 기록 → 반영 → 이벤트」 · 응답은 커밋 뒤(T-99 · T-100)
//   같은 이벤트(W01)는 처음 응답 본문 그대로 + X-Webhook-Replay: 1(README N3 · N59)
//   새 스토어 문의는 본문 orderNo가 그 고객사 주문에 있으면 연결해 만든다(없으면 연결 없이 · 이메일의 orderNo는 쓰지 않음 — 결정 D-048 O3)
//   비밀은 고객사 × 채널마다 — 환경 변수가 없으면 뜰 때 난수(README N14) · 로그 · 응답 · 스냅샷 어디에도 싣지 않음
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import express from "express"
import { transaction } from "./db.js"
import { writeEvent } from "./events.js"
import { fail } from "./gate.js"
import { newId } from "./ids.js"
import { chars, summary, SUMMARY_SQL } from "./inbox.js"
import { ORDER_NO, orderOf } from "./orders.js"
import { judge, STATUSES } from "./webhook-judge.js"
import { logOut, openReview } from "./webhook-state.js"
import { TENANT_CONVERSATION_MAX } from "./widget.js"

export const HOOK_CHANNELS = /** @type {const} */ (["store", "email"])
/** 허용 시차(초 — README 정한 값 「웹훅」) */
export const SKEW_SECONDS = 300
/** 본문 한도 */
export const HOOK_BODY_LIMIT = "64kb"

/** @typedef {"store" | "email"} HookChannel */
/** @typedef {import("./webhook-judge.js").Status} Status */
/** @typedef {import("node:sqlite").DatabaseSync} DB */
/** @typedef {Map<string, Buffer>} Secrets 열쇠 `<고객사>:<채널>` */
/** @typedef {{ mid?: boolean, drop?: boolean }} WebhookFault 시험 손잡이(main.js가 운영이 아닐 때만 — T-99 · T-100) */

/** @param {string} tenantId @param {HookChannel} channel */
export const secretKey = (tenantId, channel) => `${tenantId}:${channel}`
/** 환경 변수 이름 — 예 WEBHOOK_SECRET_A_STORE @param {string} tenantId @param {HookChannel} channel */
export const secretEnvName = (tenantId, channel) =>
  `WEBHOOK_SECRET_${tenantId.toUpperCase()}_${channel.toUpperCase()}`

/**
 * 고객사 × 채널 비밀 — 환경 변수가 있으면 그 값(32자 이상 · 아니면 던짐 → main.js가 뜨지 않음) · 없으면 암호용 난수 32바이트
 * @param {readonly string[]} tenants @param {Record<string, string | undefined>} [env]
 * @returns {Secrets}
 */
export function createSecrets(tenants, env = {}) {
  /** @type {Secrets} */
  const out = new Map()
  for (const t of tenants)
    for (const ch of HOOK_CHANNELS) {
      const name = secretEnvName(t, ch)
      const v = env[name]
      if (v != null && v !== "" && v.length < 32)
        throw new Error(`${name}은 32자 이상이어야 함`)
      out.set(secretKey(t, ch), v ? Buffer.from(v, "utf8") : randomBytes(32))
    }
  return out
}

/**
 * 서명 머리글 값 — 모의 발신기 · 시험이 씀
 * @param {Buffer} secret @param {number} t 보낸 시각(초) @param {Buffer | string} raw 원문 본문
 */
export function signatureHeader(secret, t, raw) {
  const mac = createHmac("sha256", secret)
    .update(`${t}.`)
    .update(raw)
    .digest("hex")
  return `t=${t},v1=${mac}`
}

const SIGNATURE = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/

/**
 * 서명 확인(README N53) — 꼴이 틀리면 false(던지지 않음) · 원문 바이트로 계산 · 상수 시간 비교
 * @param {string | undefined} header @param {Buffer} raw @param {Buffer} secret
 * @returns {number | null} 맞으면 보낸 시각(초) · 아니면 null
 */
export function verifySignature(header, raw, secret) {
  const m = SIGNATURE.exec(header ?? "")
  if (!m) return null
  const got = Buffer.from(m[2], "hex")
  const want = createHmac("sha256", secret)
    .update(`${m[1]}.`)
    .update(raw)
    .digest()
  // 길이는 꼴 검사가 32바이트로 맞춤 — timingSafeEqual은 길이가 다르면 던진다
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null
  return Number(m[1])
}

const ID = /^[A-Za-z0-9_-]{1,64}$/
/** @param {unknown} v @param {number} max */
const text = (v, max) =>
  typeof v === "string" && chars(v.trim()) >= 1 && chars(v.trim()) <= max

/**
 * @typedef {{ eventId: string, inquiryId: string, version: number, status: Status, sentAt: string, customer: { name: string }, subject: string, body?: string, orderNo?: string }} HookPayload
 */

/**
 * 칸 검사(api.md 「칸 꼴」) — 모르는 칸이 있어도 틀림
 * @param {Buffer} raw @param {HookChannel} channel
 * @returns {HookPayload | null}
 */
export function parsePayload(raw, channel) {
  /** @type {any} */
  let v
  try {
    v = JSON.parse(raw.toString("utf8"))
  } catch {
    return null
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return null
  const known = [
    "eventId",
    "inquiryId",
    "version",
    "status",
    "sentAt",
    "customer",
    "subject",
    "body",
    "orderNo",
  ]
  if (Object.keys(v).some((k) => !known.includes(k))) return null
  const ok =
    typeof v.eventId === "string" &&
    ID.test(v.eventId) &&
    typeof v.inquiryId === "string" &&
    ID.test(v.inquiryId) &&
    Number.isInteger(v.version) &&
    v.version >= 1 &&
    v.version <= 1_000_000_000 &&
    /** @type {readonly string[]} */ (STATUSES).includes(v.status) &&
    typeof v.sentAt === "string" &&
    !Number.isNaN(Date.parse(v.sentAt)) &&
    v.customer &&
    typeof v.customer === "object" &&
    !Array.isArray(v.customer) &&
    Object.keys(v.customer).join(",") === "name" &&
    text(v.customer.name, 60) &&
    text(v.subject, 200) &&
    (v.body === undefined || text(v.body, 2000)) &&
    (v.orderNo === undefined ||
      (channel === "store" &&
        typeof v.orderNo === "string" &&
        ORDER_NO.test(v.orderNo)))
  return ok ? v : null
}

/**
 * 웹훅 하나를 한 쓰기 트랜잭션에(data-model.md 「판정 규칙」 · 「웹훅 이벤트」)
 * @param {DB} db
 * @param {{ tenantId: string, channel: HookChannel, payload: HookPayload, at: string, fault?: WebhookFault }} o
 * @returns {Promise<{ full: true } | { invalid: true } | { replay: boolean, body: string, result: string, conversationId: string | null }>}
 */
export function receiveWebhook(
  db,
  { tenantId, channel, payload: p, at, fault },
) {
  return transaction(db, () => {
    const prev =
      /** @type {{ response_body: string, result: string, conversation_id: string | null } | undefined} */ (
        db
          .prepare(
            "SELECT response_body, result, conversation_id FROM webhook_event WHERE tenant_id = ? AND channel = ? AND event_id = ?",
          )
          .get(tenantId, channel, p.eventId)
      )
    const conv =
      /** @type {{ id: string, status: Status, state_version: number } | undefined} */ (
        db
          .prepare(
            "SELECT id, status, state_version FROM conversation WHERE tenant_id = ? AND channel = ? AND external_id = ?",
          )
          .get(tenantId, channel, p.inquiryId)
      )
    const { rule, result } = judge({
      seen: Boolean(prev),
      current: conv
        ? { status: conv.status, version: conv.state_version }
        : null,
      incoming: { status: p.status, version: p.version },
    })
    if (rule === "W01" && prev)
      return {
        replay: true,
        body: prev.response_body,
        result: prev.result,
        conversationId: prev.conversation_id,
      }
    const creating = !conv && rule === "W06"
    if (creating) {
      // 새 문의 — 본문 글 필수(README N54) · 고객사 대화 수 상한(기록 0 · T-57)
      if (p.body === undefined) return { invalid: true }
      const n = /** @type {{ n: number }} */ (
        db
          .prepare("SELECT COUNT(*) AS n FROM conversation WHERE tenant_id = ?")
          .get(tenantId)
      ).n
      if (n >= TENANT_CONVERSATION_MAX) return { full: true }
    }
    const body = JSON.stringify({ result })
    db.prepare(
      `INSERT INTO webhook_event (tenant_id, channel, event_id, inquiry_id, version, status, result, response_body, conversation_id, received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      tenantId,
      channel,
      p.eventId,
      p.inquiryId,
      p.version,
      p.status,
      result,
      body,
      conv?.id ?? null,
      at,
    )
    // 시험 손잡이 — 기록 INSERT 뒤 · 문의 변경 전에 실패(T-99 · 옛 꼴: 기록을 따로 커밋하면 빨강)
    if (fault?.mid)
      throw new Error("주입한 웹훅 처리 실패(SCS_FAULT_WEBHOOK_MID)")
    /** @param {string} conversationId */
    const logged = (conversationId) =>
      writeEvent(db, {
        tenantId,
        conversationId,
        type: "webhook.logged",
        data: {
          conversationId,
          ...logOut({
            event_id: p.eventId,
            version: p.version,
            status: p.status,
            result,
            received_at: at,
          }),
        },
        at,
      })
    /** @param {string} conversationId @param {string} text */
    const customerMessage = (conversationId, text) => {
      const mid = newId("m")
      db.prepare(
        "INSERT INTO message (id, conversation_id, tenant_id, author, agent_id, body, client_id, created_at) VALUES (?, ?, ?, 'customer', NULL, ?, NULL, ?)",
      ).run(mid, conversationId, tenantId, text, at)
      return {
        id: mid,
        author: "customer",
        agentName: null,
        body: text,
        createdAt: at,
        viaSuggestion: null,
      }
    }
    if (creating) {
      const id = newId("c")
      const text = /** @type {string} */ (p.body).trim()
      // 스토어 문의만 웹훅 주문 번호로 저절로 연결 — 내 고객사 주문에 없으면 연결 없이(api.md 「주문 정보」)
      const order =
        channel === "store" ? orderOf(db, tenantId, p.orderNo) : null
      db.prepare(
        `INSERT INTO conversation (id, tenant_id, channel, status, customer_label, visitor_id, external_id, subject, state_version, unread, order_no, tag_state, created_at, last_message_at)
         VALUES (?, ?, ?, 'waiting', ?, NULL, ?, ?, ?, 1, ?, 'pending', ?, ?)`,
      ).run(
        id,
        tenantId,
        channel,
        p.customer.name.trim(),
        p.inquiryId,
        p.subject.trim(),
        p.version,
        order?.orderNo ?? null,
        at,
        at,
      )
      // 대화 없이 남은 앞 기록(처리 중 · 완료가 먼저 옴 — W05)과 이 기록을 그 대화에 잇는다(README N55)
      db.prepare(
        "UPDATE webhook_event SET conversation_id = ? WHERE tenant_id = ? AND channel = ? AND inquiry_id = ? AND conversation_id IS NULL",
      ).run(id, tenantId, channel, p.inquiryId)
      const message = customerMessage(id, text)
      const sum = /** @type {any} */ (
        db.prepare(`${SUMMARY_SQL} WHERE c.id = ?`).get(id)
      )
      writeEvent(db, {
        tenantId,
        conversationId: id,
        type: "conversation.created",
        // 요약 + 이어진 주문(B11 — 화면이 스냅샷을 다시 받지 않고 옆 패널을 그림)
        data: { ...summary(sum), order },
        at,
      })
      writeEvent(db, {
        tenantId,
        conversationId: id,
        type: "message.created",
        data: { conversationId: id, message },
        at,
      })
      logged(id)
      return { replay: false, body, result, conversationId: id }
    }
    if (!conv) return { replay: false, body, result, conversationId: null }
    if (rule === "W06") {
      db.prepare(
        "UPDATE conversation SET status = ?, state_version = ? WHERE id = ?",
      ).run(p.status, p.version, conv.id)
      if (p.status !== conv.status)
        writeEvent(db, {
          tenantId,
          conversationId: conv.id,
          type: "conversation.status",
          data: { conversationId: conv.id, status: p.status },
          at,
        })
      if (p.body !== undefined) {
        const message = customerMessage(conv.id, p.body.trim())
        db.prepare(
          "UPDATE conversation SET unread = unread + 1, last_message_at = ? WHERE id = ?",
        ).run(at, conv.id)
        writeEvent(db, {
          tenantId,
          conversationId: conv.id,
          type: "message.created",
          data: { conversationId: conv.id, message },
          at,
        })
      }
      // 더 높은 버전이 반영되면 풀리지 않은 충돌이 풀림(README N13)
      const resolved = db
        .prepare(
          "UPDATE webhook_review SET resolved_at = ? WHERE conversation_id = ? AND resolved_at IS NULL",
        )
        .run(at, conv.id).changes
      if (resolved)
        writeEvent(db, {
          tenantId,
          conversationId: conv.id,
          type: "conversation.review",
          data: { conversationId: conv.id, review: null },
          at,
        })
    } else if (rule === "W04") {
      // 어느 쪽도 고르지 않고 충돌로 기록 · 겹친 충돌은 앞 줄을 닫고 새 줄(README N56)
      db.prepare(
        "UPDATE webhook_review SET resolved_at = ? WHERE conversation_id = ? AND resolved_at IS NULL",
      ).run(at, conv.id)
      db.prepare(
        `INSERT INTO webhook_review (id, tenant_id, conversation_id, version, current_status, incoming_status, event_id, created_at, resolved_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      ).run(
        newId("w"),
        tenantId,
        conv.id,
        p.version,
        conv.status,
        p.status,
        p.eventId,
        at,
      )
      writeEvent(db, {
        tenantId,
        conversationId: conv.id,
        type: "conversation.review",
        data: { conversationId: conv.id, review: openReview(db, conv.id) },
        at,
      })
    }
    logged(conv.id)
    return { replay: false, body, result, conversationId: conv.id }
  })
}

/**
 * @param {import("express").Express} app
 * @param {{ db: () => DB, now: () => number, secrets: Secrets, fault?: WebhookFault, log?: import("./log.js").Log }} o
 */
export function mountWebhooks(
  app,
  { db, now, secrets, fault = {}, log = { info: () => {}, error: () => {} } },
) {
  const raw = express.raw({ type: () => true, limit: HOOK_BODY_LIMIT })
  app.post(
    "/hooks/:channel/:key",
    (req, res, next) => {
      // 거절한 웹훅도 한 줄(받은 웹훅은 아래 webhook.received) — 주소는 남기지 않음(훅 키가 경로에 있음)
      res.on("finish", () => {
        if (res.statusCode === 200) return
        log.info("webhook.rejected", "웹훅 거절", {
          requestId: /** @type {import("./gate.js").Req} */ (
            /** @type {unknown} */ (req)
          ).requestId,
          tenantId: res.locals.hook?.tenantId ?? null,
          errorType: res.locals.errorType ?? null,
          status: res.statusCode,
        })
      })
      // ① 채널 · 훅 키 → 고객사(본문을 읽기 전)
      const channel = String(req.params.channel)
      const t = /** @type {{ id: string } | undefined} */ (
        /** @type {readonly string[]} */ (HOOK_CHANNELS).includes(channel)
          ? db()
              .prepare("SELECT id FROM tenant WHERE hook_key = ?")
              .get(String(req.params.key))
          : undefined
      )
      if (!t) return fail(res, 404, "not_found")
      res.locals.hook = { tenantId: t.id, channel }
      next()
    },
    // ② 원문 바이트 64KB — 넘으면 아래 오류 처리가 413
    raw,
    async (req, res) => {
      const { tenantId, channel } = res.locals.hook
      const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)
      const secret = /** @type {Buffer} */ (
        secrets.get(secretKey(tenantId, channel))
      )
      // ③ 서명 · ④ 시각(t는 서명 안이라 꾸밀 수 없음)
      const t = verifySignature(req.get("x-signature"), body, secret)
      if (t === null) return fail(res, 400, "signature_invalid")
      if (Math.abs(Math.floor(now() / 1000) - t) > SKEW_SECONDS)
        return fail(res, 400, "timestamp_out_of_range")
      // ⑤ JSON · 칸
      const payload = parsePayload(body, channel)
      if (!payload) return fail(res, 400, "invalid_payload")
      const out = await receiveWebhook(db(), {
        tenantId,
        channel,
        payload,
        at: new Date(now()).toISOString(),
        fault,
      })
      if ("invalid" in out) return fail(res, 400, "invalid_payload")
      if ("full" in out) return fail(res, 429, "tenant_full")
      log.info("webhook.received", "웹훅 처리", {
        requestId: /** @type {import("./gate.js").Req} */ (
          /** @type {unknown} */ (req)
        ).requestId,
        tenantId,
        conversationId: out.conversationId,
        eventId: payload.eventId,
        // 다시 시도 칸 — 서버가 알아채는 것은 「같은 이벤트가 다시 옴」뿐(횟수는 세지 않음 — README N63)
        retry: out.replay ? 1 : null,
        result: out.replay ? "duplicate" : out.result,
      })
      // 시험 손잡이 — 커밋 뒤 응답을 쓰지 않고 연결을 끊음(T-100)
      if (fault.drop) return void req.socket.destroy()
      if (out.replay) res.set("X-Webhook-Replay", "1")
      res.status(200).type("application/json").send(out.body)
    },
  )
  /** @type {import("express").ErrorRequestHandler} */
  const onError = (err, req, res, next) => {
    const type = /** @type {{ type?: string }} */ (err)?.type
    if (type === "entity.too.large") return fail(res, 413, "payload_too_large")
    log.error("webhook.internal", "웹훅 처리 중 오류", {
      requestId: /** @type {import("./gate.js").Req} */ (
        /** @type {unknown} */ (req)
      ).requestId,
      tenantId: res.locals.hook?.tenantId ?? null,
      errorType: "internal",
      error: err instanceof Error ? err.message : String(err),
    })
    if (res.headersSent) return next(err)
    fail(res, 500, "internal")
  }
  app.use("/hooks", onError)
}
