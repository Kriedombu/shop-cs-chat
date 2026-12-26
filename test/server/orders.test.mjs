// 주문 정보 패널 API(REQ-26 · api.md 「주문 정보」 · 결정 D-048) — 앱을 이 프로세스에 띄워 실제 HTTP로
//   시험은 자기가 고른 대화 · 자기가 보낸 웹훅 문의만 센다(시험 위생 ⑨ · ⑩)
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { agentSnapshot } from "../../src/server/inbox.js"
import { buildEvent } from "../../src/server/mock-channel.js"
import seedData from "../../src/server/seed-data.json" with { type: "json" }
import { conversationOf, count, startApp } from "../helpers/app.mjs"
import { payload, randomSecrets, sendHook } from "../helpers/hook.mjs"
import { openSse } from "../helpers/sse.mjs"
import { until } from "../helpers/until.mjs"

/** @typedef {Awaited<ReturnType<typeof startApp>>} App */

const ORDER_KEYS = [
  "amount",
  "items",
  "orderNo",
  "orderedAt",
  "paymentStatus",
  "shippingStatus",
]

/** 시드 주문의 응답 꼴(api.md — 주문자 표기는 싣지 않음) @param {"a" | "b"} t @param {string} no */
function seededOrder(t, no) {
  const o = seedData.orders[t].find((x) => x.no === no)
  assert.ok(o, `시드 주문 ${t} ${no}`)
  return {
    orderNo: o.no,
    items: o.items,
    amount: o.amount,
    paymentStatus: o.payment,
    shippingStatus: o.shipping,
    orderedAt: o.at,
  }
}

/** 한 고객사에만 있는 번호 @param {"a" | "b"} t */
function onlyIn(t) {
  const other = new Set(seedData.orders[t === "a" ? "b" : "a"].map((o) => o.no))
  const o = seedData.orders[t].find((x) => !other.has(x.no))
  assert.ok(o)
  return o.no
}

/** 이 시험이 고른 대화(늘 같은 줄 — 시험 위생 ⑩) @param {App} app @param {"a" | "b"} t @param {string} where */
const pick = (app, t, where) => String(conversationOf(app.db(), t, where).id)

/** @param {App} app @param {string} cookie @param {string} id @param {unknown} body */
const link = (app, cookie, id, body) =>
  app.post(`/api/inbox/conversations/${id}/order`, body, { cookie })

/** 대화의 order_no @param {App} app @param {string} id */
const orderNoOf = (app, id) =>
  /** @type {{ order_no: string | null }} */ (
    app.db().prepare("SELECT order_no FROM conversation WHERE id = ?").get(id)
  ).order_no

/** 그 대화의 conversation.order 이벤트 @param {App} app @param {string} id */
const orderEvents = (app, id) =>
  /** @type {any[]} */ (
    app
      .db()
      .prepare(
        "SELECT data FROM event WHERE type = 'conversation.order' AND conversation_id = ? ORDER BY seq",
      )
      .all(id)
  ).map((e) => JSON.parse(e.data))

/** 바뀌면 안 되는 것 — 대화 주문 칸 · 이벤트 수 @param {App} app */
const fingerprint = (app) =>
  JSON.stringify({
    links: app
      .db()
      .prepare("SELECT id, order_no FROM conversation ORDER BY id")
      .all(),
    events: count(app.db(), "event"),
  })

