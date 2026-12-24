// 모의 발신기 서버 시험(docs/spec/api.md 「모의 발신기」 · REQ-21 · T-103 서버 몫 · 판정 표 M1 – M5 · E58 · E67 · README N57 · N58)
//   발신기는 자기 서버로 HTTP를 보낸다 — 시험 앱(listen(0))의 되돌이 주소 그대로 · 비밀은 실행마다 무작위
import assert from "node:assert/strict"
import { createServer } from "node:net"
import { describe, it } from "node:test"
import { count, startApp } from "../helpers/app.mjs"
import { randomSecrets } from "../helpers/hook.mjs"
import { secretKey } from "../../src/server/webhook.js"
import { agentSnapshot } from "../../src/server/inbox.js"
import { TENANT_CONVERSATION_MAX } from "../../src/server/widget.js"

/** @typedef {import("node:sqlite").DatabaseSync} DB */

/** @param {DB} db @param {string} tenant @param {string} inquiryId */
const outbox = (db, tenant, inquiryId) => {
  const r = /** @type {any} */ (
    db
      .prepare(
        "SELECT version, status, last_event_id FROM mock_outbox WHERE tenant_id = ? AND inquiry_id = ?",
      )
      .get(tenant, inquiryId)
  )
  return r
    ? { version: r.version, status: r.status, last: r.last_event_id }
    : null
}

/** 발신기 부르기 @param {any} app @param {string} cookie @param {Record<string, unknown>} body */
async function send(app, cookie, body) {
  const r = await app.post("/api/inbox/mock-channel/send", body, { cookie })
  return { status: r.status, body: await r.json(), headers: r.headers }
}

/** @param {any} app @param {string} cookie */
async function list(app, cookie) {
  const r = await app.get("/api/inbox/mock-channel", { cookie })
  assert.equal(r.status, 200)
  return /** @type {any[]} */ ((await r.json()).items)
}

