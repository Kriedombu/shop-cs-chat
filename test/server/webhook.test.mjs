// 웹훅 받기 서버 시험(docs/spec/api.md 「웹훅 받기」 · data-model.md 「판정 규칙」 · 「웹훅 이벤트」 · REQ-19 · REQ-20)
//   비밀은 실행마다 무작위(test/helpers/hook.mjs) · 문의 · 이벤트 ID는 시험마다 새로(표지 — 시험 위생 ⑨)
//   판정 표(plan b8 4절) S1 – S6 · V1 – V10 · T1 – T3 · T5 — 서버가 다시 뜨는 T4는 webhook-restart.test.mjs
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { count, startApp } from "../helpers/app.mjs"
import { payload, randomSecrets, sendHook } from "../helpers/hook.mjs"
import { setEventInsertFault } from "../../src/server/events.js"
import { agentSnapshot } from "../../src/server/inbox.js"
import { TENANT_CONVERSATION_MAX } from "../../src/server/widget.js"
import { signatureHeader, secretKey } from "../../src/server/webhook.js"

/** @typedef {import("node:sqlite").DatabaseSync} DB */

/** DB 전체 지문 — 거절 · 롤백 뒤 「아무것도 바뀌지 않음」 @param {DB} db */
const fingerprint = (db) =>
  JSON.stringify({
    messages: count(db, "message"),
    events: count(db, "event"),
    hooks: count(db, "webhook_event"),
    conversations: db
      .prepare(
        "SELECT id, status, state_version, unread, last_message_at FROM conversation ORDER BY id",
      )
      .all(),
    reviews: db
      .prepare("SELECT id, resolved_at FROM webhook_review ORDER BY id")
      .all(),
  })

/** 그 문의의 대화 @param {DB} db @param {string} inquiryId @param {string} [tenant] */
const convOf = (db, inquiryId, tenant = "a") =>
  /** @type {any} */ (
    db
      .prepare(
        "SELECT * FROM conversation WHERE tenant_id = ? AND external_id = ?",
      )
      .get(tenant, inquiryId)
  )

/** 그 문의의 웹훅 기록(받은 차례) @param {DB} db @param {string} inquiryId */
const hookRows = (db, inquiryId) =>
  /** @type {any[]} */ (
    db
      .prepare(
        "SELECT * FROM webhook_event WHERE inquiry_id = ? ORDER BY received_at, rowid",
      )
      .all(inquiryId)
  )

/** 그 대화의 이벤트 종류(차례) @param {DB} db @param {string} conversationId */
const eventTypes = (db, conversationId) =>
  /** @type {{ type: string }[]} */ (
    db
      .prepare("SELECT type FROM event WHERE conversation_id = ? ORDER BY seq")
      .all(conversationId)
  ).map((e) => e.type)

/** 그 대화의 글 — node:sqlite 줄은 프로토타입 없는 객체라 보통 객체로 옮김 @param {DB} db @param {string} conversationId */
const messagesOf = (db, conversationId) =>
  /** @type {any[]} */ (
    db
      .prepare(
        "SELECT author, body FROM message WHERE conversation_id = ? ORDER BY created_at, rowid",
      )
      .all(conversationId)
  ).map((m) => ({ author: m.author, body: m.body }))

/**
 * 보내고 결과 · 응답 글을 받음
 * @param {any} app @param {any} secrets @param {import("../helpers/hook.mjs").HookOpts} o
 */
async function hook(app, secrets, o) {
  const r = await sendHook(app, secrets, o)
  const text = await r.text()
  return {
    status: r.status,
    text,
    body: text ? JSON.parse(text) : null,
    replay: r.headers.get("x-webhook-replay"),
  }
}

