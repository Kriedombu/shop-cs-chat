// 모의 발신기(docs/spec/api.md 「모의 발신기」 · REQ-21 · SC-7 · 결정 D-041 H11 · README N15 · N58)
//   바깥 채널 흉내 — 바깥 상태는 복사본(mock_outbox)에만 둔다. 복사본의 버전 · 상태는 인박스 표에서 읽지 않는다(장부 C-026)
//   이벤트를 만들고 서버 비밀로 서명해 **HTTP로** 자기 서버의 웹훅 주소에 보낸다(트랜잭션 밖) — 비밀은 브라우저에 가지 않음
//   주소는 요청이 들어온 소켓의 되돌이 주소 http://127.0.0.1:<듣는 포트>(앞단 프록시를 돌지 않음) · 시간 한도 5초(E67)
//   같은 고객사 · 채널 · 문의는 프로세스 안에서 한 줄 차례(두 탭이 같은 복사본으로 같은 버전 둘을 보내지 않게 — M5)
//   웹훅이 applied일 때만 복사본을 바꾼다 — replay는 늘 마지막으로 반영된 이벤트를 같은 바이트로 다시 보냄
import { transaction } from "./db.js"
import { fail, guard, requireSession } from "./gate.js"
import { newId } from "./ids.js"
import { SEED } from "./seed.js"
import { HOOK_CHANNELS, secretKey, signatureHeader } from "./webhook.js"

/** 모의 발신 빈도 한도 — 상담원마다 1분 30번(README 정한 값) */
export const MOCK_SEND_LIMIT = 30
/** 자기 부르기 시간 한도(밀리초 — README 정한 값 「웹훅」) */
export const MOCK_SEND_TIMEOUT_MS = 5000
export const SCENARIOS = /** @type {const} */ ([
  "new",
  "advance",
  "replay",
  "stale",
  "conflict",
  "not_allowed",
])

/** @typedef {import("./webhook-judge.js").Status} Status */
/** @typedef {import("./webhook.js").HookChannel} HookChannel */
/** @typedef {(typeof SCENARIOS)[number]} Scenario */
/** @typedef {{ tenant_id: string, channel: HookChannel, inquiry_id: string, customer: string, subject: string, version: number, status: Status, last_event_id: string, last_body: string }} OutboxRow */
/** @typedef {import("node:sqlite").DatabaseSync} DB */
/** @typedef {import("./gate.js").Session} Session @typedef {import("./gate.js").Req} Req */

/** 대기 → 처리 중 → 완료 → 대기 @type {Record<Status, Status>} */
export const NEXT_STATUS = {
  waiting: "in_progress",
  in_progress: "done",
  done: "waiting",
}

/**
 * 시나리오를 이 복사본에 보낼 수 있는지(E58) — new는 복사본 없이
 * @param {Exclude<Scenario, "new">} scenario @param {{ version: number, status: Status }} row
 * @returns {{ ok: boolean, reason: "version_one" | "not_done" | null }}
 */
export function applicable(scenario, row) {
  if (scenario === "stale" && row.version < 2)
    return { ok: false, reason: "version_one" }
  if (scenario === "not_allowed" && row.status !== "done")
    return { ok: false, reason: "not_done" }
  return { ok: true, reason: null }
}

/**
 * 시나리오가 만드는 이벤트(api.md 표) — replay는 마지막 원문 그대로
 * @param {Scenario} scenario @param {OutboxRow | null} row
 * @param {{ text: import("./seed.js").MockText, at: string }} o
 * @returns {{ raw: string, eventId: string, inquiryId: string, version: number, status: Status, customer: string, subject: string }}
 */