describe("주문 정보", () => {
  it("T-130 상세 · 스냅샷: 연결된 주문의 화면 칸만(주문자 표기 · 내부 값 없음) · 배송 정보 없음은 null · 연결 없으면 null", async () => {
    const app = await startApp()
    const c = await app.login("agent-b")
    const store = seedData.conversations.b.filter((x) => x.orderNo)
    assert.ok(store.length >= 2)
    for (const seeded of store) {
      const id = pick(
        app,
        "b",
        `channel = 'store' AND customer_label = '${seeded.customer}'`,
      )
      const detail = await (
        await app.get(`/api/inbox/conversations/${id}`, { cookie: c })
      ).json()
      assert.deepEqual(Object.keys(detail.order).sort(), ORDER_KEYS)
      assert.deepEqual(
        detail.order,
        seededOrder("b", /** @type {string} */ (seeded.orderNo)),
      )
      for (const i of detail.order.items)
        assert.deepEqual(Object.keys(i).sort(), ["name", "qty"])
    }
    // 배송 정보 없음 · 큰 금액이 시드에 있음(상태 표 「성공 + 경고」 · 공통 디자인 규칙 6)
    const all = store.map((x) => seededOrder("b", String(x.orderNo)))
    assert.ok(all.some((o) => o.shippingStatus === null))
    assert.ok(all.some((o) => o.amount === 9_999_999))
    const raw = JSON.stringify(
      await (
        await app.get(
          `/api/inbox/conversations/${pick(app, "b", "order_no IS NOT NULL")}`,
          { cookie: c },
        )
      ).json(),
    )
    assert.doesNotMatch(raw, /customer_?label|cost|fee|memo|tenant/i)
    // 연결 없음 → null
    const web = pick(app, "b", "channel = 'web'")
    const none = await (
      await app.get(`/api/inbox/conversations/${web}`, { cookie: c })
    ).json()
    assert.equal(none.order, null)
    // 스냅샷 대화도 같은 칸 · 목록 요약에는 없음
    const snap = agentSnapshot(app.db(), "b")
    for (const s of snap) {
      const no = orderNoOf(app, s.id)
      assert.deepEqual(s.order, no ? seededOrder("b", no) : null)
    }
    const list = await (
      await app.get("/api/inbox/conversations", { cookie: c })
    ).json()
    for (const i of list.items) assert.equal("order" in i, false)
  })

  it("T-130 다른 고객사 주문 번호 · 없는 번호 → 404 찾을 수 없음 · 변경 0 · 이벤트 0", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const id = pick(app, "a", "channel = 'web' AND order_no IS NULL")
    const before = fingerprint(app)
    for (const orderNo of [onlyIn("b"), "OD-20990101-0000"]) {
      const r = await link(app, c, id, { orderNo })
      assert.equal(r.status, 404, orderNo)
      assert.equal((await r.json()).error, "not_found")
    }
    assert.equal(fingerprint(app), before)
  })

  it("T-131 웹 채팅 · 이메일은 상담원이 번호로 연결 · 같은 번호는 변경 0 · 다른 번호로 다시 이음 · 이벤트는 바뀔 때만", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    for (const channel of ["web", "email"]) {
      const id = pick(app, "a", `channel = '${channel}' AND order_no IS NULL`)
      const first = seedData.orders.a[0].no
      const r = await link(app, c, id, { orderNo: first })
      assert.equal(r.status, 200)
      const body = await r.json()
      assert.deepEqual(Object.keys(body).sort(), ["changed", "order"])
      assert.equal(body.changed, true)
      assert.deepEqual(body.order, seededOrder("a", first))
      assert.equal(orderNoOf(app, id), first)
      assert.deepEqual(orderEvents(app, id), [
        { conversationId: id, order: body.order },
      ])
      const detail = await (
        await app.get(`/api/inbox/conversations/${id}`, { cookie: c })
      ).json()
      assert.deepEqual(detail.order, body.order)
      // 같은 번호 — 변경 0 · 이벤트 0
      const before = fingerprint(app)
      const same = await link(app, c, id, { orderNo: first })
      assert.equal(same.status, 200)
      assert.deepEqual(await same.json(), { changed: false, order: body.order })
      assert.equal(fingerprint(app), before)
      // 다른 번호 — 다시 이음
      const second = seedData.orders.a[1].no
      const again = await (await link(app, c, id, { orderNo: second })).json()
      assert.equal(again.changed, true)
      assert.equal(orderNoOf(app, id), second)
      assert.equal(orderEvents(app, id).length, 2)
    }
  })

  it("T-131 스토어 대화 → 409 store_order · 틀린 꼴 → 400 · 세션 없음 → 401 · 다른 고객사 대화 → 404 · 모두 변경 0", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const store = pick(app, "a", "channel = 'store'")
    const web = pick(app, "a", "channel = 'web'")
    const other = pick(app, "b", "channel = 'web'")
    const no = seedData.orders.a[0].no
    const before = fingerprint(app)
    const s = await link(app, c, store, { orderNo: no })
    assert.equal(s.status, 409)
    assert.equal((await s.json()).error, "store_order")
    /** @type {unknown[]} */
    const bad = [
      {},
      { orderNo: "" },
      { orderNo: "OD 2026" },
      { orderNo: "가".repeat(3) },
      { orderNo: "A".repeat(33) },
      { orderNo: 7 },
      { orderNo: no, extra: 1 },
    ]
    for (const body of bad) {
      const r = await link(app, c, web, body)
      assert.equal(r.status, 400, JSON.stringify(body))
    }
    assert.equal((await link(app, "", web, { orderNo: no })).status, 401)
    assert.equal((await link(app, c, other, { orderNo: no })).status, 404)
    assert.equal(fingerprint(app), before)
  })

  it("T-131 다른 탭에 실시간: 같은 고객사 상담원 스트림 둘에 conversation.order · 다른 고객사 · 방문자 스트림에 0", async () => {
    const app = await startApp()
    const ca = await app.login("agent-a")
    const ca2 = await app.login("agent-a")
    const cb = await app.login("agent-b")
    const open = await app.post(`/api/w/${seedData.widgets.a}/conversations`, {
      body: "주문 연결 시험 방문자",
      clientId: crypto.randomUUID(),
    })
    assert.equal(open.status, 201)
    const { token, conversationId } = await open.json()
    const id = String(conversationId)
    const tabs = [
      await openSse(`${app.base}/api/inbox/stream`, { cookie: ca2 }),
      await openSse(`${app.base}/api/inbox/stream`, { cookie: cb }),
      await openSse(`${app.base}/api/w/stream`, {
        authorization: `Bearer ${token}`,
      }),
    ]
    await until(() => tabs.every((s) => s.events.length), {
      what: "스냅샷 셋",
    })
    const [a2, b, visitor] = tabs
    const snapConv = /** @type {any} */ (a2.events[0]).data.conversations.find(
      (/** @type {any} */ x) => x.id === id,
    )
    assert.equal(snapConv.order, null)
    const no = seedData.orders.a[2].no
    assert.equal((await link(app, ca, id, { orderNo: no })).status, 200)
    await until(() => a2.events.some((e) => e.type === "conversation.order"), {
      what: "다른 탭의 conversation.order",
    })
    const ev = /** @type {any} */ (
      a2.events.find((e) => e.type === "conversation.order")
    )
    assert.deepEqual(ev.data, {
      conversationId: id,
      order: seededOrder("a", no),
    })
    // 표지: B · 방문자 스트림에 그 뒤 이벤트가 닿은 것을 본 뒤 주문 이벤트가 없음을 셈(고정 시간 기다림 없이)
    const idb = pick(app, "b", "channel = 'store'")
    assert.equal(
      (
        await app.post(
          `/api/inbox/conversations/${idb}/status`,
          { status: "done" },
          { cookie: cb },
        )
      ).status,
      200,
    )
    const reply = await app.post(
      `/api/inbox/conversations/${id}/messages`,
      { body: "주문을 확인했습니다.", clientId: crypto.randomUUID() },
      { cookie: ca },
    )
    assert.equal(reply.status, 201)
    await until(
      () =>
        b.events.some((e) => e.type === "conversation.status") &&
        visitor.events.some((e) => e.type === "message.created"),
      { what: "표지 이벤트 둘" },
    )
    for (const s of [b, visitor])
      assert.equal(
        s.events.some((e) => e.type === "conversation.order"),
        false,
      )
    assert.equal(
      JSON.stringify(visitor.events).includes(no),
      false,
      "방문자 쪽에 주문 번호가 새지 않음",
    )
    for (const s of tabs) s.close()
  })
})