describe("웹훅 받기 — 판정", async () => {
  const secrets = randomSecrets()
  const app = await startApp({ webhook: { secrets } })
  const db = app.db()

  it("T-90 새 문의(스토어 · 이메일) → 한 번 반영 · 대화 · 손님 글 하나 · 이벤트(만들어짐 · 글 · 기록)", async () => {
    for (const channel of /** @type {const} */ (["store", "email"])) {
      const p = payload({ customer: { name: "  한결 " }, subject: "포장 문의" })
      const r = await hook(app, secrets, { channel, body: p })
      assert.equal(r.status, 200)
      assert.deepEqual(r.body, { result: "applied" })
      assert.equal(r.replay, null)
      const c = convOf(db, p.inquiryId)
      assert.equal(c.channel, channel)
      assert.equal(c.status, "waiting")
      assert.equal(c.state_version, 1)
      assert.equal(c.customer_label, "한결")
      assert.equal(c.subject, "포장 문의")
      assert.equal(c.unread, 1)
      assert.deepEqual(messagesOf(db, c.id), [
        { author: "customer", body: "시험 첫 글입니다." },
      ])
      assert.deepEqual(eventTypes(db, c.id), [
        "conversation.created",
        "message.created",
        "webhook.logged",
      ])
      const rows = hookRows(db, p.inquiryId)
      assert.equal(rows.length, 1)
      assert.equal(rows[0].conversation_id, c.id)
      assert.equal(rows[0].result, "applied")
      assert.equal(rows[0].response_body, '{"result":"applied"}')
    }
  })

  it("T-91 C-026 같은 이벤트 ID가 다시 옴(상태가 바뀐 뒤 포함) → 처음 응답 본문 그대로 + X-Webhook-Replay · 반영 0", async () => {
    const first = payload()
    const raw = JSON.stringify(first)
    const r1 = await hook(app, secrets, { raw })
    assert.equal(r1.body.result, "applied")
    // 상태가 바뀜(버전 2 · 처리 중)
    const r2 = await hook(app, secrets, {
      body: payload({
        inquiryId: first.inquiryId,
        version: 2,
        status: "in_progress",
        body: undefined,
      }),
    })
    assert.equal(r2.body.result, "applied")
    const before = fingerprint(db)
    // 같은 이벤트(같은 바이트 · 새 서명 시각)
    const again = await hook(app, secrets, { raw })
    assert.equal(again.status, 200)
    assert.equal(again.text, r1.text)
    assert.equal(again.replay, "1")
    assert.equal(fingerprint(db), before)
    assert.equal(convOf(db, first.inquiryId).status, "in_progress")
    // 본문을 바꿔도 이벤트 ID가 같으면 같은 이벤트(W01이 판정보다 먼저)
    const changed = await hook(app, secrets, {
      body: { ...first, status: "done", version: 9 },
    })
    assert.equal(changed.text, r1.text)
    assert.equal(changed.replay, "1")
    assert.equal(fingerprint(db), before)
  })

  it("T-91 E59 같은 이벤트 둘이 함께 옴 → 하나만 반영 · 다른 하나는 처음 응답 그대로", async () => {
    const p = payload()
    const raw = JSON.stringify(p)
    const both = await Promise.all([
      hook(app, secrets, { raw }),
      hook(app, secrets, { raw }),
    ])
    assert.deepEqual(both.map((r) => [r.status, r.text, r.replay]).sort(), [
      [200, '{"result":"applied"}', null],
      [200, '{"result":"applied"}', "1"],
    ])
    const c = convOf(db, p.inquiryId)
    assert.equal(messagesOf(db, c.id).length, 1)
    assert.equal(hookRows(db, p.inquiryId).length, 1)
  })

  it("T-92 다른 이벤트 ID · 같은 버전 · 같은 상태 → same · 기록만(상태 · 글 그대로)", async () => {
    const p = payload()
    await hook(app, secrets, { body: p })
    const c = convOf(db, p.inquiryId)
    const r = await hook(app, secrets, {
      body: payload({ inquiryId: p.inquiryId, body: "다른 글" }),
    })
    assert.deepEqual(r.body, { result: "same" })
    assert.equal(convOf(db, p.inquiryId).status, "waiting")
    assert.equal(messagesOf(db, c.id).length, 1)
    assert.deepEqual(
      hookRows(db, p.inquiryId).map((h) => h.result),
      ["applied", "same"],
    )
    assert.deepEqual(eventTypes(db, c.id).slice(-1), ["webhook.logged"])
  })

  it("T-93 N56 N13 같은 버전 · 다른 상태 → 충돌(상태 그대로 · 확인 필요) · 겹치면 마지막 충돌 · 더 높은 버전이면 풀림", async () => {
    const p = payload()
    await hook(app, secrets, { body: p })
    const c = convOf(db, p.inquiryId)
    const login = await app.login("agent-a")
    const r = await hook(app, secrets, {
      body: payload({
        inquiryId: p.inquiryId,
        status: "in_progress",
        body: undefined,
      }),
    })
    assert.deepEqual(r.body, { result: "conflict" })
    assert.equal(convOf(db, p.inquiryId).status, "waiting")
    const detail = await (
      await app.get(`/api/inbox/conversations/${c.id}`, { cookie: login })
    ).json()
    assert.equal(detail.needsReview, true)
    assert.deepEqual(Object.keys(detail.review).sort(), [
      "currentStatus",
      "incomingStatus",
      "receivedAt",
      "version",
    ])
    assert.equal(detail.review.currentStatus, "waiting")
    assert.equal(detail.review.incomingStatus, "in_progress")
    assert.equal(detail.review.version, 1)
    const list = await (
      await app.get("/api/inbox/conversations?channel=store", { cookie: login })
    ).json()
    assert.equal(
      list.items.find((/** @type {any} */ i) => i.id === c.id)?.needsReview,
      true,
    )
    // 겹친 충돌 — 같은 버전의 셋째 상태 → 앞 줄을 닫고 새 줄
    const r3 = await hook(app, secrets, {
      body: payload({
        inquiryId: p.inquiryId,
        status: "done",
        body: undefined,
      }),
    })
    assert.equal(r3.body.result, "conflict")
    const reviews = /** @type {any[]} */ (
      db
        .prepare(
          "SELECT incoming_status, resolved_at FROM webhook_review WHERE conversation_id = ? ORDER BY created_at, rowid",
        )
        .all(c.id)
    )
    assert.equal(reviews.length, 2)
    assert.ok(reviews[0].resolved_at)
    assert.equal(reviews[1].resolved_at, null)
    assert.equal(reviews[1].incoming_status, "done")
    // 상담원이 상태를 바꿔도 풀리지 않음(N13)
    await app.post(
      `/api/inbox/conversations/${c.id}/status`,
      { status: "in_progress" },
      { cookie: login },
    )
    assert.equal(
      count(
        db,
        `webhook_review WHERE conversation_id = '${c.id}' AND resolved_at IS NULL`,
      ),
      1,
    )
    // 더 높은 버전 반영 → 풀림 · 이벤트 review null
    const up = await hook(app, secrets, {
      body: payload({
        inquiryId: p.inquiryId,
        version: 2,
        status: "done",
        body: undefined,
      }),
    })
    assert.equal(up.body.result, "applied")
    assert.equal(
      count(
        db,
        `webhook_review WHERE conversation_id = '${c.id}' AND resolved_at IS NULL`,
      ),
      0,
    )
    const reviewEvents = /** @type {any[]} */ (
      db
        .prepare(
          "SELECT data FROM event WHERE conversation_id = ? AND type = 'conversation.review' ORDER BY seq",
        )
        .all(c.id)
    ).map((e) => JSON.parse(e.data).review)
    assert.equal(reviewEvents.length, 3)
    assert.equal(reviewEvents[0].incomingStatus, "in_progress")
    assert.equal(reviewEvents[1].incomingStatus, "done")
    assert.equal(reviewEvents[2], null)
    const after = await (
      await app.get(`/api/inbox/conversations/${c.id}`, { cookie: login })
    ).json()
    assert.equal(after.needsReview, false)
    assert.equal(after.review, null)
    assert.equal(after.status, "done")
  })

  it("T-94 높은 버전 뒤 낮은 버전 → stale · 상태 그대로", async () => {
    const p = payload()
    await hook(app, secrets, { body: p })
    await hook(app, secrets, {
      body: payload({
        inquiryId: p.inquiryId,
        version: 2,
        status: "in_progress",
        body: undefined,
      }),
    })
    const r = await hook(app, secrets, {
      body: payload({
        inquiryId: p.inquiryId,
        version: 1,
        status: "done",
        body: "늦게 온 글",
      }),
    })
    assert.deepEqual(r.body, { result: "stale" })
    const c = convOf(db, p.inquiryId)
    assert.equal(c.status, "in_progress")
    assert.equal(c.state_version, 2)
    // 기록만 — 글이 있어도 메시지 0(N54)
    assert.equal(messagesOf(db, c.id).length, 1)
  })

  it("T-95 높은 버전 · 전이 표 밖(완료 → 처리 중) → not_allowed · 상태 그대로", async () => {
    const p = payload()
    await hook(app, secrets, { body: p })
    await hook(app, secrets, {
      body: payload({
        inquiryId: p.inquiryId,
        version: 2,
        status: "done",
        body: undefined,
      }),
    })
    const r = await hook(app, secrets, {
      body: payload({
        inquiryId: p.inquiryId,
        version: 3,
        status: "in_progress",
        body: undefined,
      }),
    })
    assert.deepEqual(r.body, { result: "not_allowed" })
    const c = convOf(db, p.inquiryId)
    assert.equal(c.status, "done")
    assert.equal(c.state_version, 2)
  })

  it("T-101 N2 상담원이 바꾼 상태 기준 — 처리 중으로 바꾼 뒤 같은 버전 · 처리 중 → same", async () => {
    const p = payload()
    await hook(app, secrets, { body: p })
    const c = convOf(db, p.inquiryId)
    const login = await app.login("agent-a")
    await app.post(
      `/api/inbox/conversations/${c.id}/status`,
      { status: "in_progress" },
      { cookie: login },
    )
    // 상담원 변경은 버전을 올리지 않음
    assert.equal(convOf(db, p.inquiryId).state_version, 1)
    const r = await hook(app, secrets, {
      body: payload({
        inquiryId: p.inquiryId,
        status: "in_progress",
        body: undefined,
      }),
    })
    assert.deepEqual(r.body, { result: "same" })
    assert.equal(
      count(db, `webhook_review WHERE conversation_id = '${c.id}'`),
      0,
    )
  })

  it("T-90 N54 상태만 바뀌는 높은 버전(글 없음) → 상태 · 버전만 · 「대기로」 글이 있으면 손님 추가 글 하나", async () => {
    const p = payload()
    await hook(app, secrets, { body: p })
    const c0 = convOf(db, p.inquiryId)
    await hook(app, secrets, {
      body: payload({
        inquiryId: p.inquiryId,
        version: 2,
        status: "in_progress",
        body: undefined,
      }),
    })
    const c1 = convOf(db, p.inquiryId)
    assert.equal(c1.status, "in_progress")
    assert.equal(c1.state_version, 2)
    assert.equal(c1.last_message_at, c0.last_message_at)
    assert.equal(messagesOf(db, c0.id).length, 1)
    await hook(app, secrets, {
      body: payload({
        inquiryId: p.inquiryId,
        version: 3,
        status: "done",
        body: undefined,
      }),
    })
    const r = await hook(app, secrets, {
      body: payload({
        inquiryId: p.inquiryId,
        version: 4,
        status: "waiting",
        body: "  다시 여쭙니다. ",
      }),
    })
    assert.equal(r.body.result, "applied")
    const c2 = convOf(db, p.inquiryId)
    assert.equal(c2.status, "waiting")
    assert.equal(c2.unread, 2)
    assert.deepEqual(messagesOf(db, c0.id).at(-1), {
      author: "customer",
      body: "다시 여쭙니다.",
    })
    assert.deepEqual(eventTypes(db, c0.id).slice(-3), [
      "conversation.status",
      "message.created",
      "webhook.logged",
    ])
  })

  it("T-101 N55 대화 없는 문의에 처리 중이 먼저 → 기록만(대화 없음) · 뒤에 대기가 오면 대화가 생기고 앞 기록이 이어짐", async () => {
    const p = payload({ status: "in_progress", version: 3, body: undefined })
    const r1 = await hook(app, secrets, { body: p })
    assert.deepEqual(r1.body, { result: "not_allowed" })
    assert.equal(convOf(db, p.inquiryId), undefined)
    assert.equal(hookRows(db, p.inquiryId)[0].conversation_id, null)
    // 버전이 낮아도 「없음」에는 지금 버전이 없어 대기면 반영
    const r2 = await hook(app, secrets, {
      body: payload({ inquiryId: p.inquiryId, version: 1 }),
    })
    assert.deepEqual(r2.body, { result: "applied" })
    const c = convOf(db, p.inquiryId)
    assert.equal(c.state_version, 1)
    assert.deepEqual(
      hookRows(db, p.inquiryId).map((h) => [h.result, h.conversation_id]),
      [
        ["not_allowed", c.id],
        ["applied", c.id],
      ],
    )
    const login = await app.login("agent-a")
    const detail = await (
      await app.get(`/api/inbox/conversations/${c.id}`, { cookie: login })
    ).json()
    assert.deepEqual(
      detail.webhookLog.map((/** @type {any} */ l) => [
        l.result,
        l.version,
        l.status,
      ]),
      [
        ["not_allowed", 3, "in_progress"],
        ["applied", 1, "waiting"],
      ],
    )
    assert.deepEqual(Object.keys(detail.webhookLog[0]).sort(), [
      "eventId",
      "receivedAt",
      "result",
      "status",
      "version",
    ])
  })

  it("T-90 N54 새 문의인데 본문 글이 없음 → 400 invalid_payload · 변경 0", async () => {
    const before = fingerprint(db)
    const r = await hook(app, secrets, { body: payload({ body: undefined }) })
    assert.equal(r.status, 400)
    assert.equal(r.body.error, "invalid_payload")
    assert.equal(fingerprint(db), before)
  })

  it("T-16 고객사는 훅 키가 정함 — 같은 문의 ID라도 고객사마다 따로", async () => {
    const p = payload()
    await hook(app, secrets, { tenant: "a", body: p })
    await hook(app, secrets, {
      tenant: "b",
      body: payload({ inquiryId: p.inquiryId }),
    })
    const a = convOf(db, p.inquiryId, "a")
    const b = convOf(db, p.inquiryId, "b")
    assert.ok(a && b && a.id !== b.id)
    // b의 비밀로 a의 훅 키에 서명하면 거절
    const wrong = await hook(app, secrets, {
      tenant: "a",
      secret: /** @type {Buffer} */ (secrets.get(secretKey("b", "store"))),
      body: payload(),
    })
    assert.equal(wrong.body.error, "signature_invalid")
  })

  it("T-24 웹훅 응답 칸은 result 하나 · 스냅샷 대화에 review · webhookLog(웹 채팅은 null · [])", async () => {
    const p = payload()
    const r = await hook(app, secrets, { body: p })
    assert.deepEqual(Object.keys(r.body), ["result"])
    const snap = agentSnapshot(db, "a")
    const c = convOf(db, p.inquiryId)
    const mine = snap.find((s) => s.id === c.id)
    assert.ok(mine)
    assert.equal(mine.review, null)
    assert.deepEqual(
      mine.webhookLog.map((l) => l.result),
      ["applied"],
    )
    const web = snap.find((s) => s.channel === "web")
    assert.ok(web)
    assert.equal(web.review, null)
    assert.deepEqual(web.webhookLog, [])
    assert.equal(web.needsReview, false)
  })
})