export function buildEvent(scenario, row, { text, at }) {
  if (scenario === "replay" && row) {
    const p = JSON.parse(row.last_body)
    return {
      raw: row.last_body,
      eventId: p.eventId,
      inquiryId: p.inquiryId,
      version: p.version,
      status: p.status,
      customer: row.customer,
      subject: row.subject,
    }
  }
  const base = row
    ? {
        inquiryId: row.inquiry_id,
        customer: row.customer,
        subject: row.subject,
      }
    : { inquiryId: newId("q"), customer: text.customer, subject: text.subject }
  /** @type {{ version: number, status: Status, body?: string }} */
  let e
  if (!row) e = { version: 1, status: "waiting", body: text.body }
  else if (scenario === "advance") {
    const status = NEXT_STATUS[row.status]
    e = {
      version: row.version + 1,
      status,
      // 「대기로」(다시 열림 · 추가 문의)만 손님 글을 싣는다(README N54)
      ...(status === "waiting" ? { body: text.followUp } : {}),
    }
  } else if (scenario === "stale")
    e = { version: row.version - 1, status: row.status }
  else if (scenario === "conflict")
    e = { version: row.version, status: NEXT_STATUS[row.status] }
  else e = { version: row.version + 1, status: "in_progress" }
  const eventId = newId("e")
  const raw = JSON.stringify({
    eventId,
    inquiryId: base.inquiryId,
    version: e.version,
    status: e.status,
    sentAt: at,
    customer: { name: base.customer },
    subject: base.subject,
    ...(e.body !== undefined ? { body: e.body } : {}),
    // 새 스토어 문의만 주문 번호를 실음 — 받는 쪽이 그 고객사 주문이면 연결(결정 D-048 O8 · 이메일 글에는 없음)
    ...(!row && text.orderNo ? { orderNo: text.orderNo } : {}),
  })
  return { raw, eventId, ...base, version: e.version, status: e.status }
}

/** @param {DB} db @param {string} tenantId @param {string} channel @param {string} inquiryId */
const conversationIdOf = (db, tenantId, channel, inquiryId) =>
  /** @type {{ id: string } | undefined} */ (
    db
      .prepare(
        "SELECT id FROM conversation WHERE tenant_id = ? AND channel = ? AND external_id = ?",
      )
      .get(tenantId, channel, inquiryId)
  )?.id ?? null

/** @param {DB} db @param {string} tenantId @param {string} channel @param {string} inquiryId */
const outboxRow = (db, tenantId, channel, inquiryId) =>
  /** @type {OutboxRow | undefined} */ (
    db
      .prepare(
        "SELECT * FROM mock_outbox WHERE tenant_id = ? AND channel = ? AND inquiry_id = ?",
      )
      .get(tenantId, channel, inquiryId)
  ) ?? null

/**
 * 복사본 목록(api.md `GET /api/inbox/mock-channel`) — 마지막으로 반영된 차례(새것 먼저)
 * @param {DB} db @param {Session} s
 */
export function listOutbox(db, s) {
  const rows = /** @type {OutboxRow[]} */ (
    db
      .prepare(
        "SELECT * FROM mock_outbox WHERE tenant_id = ? ORDER BY updated_at DESC, rowid DESC",
      )
      .all(s.tenantId)
  )
  return rows.map((r) => ({
    channel: r.channel,
    inquiryId: r.inquiry_id,
    subject: r.subject,
    customer: r.customer,
    version: r.version,
    status: r.status,
    conversationId: conversationIdOf(db, s.tenantId, r.channel, r.inquiry_id),
    scenarios: Object.fromEntries(
      /** @type {const} */ ([
        "advance",
        "replay",
        "stale",
        "conflict",
        "not_allowed",
      ]).map((k) => [k, applicable(k, r)]),
    ),
  }))
}

/**
 * 같은 열쇠는 한 줄 차례(프로세스 안 — 인스턴스 하나 · 원문 4장 1번)
 * @returns {<T>(key: string, fn: () => Promise<T>) => Promise<T>}
 */
export function createQueue() {
  /** @type {Map<string, Promise<unknown>>} */
  const tails = new Map()
  return (key, fn) => {
    const prev = tails.get(key) ?? Promise.resolve()
    const run = prev.then(fn, fn)
    const tail = run.catch(() => {})
    tails.set(key, tail)
    tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key)
    })
    return run
  }
}

/**
 * @param {import("express").Router} api
 * @param {{
 *   appOrigin: string,
 *   db: () => DB,
 *   now: () => number,
 *   limiter: ReturnType<typeof import("./gate.js").createLimiter>,
 *   secrets: import("./webhook.js").Secrets,
 *   hookKey: (tenantId: string) => string,
 *   selfUrl?: (req: import("express").Request) => string,
 *   timeoutMs?: number,
 * }} o selfUrl — 웹훅을 부를 자기 주소(기본: 요청이 들어온 소켓의 되돌이 주소) · timeoutMs — 시간 한도(기본 5초)
 */