describe("모의 발신기", async () => {
  /** @type {string[]} */
  const logs = []
  const secrets = randomSecrets()
  const app = await startApp({
    webhook: { secrets },
    log: {
      info: (...a) => logs.push(JSON.stringify(a)),
      error: (...a) => logs.push(JSON.stringify(a)),
    },
  })
  const db = app.db()
  const cookie = await app.login("agent-a")
  /** @type {string[]} */
  const seen = []
  /** @param {Record<string, unknown>} body */
  const sendSeen = async (body) => {
    const r = await send(app, cookie, body)
    seen.push(JSON.stringify(r.body))
    return r
  }

  it("T-103 N57 목록 — 이 고객사 복사본만 · 시드 스토어 · 이메일 문의(버전 1) · 시나리오마다 보낼 수 있는지", async () => {
    const anon = await app.get("/api/inbox/mock-channel")
    assert.equal(anon.status, 401)
    const items = await list(app, cookie)
    seen.push(JSON.stringify(items))
    const seedHooks = count(
      db,
      "conversation WHERE tenant_id = 'a' AND channel <> 'web'",
    )
    assert.equal(items.length, seedHooks)
    for (const i of items) {
      assert.deepEqual(Object.keys(i).sort(), [
        "channel",
        "conversationId",
        "customer",
        "inquiryId",
        "scenarios",
        "status",
        "subject",
        "version",
      ])
      assert.equal(i.version, 1)
      assert.ok(i.conversationId)
      assert.deepEqual(i.scenarios.stale, { ok: false, reason: "version_one" })
      assert.deepEqual(
        i.scenarios.not_allowed,
        i.status === "done"
          ? { ok: true, reason: null }
          : { ok: false, reason: "not_done" },
      )
      for (const k of ["advance", "replay", "conflict"])
        assert.deepEqual(i.scenarios[k], { ok: true, reason: null })
    }
    // 다른 고객사 복사본은 없음
    const b = /** @type {{ inquiry_id: string }[]} */ (
      db
        .prepare("SELECT inquiry_id FROM mock_outbox WHERE tenant_id = 'b'")
        .all()
    ).map((r) => r.inquiry_id)
    assert.ok(b.length > 0)
    for (const i of items) assert.ok(!b.includes(i.inquiryId))
  })

  it("T-103 M1 새 문의 → 상태 바꾸기 셋(처리 중 → 완료 → 대기 · 추가 글) → 같은 이벤트 다시 → 버전 거꾸로 → 충돌 → 전이 표 밖", async () => {
    const n = await sendSeen({ channel: "store", scenario: "new" })
    assert.equal(n.status, 200)
    assert.deepEqual(Object.keys(n.body).sort(), [
      "conversationId",
      "eventId",
      "inquiryId",
      "replayOf",
      "result",
      "scenario",
      "status",
      "version",
    ])
    assert.equal(n.body.result, "applied")
    assert.equal(n.body.replayOf, null)
    assert.equal(n.body.version, 1)
    const q = n.body.inquiryId
    const conv = /** @type {any} */ (
      db
        .prepare("SELECT * FROM conversation WHERE id = ?")
        .get(n.body.conversationId)
    )
    assert.equal(conv.external_id, q)
    assert.equal(conv.channel, "store")
    assert.deepEqual(outbox(db, "a", q), {
      version: 1,
      status: "waiting",
      last: n.body.eventId,
    })

    const steps = [
      ["in_progress", 2],
      ["done", 3],
      ["waiting", 4],
    ]
    for (const [status, version] of steps) {
      const a = await sendSeen({
        channel: "store",
        scenario: "advance",
        inquiryId: q,
      })
      assert.equal(a.body.result, "applied")
      assert.equal(a.body.status, status)
      assert.equal(a.body.version, version)
    }
    // 「대기로」만 손님 글(첫 글 + 추가 글 — README N54)
    assert.equal(
      count(
        db,
        `message WHERE conversation_id = '${conv.id}' AND author = 'customer'`,
      ),
      2,
    )
    const last = outbox(db, "a", q)
    assert.deepEqual(last, { version: 4, status: "waiting", last: last?.last })

    const r = await sendSeen({
      channel: "store",
      scenario: "replay",
      inquiryId: q,
    })
    assert.equal(r.body.result, "duplicate")
    assert.equal(r.body.replayOf, "applied")
    assert.equal(r.body.eventId, last?.last)
    assert.deepEqual(outbox(db, "a", q), last)

    const s = await sendSeen({
      channel: "store",
      scenario: "stale",
      inquiryId: q,
    })
    assert.equal(s.body.result, "stale")
    assert.equal(s.body.version, 3)
    assert.deepEqual(outbox(db, "a", q), last)

    const c = await sendSeen({
      channel: "store",
      scenario: "conflict",
      inquiryId: q,
    })
    assert.equal(c.body.result, "conflict")
    assert.equal(c.body.version, 4)
    assert.equal(c.body.status, "in_progress")
    assert.deepEqual(outbox(db, "a", q), last)
    assert.equal(
      count(
        db,
        `webhook_review WHERE conversation_id = '${conv.id}' AND resolved_at IS NULL`,
      ),
      1,
    )
    // 처리 중 · 완료로 올려 전이 표 밖을 만듦
    await sendSeen({ channel: "store", scenario: "advance", inquiryId: q })
    await sendSeen({ channel: "store", scenario: "advance", inquiryId: q })
    assert.equal(outbox(db, "a", q)?.status, "done")
    const na = await sendSeen({
      channel: "store",
      scenario: "not_allowed",
      inquiryId: q,
    })
    assert.equal(na.body.result, "not_allowed")
    assert.equal(na.body.status, "in_progress")
    assert.equal(na.body.version, 7)
  })

  it("T-103 M2 E58 보낼 수 없는 시나리오 → 409 scenario_not_applicable + 까닭 · 보내지 않음", async () => {
    const n = await sendSeen({ channel: "email", scenario: "new" })
    const q = n.body.inquiryId
    const before = count(db, `webhook_event WHERE inquiry_id = '${q}'`)
    const stale = await sendSeen({
      channel: "email",
      scenario: "stale",
      inquiryId: q,
    })
    assert.equal(stale.status, 409)
    assert.equal(stale.body.error, "scenario_not_applicable")
    assert.equal(stale.body.reason, "version_one")
    const na = await sendSeen({
      channel: "email",
      scenario: "not_allowed",
      inquiryId: q,
    })
    assert.equal(na.status, 409)
    assert.equal(na.body.reason, "not_done")
    assert.equal(count(db, `webhook_event WHERE inquiry_id = '${q}'`), before)
  })

  it("T-103 M4 모르는 문의 · 다른 고객사 · 다른 채널 404 · 본문 꼴 400", async () => {
    const other = /** @type {{ inquiry_id: string, channel: string }} */ (
      db
        .prepare(
          "SELECT inquiry_id, channel FROM mock_outbox WHERE tenant_id = 'b' ORDER BY updated_at, rowid",
        )
        .get()
    )
    for (const body of [
      { channel: "store", scenario: "replay", inquiryId: "q_nothere00" },
      {
        channel: other.channel,
        scenario: "replay",
        inquiryId: other.inquiry_id,
      },
    ]) {
      const r = await sendSeen(body)
      assert.equal(r.status, 404, JSON.stringify(body))
    }
    const mine = (await list(app, cookie))[0]
    const wrongChannel = await sendSeen({
      channel: mine.channel === "store" ? "email" : "store",
      scenario: "replay",
      inquiryId: mine.inquiryId,
    })
    assert.equal(wrongChannel.status, 404)
    for (const body of [
      { channel: "store", scenario: "new", inquiryId: mine.inquiryId },
      { channel: "store", scenario: "replay" },
      { channel: "web", scenario: "new" },
      { channel: "store", scenario: "bad_signature" },
      { channel: "store", scenario: "new", secret: "x" },
    ]) {
      const r = await sendSeen(body)
      assert.equal(r.status, 400, JSON.stringify(body))
    }
  })

  it("T-103 N57 시드 문의로 바로 사고 — 같은 이벤트 다시 duplicate · 충돌 conflict", async () => {
    const seedItem = (await list(app, cookie)).find(
      (/** @type {any} */ i) => i.version === 1 && i.status === "waiting",
    )
    assert.ok(seedItem)
    const r = await sendSeen({
      channel: seedItem.channel,
      scenario: "replay",
      inquiryId: seedItem.inquiryId,
    })
    assert.equal(r.body.result, "duplicate")
    assert.equal(r.body.replayOf, "applied")
    const c = await sendSeen({
      channel: seedItem.channel,
      scenario: "conflict",
      inquiryId: seedItem.inquiryId,
    })
    assert.equal(c.body.result, "conflict")
    assert.equal(c.body.conversationId, seedItem.conversationId)
  })

  it("T-103 N58 상담원이 이미 그 상태로 바꾼 문의의 충돌 시나리오 → 받은 결과 그대로(same)", async () => {
    const n = await sendSeen({ channel: "store", scenario: "new" })
    // 발신기 conflict는 복사본(대기)의 다음 상태(처리 중)를 같은 버전으로 — 상담원이 먼저 처리 중으로 바꿔 둠
    await app.post(
      `/api/inbox/conversations/${n.body.conversationId}/status`,
      { status: "in_progress" },
      { cookie },
    )
    const c = await sendSeen({
      channel: "store",
      scenario: "conflict",
      inquiryId: n.body.inquiryId,
    })
    assert.equal(c.status, 200)
    assert.equal(c.body.result, "same")
  })

  it("T-103 M5 두 탭이 같은 문의에 상태 바꾸기를 함께 → 차례로 둘 다 반영(버전 둘)", async () => {
    const n = await sendSeen({ channel: "email", scenario: "new" })
    const q = n.body.inquiryId
    const other = await app.login("agent-a")
    const both = await Promise.all([
      send(app, cookie, {
        channel: "email",
        scenario: "advance",
        inquiryId: q,
      }),
      send(app, other, { channel: "email", scenario: "advance", inquiryId: q }),
    ])
    assert.deepEqual(
      both.map((r) => [r.body.result, r.body.version, r.body.status]).sort(),
      [
        ["applied", 2, "in_progress"],
        ["applied", 3, "done"],
      ],
    )
    assert.deepEqual(outbox(db, "a", q)?.status, "done")
  })

  it("T-103 M3 비밀 값이 응답 · 로그 · 스냅샷 어디에도 없음", () => {
    const hay = [...seen, ...logs, JSON.stringify(agentSnapshot(db, "a"))].join(
      "\n",
    )
    assert.ok(seen.length > 10)
    for (const [k, secret] of secrets) {
      for (const form of [
        secret.toString("hex"),
        secret.toString("base64"),
        secret.toString("base64url"),
      ])
        assert.ok(!hay.includes(form), `${k} 비밀이 샘`)
    }
    assert.ok(!/x-signature|v1=[0-9a-f]{64}/i.test(hay), "서명 머리글이 샘")
    assert.ok(secrets.get(secretKey("a", "store")))
  })
})