describe("웹훅 받기 — 거절은 아무것도 바꾸지 않음", async () => {
  const secrets = randomSecrets()
  const app = await startApp({ webhook: { secrets } })
  const db = app.db()
  const secret = /** @type {Buffer} */ (secrets.get(secretKey("a", "store")))
  const now = () => Math.floor(Date.now() / 1000)

  /** @param {import("../helpers/hook.mjs").HookOpts} o @param {number} status @param {string} [error] */
  async function rejected(o, status, error) {
    const before = fingerprint(db)
    const r = await hook(app, secrets, o)
    assert.equal(r.status, status, JSON.stringify(o).slice(0, 120))
    if (error) assert.equal(r.body.error, error)
    assert.equal(fingerprint(db), before)
  }

  it("T-96 T-102 서명이 다름 · 본문 한 글자 · 공백만 바꿈 → 400 signature_invalid", async () => {
    const p = payload({ body: "원래 글" })
    const raw = JSON.stringify(p)
    const t = now()
    const sig = signatureHeader(secret, t, raw)
    // 다른 비밀
    await rejected(
      {
        raw,
        secret: /** @type {Buffer} */ (secrets.get(secretKey("a", "email"))),
      },
      400,
      "signature_invalid",
    )
    // 서명은 그대로 · 본문 한 글자
    await rejected(
      { raw: raw.replace("원래 글", "원래 굴"), t, signature: sig },
      400,
      "signature_invalid",
    )
    // 서명은 그대로 · 공백만(같은 JSON을 다시 직렬화 — 다시 직렬화해 계산하는 옛 꼴이면 통과해 빨강)
    await rejected(
      { raw: JSON.stringify(p, null, 1), t, signature: sig },
      400,
      "signature_invalid",
    )
    // 같은 바이트면 받음(빈 통과 막기)
    const ok = await hook(app, secrets, { raw, t, signature: sig })
    assert.equal(ok.body.result, "applied")
  })

  it("T-96 E50 서명 머리글 없음 · 꼴이 틀림 → 400 signature_invalid(서버 오류 아님)", async () => {
    const raw = JSON.stringify(payload())
    const t = now()
    const good = signatureHeader(secret, t, raw)
    const hex = good.split("v1=")[1]
    for (const signature of [
      null,
      "",
      `v1=${hex}`,
      `t=${t}`,
      `t=${t},v1=${hex.slice(0, 62)}`,
      `t=${t},v1=${hex}00`,
      `t=${t},v1=${hex.toUpperCase()}`,
      `t=${t},v1=${"z".repeat(64)}`,
      `t=${t}, v1=${hex}`,
      `v1=${hex},t=${t}`,
      `t=x,v1=${hex}`,
    ])
      await rejected({ raw, signature }, 400, "signature_invalid")
  })

  it("T-98 보낸 시각이 ±300초 밖 → 400 timestamp_out_of_range(안이면 받음)", async () => {
    for (const dt of [-301, 301, -100_000])
      await rejected(
        { body: payload(), t: now() + dt },
        400,
        "timestamp_out_of_range",
      )
    const inside = await hook(app, secrets, { body: payload(), t: now() - 290 })
    assert.equal(inside.body.result, "applied")
  })

  it("T-97 필수 칸 빠짐 · 꼴 틀림 · 모르는 칸 · JSON 아님 → 400 invalid_payload", async () => {
    const base = payload()
    /** @type {Record<string, unknown>[]} */
    const bad = []
    for (const k of [
      "eventId",
      "inquiryId",
      "version",
      "status",
      "sentAt",
      "customer",
      "subject",
    ]) {
      const b = /** @type {Record<string, unknown>} */ ({ ...base })
      delete b[k]
      bad.push(b)
    }
    bad.push(
      { ...base, version: 0 },
      { ...base, version: 1.5 },
      { ...base, version: "1" },
      { ...base, status: "closed" },
      { ...base, eventId: "한글" },
      { ...base, eventId: "x".repeat(65) },
      { ...base, sentAt: "어제" },
      { ...base, customer: { name: "  " } },
      { ...base, customer: { name: "x", tenant: "b" } },
      { ...base, subject: "x".repeat(201) },
      { ...base, body: "x".repeat(2001) },
      { ...base, body: "   " },
      { ...base, tenant: "b" },
      { ...base, orderNo: "OD 1" },
    )
    for (const body of bad) await rejected({ body }, 400, "invalid_payload")
    // 이메일에 주문 번호
    await rejected(
      { channel: "email", body: { ...payload(), orderNo: "OD-1" } },
      400,
      "invalid_payload",
    )
    for (const raw of ["", "{", "[]", "null", '"x"'])
      await rejected({ raw }, 400, "invalid_payload")
    // 스토어 주문 번호는 꼴만 봄(연결은 B11)
    const order = await hook(app, secrets, {
      body: { ...payload(), orderNo: "OD-20261221-0417" },
    })
    assert.equal(order.body.result, "applied")
  })

  it("T-97 E53 E54 모르는 채널 · 훅 키 404 · 64KB 넘음 413", async () => {
    await rejected({ key: "h_nothere00" }, 404, "not_found")
    const raw = JSON.stringify(payload())
    const before = fingerprint(db)
    const web = await fetch(`${app.base}/hooks/web/h_a4t9k2p7`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-signature": signatureHeader(secret, now(), raw),
      },
      body: raw,
    })
    assert.equal(web.status, 404)
    assert.equal(fingerprint(db), before)
    // 64KB + 1 — 꼴이 맞는 JSON(본문 글 칸이 큼)
    const big = JSON.stringify({ ...payload(), body: "가".repeat(30_000) })
    assert.ok(Buffer.byteLength(big) > 64 * 1024)
    await rejected({ raw: big }, 413, "payload_too_large")
  })
})