export function mountMockChannel(
  api,
  {
    appOrigin,
    db,
    now,
    limiter,
    secrets,
    hookKey,
    selfUrl = (req) => `http://127.0.0.1:${req.socket.localPort}`,
    timeoutMs = MOCK_SEND_TIMEOUT_MS,
  },
) {
  const queue = createQueue()
  /** 채널마다 모의 글 차례(돌려 씀) @type {Map<string, number>} */
  const turn = new Map()
  const sessionOf = (/** @type {import("express").Request} */ req) =>
    /** @type {Session} */ (/** @type {Req} */ (req).session)

  api.get("/inbox/mock-channel", requireSession({ db, now }), (req, res) => {
    res.set("Cache-Control", "no-store")
    res.json({ items: listOutbox(db(), sessionOf(req)) })
  })

  api.post(
    "/inbox/mock-channel/send",
    ...guard({
      appOrigin,
      db,
      now,
      auth: "session",
      limit: { limiter, key: (req) => `mock:${req.session?.agentId}` },
      shape: {
        channel: (v) =>
          typeof v === "string" &&
          /** @type {readonly string[]} */ (HOOK_CHANNELS).includes(v),
        scenario: (v) =>
          typeof v === "string" &&
          /** @type {readonly string[]} */ (SCENARIOS).includes(v),
        inquiryId: (v) =>
          v === undefined ||
          (typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v)),
      },
    }),
    async (req, res) => {
      const s = sessionOf(req)
      const input = /** @type {Req} */ (req).input
      /** @type {HookChannel} */
      const channel = input.channel
      /** @type {Scenario} */
      const scenario = input.scenario
      // new는 문의 ID 없음 · 그 밖은 꼭 있음
      if ((scenario === "new") !== (input.inquiryId === undefined))
        return fail(res, 400, "invalid", { fields: ["inquiryId"] })
      const key =
        scenario === "new"
          ? `new:${newId("n")}`
          : `${s.tenantId}:${channel}:${input.inquiryId}`
      await queue(key, async () => {
        // 차례가 온 뒤 복사본을 읽는다 — 앞 차례가 바꾼 버전 · 상태를 본다
        const row =
          scenario === "new"
            ? null
            : outboxRow(db(), s.tenantId, channel, input.inquiryId)
        if (scenario !== "new" && !row) return fail(res, 404, "not_found")
        if (row && scenario !== "new") {
          const a = applicable(scenario, row)
          if (!a.ok)
            return fail(res, 409, "scenario_not_applicable", {
              reason: a.reason,
            })
        }
        const pool = SEED.mockChannel[channel]
        const tk = `${s.tenantId}:${channel}`
        const i = turn.get(tk) ?? 0
        turn.set(tk, i + 1)
        const at = new Date(now()).toISOString()
        const ev = buildEvent(scenario, row, {
          text: pool[i % pool.length],
          at,
        })
        const secret = /** @type {Buffer} */ (
          secrets.get(secretKey(s.tenantId, channel))
        )
        /** @type {Response} */
        let r
        try {
          r = await fetch(
            `${selfUrl(req)}/hooks/${channel}/${hookKey(s.tenantId)}`,
            {
              method: "POST",
              headers: {
                "content-type": "application/json",
                "x-signature": signatureHeader(
                  secret,
                  Math.floor(now() / 1000),
                  ev.raw,
                ),
              },
              body: ev.raw,
              signal: AbortSignal.timeout(timeoutMs),
            },
          )
        } catch {
          return fail(res, 502, "mock_send_failed")
        }
        const text = await r.text().catch(() => "")
        if (r.status !== 200) {
          // 웹훅이 거절 · 실패하면 그 상태 코드와 오류 본문 그대로(예: 429 tenant_full)
          res.status(r.status).type("application/json").send(text)
          return
        }
        /** @type {{ result: string }} */
        const got = JSON.parse(text)
        const replay = r.headers.get("x-webhook-replay") === "1"
        if (!replay && got.result === "applied")
          await transaction(db(), () => {
            db()
              .prepare(
                `INSERT INTO mock_outbox (tenant_id, channel, inquiry_id, customer, subject, version, status, last_event_id, last_body, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT (tenant_id, channel, inquiry_id) DO UPDATE SET
                   version = excluded.version, status = excluded.status, last_event_id = excluded.last_event_id,
                   last_body = excluded.last_body, updated_at = excluded.updated_at`,
              )
              .run(
                s.tenantId,
                channel,
                ev.inquiryId,
                ev.customer,
                ev.subject,
                ev.version,
                ev.status,
                ev.eventId,
                ev.raw,
                at,
              )
          })
        res.json({
          scenario,
          inquiryId: ev.inquiryId,
          eventId: ev.eventId,
          version: ev.version,
          status: ev.status,
          result: replay ? "duplicate" : got.result,
          replayOf: replay ? got.result : null,
          conversationId: conversationIdOf(
            db(),
            s.tenantId,
            channel,
            ev.inquiryId,
          ),
        })
      })
    },
  )
}