describe("모의 발신기 — 빈도 · 웹훅 거절 그대로", async () => {
  const secrets = randomSecrets()
  const app = await startApp({ webhook: { secrets } })
  const db = app.db()

  it("T-57 상담원마다 1분 30번 — 31번째 429 + Retry-After · 보내지 않음", async () => {
    const cookie = await app.login("agent-a")
    const item = (await list(app, cookie))[0]
    for (let i = 0; i < 30; i++) {
      const r = await send(app, cookie, {
        channel: item.channel,
        scenario: "replay",
        inquiryId: item.inquiryId,
      })
      assert.equal(r.status, 200, `${i}`)
    }
    const r = await send(app, cookie, {
      channel: item.channel,
      scenario: "new",
    })
    assert.equal(r.status, 429)
    assert.equal(r.body.error, "rate_limited")
    assert.ok(Number(r.headers.get("retry-after")) >= 1)
    // 다른 상담원(다른 고객사)은 따로
    const b = await app.login("agent-b")
    const rb = await send(app, b, { channel: "store", scenario: "new" })
    assert.equal(rb.status, 200)
  })

  it("T-57 웹훅이 거절하면 그 상태 코드 · 오류 본문 그대로(429 tenant_full) · 복사본 그대로", async () => {
    const cookie = await app.login("agent-b")
    const have = count(db, "conversation WHERE tenant_id = 'b'")
    const insert = db.prepare(
      `INSERT INTO conversation (id, tenant_id, channel, status, customer_label, visitor_id, external_id, subject, state_version, unread, created_at, last_message_at)
       VALUES (?, 'b', 'email', 'waiting', 'x', NULL, ?, NULL, 1, 0, ?, ?)`,
    )
    const at = new Date().toISOString()
    for (let i = have; i < TENANT_CONVERSATION_MAX; i++)
      insert.run(`c_fillb${i}`, `mail-b-${i}`, at, at)
    const before = count(db, "mock_outbox WHERE tenant_id = 'b'")
    const r = await send(app, cookie, { channel: "email", scenario: "new" })
    assert.equal(r.status, 429)
    assert.equal(r.body.error, "tenant_full")
    assert.equal(count(db, "mock_outbox WHERE tenant_id = 'b'"), before)
  })
})