describe("웹훅 받기 — 고객사 대화 수 상한", async () => {
  const secrets = randomSecrets()
  const app = await startApp({ webhook: { secrets } })
  const db = app.db()

  it("T-57 E28 대화 1,000개에서 새 문의 → 429 tenant_full · 기록 0 · 이미 있는 문의의 상태 이벤트는 받음", async () => {
    const known = payload()
    await sendHook(app, secrets, { body: known })
    const have = count(db, "conversation WHERE tenant_id = 'a'")
    const insert = db.prepare(
      `INSERT INTO conversation (id, tenant_id, channel, status, customer_label, visitor_id, external_id, subject, state_version, unread, created_at, last_message_at)
       VALUES (?, 'a', 'email', 'waiting', 'x', NULL, ?, NULL, 1, 0, ?, ?)`,
    )
    const at = new Date().toISOString()
    for (let i = have; i < TENANT_CONVERSATION_MAX; i++)
      insert.run(`c_fill${i}`, `mail-${i}`, at, at)
    const p = payload()
    const before = fingerprint(db)
    const r = await sendHook(app, secrets, { body: p })
    assert.equal(r.status, 429)
    assert.equal((await r.json()).error, "tenant_full")
    assert.equal(fingerprint(db), before)
    assert.equal(hookRows(db, p.inquiryId).length, 0)
    const up = await sendHook(app, secrets, {
      body: payload({
        inquiryId: known.inquiryId,
        version: 2,
        status: "done",
        body: undefined,
      }),
    })
    assert.deepEqual(await up.json(), { result: "applied" })
  })
})