describe("웹훅 · 모의 발신기의 저절로 연결", () => {
  it("T-131 새 스토어 문의: 내 고객사 번호면 연결 · conversation.created에 order · 없는 · 다른 고객사 번호면 연결 없이 들어옴", async () => {
    const secrets = randomSecrets()
    const app = await startApp({ webhook: { secrets } })
    /** @param {"a" | "b"} tenant @param {string} orderNo */
    const send = async (tenant, orderNo) => {
      const p = payload({ orderNo })
      const r = await sendHook(app, secrets, { tenant, body: p })
      assert.equal(r.status, 200)
      const row = /** @type {{ id: string, order_no: string | null }} */ (
        app
          .db()
          .prepare(
            "SELECT id, order_no FROM conversation WHERE tenant_id = ? AND external_id = ?",
          )
          .get(tenant, p.inquiryId)
      )
      const created = /** @type {any} */ (
        app
          .db()
          .prepare(
            "SELECT data FROM event WHERE type = 'conversation.created' AND conversation_id = ?",
          )
          .get(row.id)
      )
      return { row, created: JSON.parse(created.data) }
    }
    const mine = onlyIn("a")
    const known = await send("a", mine)
    assert.equal(known.row.order_no, mine)
    assert.deepEqual(known.created.order, seededOrder("a", mine))
    for (const no of [onlyIn("b"), "OD-20990101-0000"]) {
      const miss = await send("a", no)
      assert.equal(miss.row.order_no, null)
      assert.equal(miss.created.order, null)
    }
    // 두 고객사 모두에 있는 번호는 받은 고객사의 주문(다른 자료)
    const shared = seedData.mockChannel.store[0].orderNo
    assert.ok(shared)
    const inB = await send("b", shared)
    assert.deepEqual(inB.created.order, seededOrder("b", shared))
    assert.notDeepEqual(seededOrder("a", shared), seededOrder("b", shared))
    // 이메일 웹훅에는 orderNo 칸이 없음 — 400 · 변경 0(B8부터)
    const before = fingerprint(app)
    const email = await sendHook(app, secrets, {
      channel: "email",
      body: payload({ orderNo: mine }),
    })
    assert.equal(email.status, 400)
    assert.equal(fingerprint(app), before)
  })

  it("T-131 모의 발신기: 스토어 새 문의 글은 주문 번호를 실음(넷 중 셋은 두 고객사 모두에 있음 · 하나는 어느 쪽에도 없음) · 이메일 글 · 뒤 이벤트에는 없음", () => {
    const at = new Date().toISOString()
    const nos = seedData.mockChannel.store.map((text) => {
      const e = buildEvent("new", null, { text, at })
      return JSON.parse(e.raw).orderNo
    })
    const has = (/** @type {"a" | "b"} */ t, /** @type {string} */ no) =>
      seedData.orders[t].some((o) => o.no === no)
    assert.equal(nos.filter((no) => has("a", no) && has("b", no)).length, 3)
    assert.equal(nos.filter((no) => !has("a", no) && !has("b", no)).length, 1)
    for (const text of seedData.mockChannel.email)
      assert.equal(
        "orderNo" in JSON.parse(buildEvent("new", null, { text, at }).raw),
        false,
      )
    const row = {
      tenant_id: "a",
      channel: /** @type {const} */ ("store"),
      inquiry_id: "q_test",
      customer: "시험 손님",
      subject: "시험",
      version: 1,
      status: /** @type {const} */ ("waiting"),
      last_event_id: "e_test",
      last_body: "{}",
      updated_at: at,
    }
    const later = buildEvent("advance", row, {
      text: seedData.mockChannel.store[0],
      at,
    })
    assert.equal("orderNo" in JSON.parse(later.raw), false)
  })
})

describe("DB가 다른 고객사 주문을 막음", () => {
  it("T-130 서버 검사가 빠져도 대화에 다른 고객사 주문 번호를 쓰면 외래 키가 거절(위반 주입) · 같은 고객사 번호는 됨", async () => {
    const app = await startApp()
    const id = pick(app, "a", "channel = 'web'")
    const put = app
      .db()
      .prepare("UPDATE conversation SET order_no = ? WHERE id = ?")
    assert.throws(() => put.run(onlyIn("b"), id), /FOREIGN KEY/)
    assert.throws(() => put.run("OD-20990101-0000", id), /FOREIGN KEY/)
    assert.equal(orderNoOf(app, id), null)
    put.run(onlyIn("a"), id)
    assert.equal(orderNoOf(app, id), onlyIn("a"))
  })
})