describe("모의 발신기 — 자기 서버에 닿지 못함(E67)", async () => {
  // 받기만 하고 답하지 않는 소켓 — 시간 한도 넘김. 끊긴 요청의 연결이 남아 close가 끝나지 않으므로 소켓을 모아 두고 끊는다(이미 끊긴 소켓을 다시 끊어도 됨)
  /** @type {Set<import("node:net").Socket>} */
  const sockets = new Set()
  const silent = createServer((sock) => {
    sockets.add(sock)
  })
  await new Promise((r) => silent.listen(0, "127.0.0.1", () => r(undefined)))
  const silentPort = /** @type {import("node:net").AddressInfo} */ (
    silent.address()
  ).port
  const closed = createServer()
  await new Promise((r) => closed.listen(0, "127.0.0.1", () => r(undefined)))
  const closedPort = /** @type {import("node:net").AddressInfo} */ (
    closed.address()
  ).port
  await new Promise((r) => closed.close(() => r(undefined)))
  let target = `http://127.0.0.1:${closedPort}`
  const app = await startApp({
    webhook: {
      secrets: randomSecrets(),
      selfUrl: () => target,
      timeoutMs: 300,
    },
  })
  const db = app.db()

  it("T-103 E67 연결 거절 · 시간 넘김 → 502 mock_send_failed · 복사본 · 웹훅 기록 그대로", async () => {
    const cookie = await app.login("agent-a")
    const item = (await list(app, cookie))[0]
    try {
      for (const url of [
        `http://127.0.0.1:${closedPort}`,
        `http://127.0.0.1:${silentPort}`,
      ]) {
        target = url
        const before = [
          count(db, "mock_outbox WHERE tenant_id = 'a'"),
          count(db, `webhook_event WHERE inquiry_id = '${item.inquiryId}'`),
        ]
        const r = await send(app, cookie, {
          channel: item.channel,
          scenario: "advance",
          inquiryId: item.inquiryId,
        })
        assert.equal(r.status, 502, url)
        assert.equal(r.body.error, "mock_send_failed")
        assert.deepEqual(
          [
            count(db, "mock_outbox WHERE tenant_id = 'a'"),
            count(db, `webhook_event WHERE inquiry_id = '${item.inquiryId}'`),
          ],
          before,
        )
        assert.equal(outbox(db, "a", item.inquiryId)?.version, 1)
      }
    } finally {
      for (const sock of sockets) sock.destroy()
      await new Promise((r) => silent.close(() => r(undefined)))
    }
  })
})