describe("웹훅 받기 — 트랜잭션 · 응답", async () => {
  const secrets = randomSecrets()
  /** @type {import("../../src/server/webhook.js").WebhookFault} */
  const fault = {}
  const app = await startApp({ webhook: { secrets, fault } })
  const db = app.db()

  it("T-99 E55 기록 INSERT 뒤 · 반영 전에 실패 → 500 · 기록 · 대화 · 글 · 이벤트 모두 없음 → 다시 보내면 한 번 반영", async () => {
    const raw = JSON.stringify(payload())
    const { inquiryId } = JSON.parse(raw)
    const before = fingerprint(db)
    fault.mid = true
    try {
      const r = await sendHook(app, secrets, { raw })
      assert.equal(r.status, 500)
      assert.equal((await r.json()).error, "internal")
    } finally {
      delete fault.mid
    }
    assert.equal(fingerprint(db), before)
    assert.equal(hookRows(db, inquiryId).length, 0)
    const again = await sendHook(app, secrets, { raw })
    assert.deepEqual(await again.json(), { result: "applied" })
    assert.equal(again.headers.get("x-webhook-replay"), null)
    assert.equal(hookRows(db, inquiryId).length, 1)
  })

  it("T-100 E56 커밋 뒤 응답이 가지 않음 → 다시 보내면 W01 · 처음 응답 그대로 · 반영 한 번", async () => {
    const raw = JSON.stringify(payload())
    const { inquiryId } = JSON.parse(raw)
    fault.drop = true
    try {
      await assert.rejects(sendHook(app, secrets, { raw }))
    } finally {
      delete fault.drop
    }
    // 응답은 없었지만 커밋은 됨
    const c = convOf(db, inquiryId)
    assert.ok(c)
    const before = fingerprint(db)
    const again = await sendHook(app, secrets, { raw })
    assert.equal(await again.text(), '{"result":"applied"}')
    assert.equal(again.headers.get("x-webhook-replay"), "1")
    assert.equal(fingerprint(db), before)
    assert.equal(messagesOf(db, c.id).length, 1)
  })

  it("T-114 R-105 웹훅 중복 — 같은 이벤트가 함께 둘 · 조금 뒤 다시 · 응답을 못 받은 뒤 다시 · 반영 중 실패 뒤 다시 → 문의 하나 · 손님 글 하나 · 이벤트마다 기록 하나 · 처음 응답 그대로", async () => {
    const p = payload()
    const raw = JSON.stringify(p)
    // 새 문의 이벤트가 함께 둘(E59) → 조금 뒤 다시(W01)
    const both = await Promise.all([
      hook(app, secrets, { raw }),
      hook(app, secrets, { raw }),
    ])
    const again = await hook(app, secrets, { raw })
    for (const r of [...both, again]) {
      assert.equal(r.status, 200)
      assert.equal(r.text, '{"result":"applied"}')
    }
    assert.deepEqual(
      [...both, again].map((r) => r.replay ?? "처음"),
      [...both.map((r) => r.replay ?? "처음"), "1"],
    )
    assert.equal(
      [...both, again].filter((r) => r.replay === "1").length,
      2,
      "처음 하나만 반영 · 나머지는 처음 응답 그대로",
    )
    // 상태 이벤트 — 커밋 뒤 응답이 끊김(E56) → 채널이 다시 보냄
    const v2 = JSON.stringify(
      payload({
        inquiryId: p.inquiryId,
        version: 2,
        status: "in_progress",
        body: undefined,
      }),
    )
    fault.drop = true
    try {
      await assert.rejects(sendHook(app, secrets, { raw: v2 }))
    } finally {
      delete fault.drop
    }
    const v2again = await hook(app, secrets, { raw: v2 })
    assert.equal(v2again.text, '{"result":"applied"}')
    assert.equal(v2again.replay, "1")
    // 반영 중 실패(E55) → 500 · 아무것도 남지 않음 → 다시 보내면 한 번 반영
    const v3 = JSON.stringify(
      payload({
        inquiryId: p.inquiryId,
        version: 3,
        status: "done",
        body: undefined,
      }),
    )
    const before = fingerprint(db)
    fault.mid = true
    try {
      const r = await hook(app, secrets, { raw: v3 })
      assert.equal(r.status, 500)
    } finally {
      delete fault.mid
    }
    assert.equal(fingerprint(db), before)
    const v3again = await hook(app, secrets, { raw: v3 })
    assert.equal(v3again.text, '{"result":"applied"}')
    assert.equal(v3again.replay, null)
    // 데이터 — 문의 하나 · 손님 글 하나 · 이벤트마다 기록 하나
    const convs = /** @type {any[]} */ (
      db
        .prepare(
          "SELECT id, status FROM conversation WHERE tenant_id = 'a' AND external_id = ?",
        )
        .all(p.inquiryId)
    )
    assert.equal(convs.length, 1)
    assert.equal(convs[0].status, "done")
    assert.deepEqual(messagesOf(db, convs[0].id), [
      { author: "customer", body: p.body },
    ])
    assert.deepEqual(
      hookRows(db, p.inquiryId).map((h) => [h.version, h.result]),
      [
        [1, "applied"],
        [2, "applied"],
        [3, "applied"],
      ],
    )
  })

  it("T-75 웹훅 이벤트 기록에 실패를 주입 → 기록 · 반영 전부 롤백(종류마다)", async () => {
    // 새 문의: 만들어짐 · 글 · 기록
    for (const type of /** @type {const} */ ([
      "conversation.created",
      "message.created",
      "webhook.logged",
    ])) {
      const p = payload()
      const before = fingerprint(db)
      setEventInsertFault(type)
      try {
        const r = await sendHook(app, secrets, { body: p })
        assert.equal(r.status, 500, type)
      } finally {
        setEventInsertFault(null)
      }
      assert.equal(fingerprint(db), before, type)
      assert.equal(hookRows(db, p.inquiryId).length, 0, type)
    }
    // 이미 있는 문의: 상태 · 충돌 · 풀림
    const p = payload()
    await sendHook(app, secrets, { body: p })
    /** @type {[import("../../src/server/events.js").EventType, ReturnType<typeof payload>][]} */
    const cases = [
      [
        "conversation.status",
        payload({
          inquiryId: p.inquiryId,
          version: 2,
          status: "in_progress",
          body: undefined,
        }),
      ],
      [
        "conversation.review",
        payload({
          inquiryId: p.inquiryId,
          version: 1,
          status: "done",
          body: undefined,
        }),
      ],
    ]
    for (const [type, body] of cases) {
      const before = fingerprint(db)
      setEventInsertFault(type)
      try {
        const r = await sendHook(app, secrets, { body })
        assert.equal(r.status, 500, type)
      } finally {
        setEventInsertFault(null)
      }
      assert.equal(fingerprint(db), before, type)
      assert.equal(
        count(db, `webhook_event WHERE event_id = '${body.eventId}'`),
        0,
        type,
      )
    }
    // 풀림의 review null 이벤트 실패 → 충돌이 그대로 남음
    await sendHook(app, secrets, {
      body: payload({
        inquiryId: p.inquiryId,
        version: 1,
        status: "done",
        body: undefined,
      }),
    })
    const c = convOf(db, p.inquiryId)
    assert.equal(
      count(
        db,
        `webhook_review WHERE conversation_id = '${c.id}' AND resolved_at IS NULL`,
      ),
      1,
    )
    const before = fingerprint(db)
    setEventInsertFault("conversation.review")
    try {
      const r = await sendHook(app, secrets, {
        body: payload({
          inquiryId: p.inquiryId,
          version: 2,
          status: "done",
          body: undefined,
        }),
      })
      assert.equal(r.status, 500)
    } finally {
      setEventInsertFault(null)
    }
    assert.equal(fingerprint(db), before)
  })
})
