// 교환 · 환불 처리 건과 입금 대조 API(REQ-28 · REQ-29 · api.md 「처리 건」 · 「입금 대조」 · 결정 D-050) — 앱을 이 프로세스에 띄워 실제 HTTP로
//   시드(고객사마다): 1번 교환 수거 요청 · 받을 금액 0 / 2번 반품 입금 기다림 3,000 — 같은 표기 · 같은 금액 입금 → 맞음
//   / 3번 교환 입금 기다림 5,000 — 같은 표기 4,000 입금 → 금액 다름 / 나머지 입금 셋은 주인 없음(다른 표기 · 기다림 전 입금)
//   시험은 자기가 고른 처리 건 · 자기가 만든 건만 센다(시험 위생 ⑨ · ⑩)
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { setEventInsertFault } from "../../src/server/events.js"
import { RETURN_LIMIT } from "../../src/server/returns.js"
import { conversationOf, count, startApp } from "../helpers/app.mjs"

/** @typedef {Awaited<ReturnType<typeof startApp>>} App */

const SUMMARY_KEYS = [
  "amountDue",
  "conversationId",
  "createdAt",
  "customer",
  "id",
  "kind",
  "no",
  "orderNo",
  "product",
  "reconResult",
  "stage",
  "updatedAt",
  "version",
]
const DETAIL_KEYS = [
  ...SUMMARY_KEYS,
  "channel",
  "deposit",
  "history",
  "next",
  "order",
  "pickup",
  "reason",
].sort()

/** 처리 건이 없는 고객사 a 주문(주문자 표기 김하늘 — 시드 입금 6,000은 기다림 전이라 짝이 아님) */
const FREE_ORDER_A = "OD-20261221-0417"

/** 시드 처리 건 ID(고객사 안 번호로) @param {App} app @param {"a" | "b"} t @param {number} no */
const caseId = (app, t, no) =>
  String(
    /** @type {{ id: string }} */ (
      app
        .db()
        .prepare("SELECT id FROM return_case WHERE tenant_id = ? AND no = ?")
        .get(t, no)
    ).id,
  )

/** 시드 입금 ID(표기 · 금액으로 — 시드에서 하나뿐인 짝) @param {App} app @param {"a" | "b"} t @param {string} label @param {number} amount */
function depositId(app, t, label, amount) {
  const rows = /** @type {{ id: string }[]} */ (
    app
      .db()
      .prepare(
        "SELECT id FROM deposit WHERE tenant_id = ? AND depositor_label = ? AND amount = ? ORDER BY deposited_at DESC",
      )
      .all(t, label, amount)
  )
  assert.ok(rows.length >= 1, `${t} ${label} ${amount}`)
  return String(rows[0].id)
}

/** @param {App} app @param {string} cookie @param {unknown} body */
const create = (app, cookie, body) =>
  app.post("/api/inbox/returns", body, { cookie })
/** @param {App} app @param {string} cookie @param {string} id @param {unknown} body */
const move = (app, cookie, id, body) =>
  app.post(`/api/inbox/returns/${id}/stage`, body, { cookie })
/** @param {App} app @param {string} cookie @param {string} id @param {unknown} body */
const link = (app, cookie, id, body) =>
  app.post(`/api/inbox/deposits/${id}/link`, body, { cookie })
/** @param {App} app @param {string} cookie @param {string} id */
const detail = async (app, cookie, id) =>
  (await app.get(`/api/inbox/returns/${id}`, { cookie })).json()

/** 그 처리 건을 차례로 옮김(앞 응답의 판으로) @param {App} app @param {string} cookie @param {string} id @param {string[]} stages */
async function walk(app, cookie, id, stages) {
  let version = (await detail(app, cookie, id)).version
  for (const stage of stages) {
    const r = await move(app, cookie, id, { stage, version })
    assert.equal(r.status, 200, `${stage}: ${r.status}`)
    const body = await r.json()
    assert.equal(body.case.stage, stage)
    assert.equal(body.case.version, version + 1)
    version = body.case.version
  }
  return version
}

/** 바뀌면 안 되는 것 — 처리 건 · 이력 · 입금 · 이벤트 수 @param {App} app */
const fingerprint = (app) =>
  JSON.stringify({
    cases: app
      .db()
      .prepare("SELECT id, stage, version FROM return_case ORDER BY id")
      .all(),
    deposits: app
      .db()
      .prepare("SELECT id, case_id, link FROM deposit ORDER BY id")
      .all(),
    history: count(app.db(), "return_stage"),
    events: count(app.db(), "event"),
  })

/** 그 대화의 이벤트(유형으로) @param {App} app @param {string} type @param {string | null} conversationId */
const eventsOf = (app, type, conversationId) =>
  /** @type {any[]} */ (
    app
      .db()
      .prepare(
        conversationId
          ? "SELECT data FROM event WHERE type = ? AND conversation_id = ? ORDER BY seq"
          : "SELECT data FROM event WHERE type = ? AND conversation_id IS NULL ORDER BY seq",
      )
      .all(...(conversationId ? [type, conversationId] : [type]))
  ).map((e) => JSON.parse(e.data))

/** @param {Response} r @param {number} status @param {string} error */
async function refused(r, status, error) {
  assert.equal(r.status, status, error)
  const body = await r.json()
  assert.equal(body.error, error)
  return body
}

describe("처리 건", () => {
  it("T-134 접수 → 단계 표의 길로 끝까지(받을 금액 0 — 검수 → 끝) · 응답 칸 · 이력 · 수거 상태 · 이벤트 return.updated", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const conv = String(conversationOf(app.db(), "a", "channel = 'web'").id)
    const r = await create(app, c, {
      conversationId: conv,
      kind: "exchange",
      orderNo: FREE_ORDER_A,
      reason: "  치수를 바꾸십니다.  ",
      amountDue: 0,
    })
    assert.equal(r.status, 201)
    const body = await r.json()
    assert.deepEqual(Object.keys(body), ["case"])
    assert.deepEqual(Object.keys(body.case).sort(), SUMMARY_KEYS)
    assert.equal(body.case.no, 4)
    assert.equal(body.case.stage, "received")
    assert.equal(body.case.version, 1)
    assert.equal(body.case.reconResult, null)
    assert.equal(body.case.conversationId, conv)
    const id = body.case.id
    const first = await detail(app, c, id)
    assert.deepEqual(Object.keys(first).sort(), DETAIL_KEYS)
    assert.equal(first.reason, "치수를 바꾸십니다.")
    assert.deepEqual(first.next, ["pickup_requested", "rejected"])
    assert.equal(first.pickup.status, "before")
    assert.equal(first.order.orderNo, FREE_ORDER_A)
    assert.ok(first.order.address.length > 0)
    await walk(app, c, id, ["pickup_requested"])
    assert.equal((await detail(app, c, id)).pickup.status, "waiting")
    await walk(app, c, id, ["picked_up", "inspecting"])
    const inspecting = await detail(app, c, id)
    assert.equal(inspecting.pickup.status, "done")
    // 받을 금액 0 — 입금 기다림 칸 없음
    assert.deepEqual(inspecting.next, ["done", "rejected"])
    const before = fingerprint(app)
    await refused(
      await move(app, c, id, { stage: "awaiting_deposit", version: 4 }),
      409,
      "stage_not_allowed",
    )
    assert.equal(fingerprint(app), before)
    await walk(app, c, id, ["done"])
    const done = await detail(app, c, id)
    assert.deepEqual(done.next, [])
    assert.deepEqual(
      done.history.map((/** @type {any} */ h) => [
        h.kind,
        h.stage,
        h.agentName,
      ]),
      ["received", "pickup_requested", "picked_up", "inspecting", "done"].map(
        (s) => ["stage", s, done.history[0].agentName],
      ),
    )
    assert.ok(done.history[0].agentName)
    const events = eventsOf(app, "return.updated", conv)
    assert.equal(events.length, 5)
    assert.deepEqual(events.at(-1), {
      conversationId: conv,
      case: pickSummary(done),
    })
    // 스냅샷 · 대화 상세의 returns[]에도
    const conversation = await (
      await app.get(`/api/inbox/conversations/${conv}`, { cookie: c })
    ).json()
    assert.deepEqual(conversation.returns, [pickSummary(done)])
  })

  it("T-134 받을 금액 > 0: 입금 기다림에 들어가면 같은 트랜잭션에 모의 입금 → 대조 맞음 → 끝 · 짝 고정(link auto) · 이력 「모의 은행」 줄", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const conv = String(conversationOf(app.db(), "a", "channel = 'email'").id)
    const body = await (
      await create(app, c, {
        conversationId: conv,
        kind: "return",
        orderNo: FREE_ORDER_A,
        reason: "반품 배송비를 내십니다.",
        amountDue: 7000,
      })
    ).json()
    const id = body.case.id
    await walk(app, c, id, ["pickup_requested", "picked_up", "inspecting"])
    const inspecting = await detail(app, c, id)
    assert.deepEqual(inspecting.next, ["awaiting_deposit", "rejected"])
    await refused(
      await move(app, c, id, { stage: "done", version: inspecting.version }),
      409,
      "stage_not_allowed",
    )
    const deposits = count(app.db(), "deposit")
    await walk(app, c, id, ["awaiting_deposit"])
    assert.equal(count(app.db(), "deposit"), deposits + 1)
    const waiting = await detail(app, c, id)
    assert.equal(waiting.reconResult, "matched")
    assert.equal(waiting.deposit.amount, 7000)
    assert.equal(waiting.deposit.depositorLabel, "김하늘")
    assert.equal(waiting.deposit.link, null)
    assert.deepEqual(waiting.next, ["done", "rejected"])
    const mockDeposit = eventsOf(app, "deposit.updated", null).at(-1)
    assert.equal(mockDeposit.deposit.id, waiting.deposit.id)
    assert.equal(mockDeposit.deposit.caseId, null)
    await walk(app, c, id, ["done"])
    const row = /** @type {any} */ (
      app
        .db()
        .prepare("SELECT case_id, link FROM deposit WHERE id = ?")
        .get(waiting.deposit.id)
    )
    assert.deepEqual({ ...row }, { case_id: id, link: "auto" })
    const done = await detail(app, c, id)
    assert.equal(done.reconResult, "matched")
    assert.equal(done.deposit.link, "auto")
    // 이력 끝 둘 — 모의 은행 잇기(상담원 없음 · 금액) 다음 끝 단계
    assert.deepEqual(
      done.history
        .slice(-2)
        .map((/** @type {any} */ h) => [
          h.kind,
          h.stage,
          h.agentName,
          h.depositAmount,
        ]),
      [
        ["link", "awaiting_deposit", null, 7000],
        ["stage", "done", done.history[0].agentName, null],
      ],
    )
  })

  it("T-134 표 밖 이동 · 같은 단계 · 뒤로 → 409 stage_not_allowed + 지금 단계 · 판 · 변경 0", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const id = caseId(app, "a", 1)
    const now = await detail(app, c, id)
    assert.equal(now.stage, "pickup_requested")
    const before = fingerprint(app)
    for (const stage of [
      "done",
      "pickup_requested",
      "received",
      "inspecting",
      "awaiting_deposit",
    ]) {
      const body = await refused(
        await move(app, c, id, { stage, version: now.version }),
        409,
        "stage_not_allowed",
      )
      assert.equal(body.stage, "pickup_requested", stage)
      assert.equal(body.version, now.version, stage)
    }
    assert.equal(fingerprint(app), before)
  })

  it("T-134 두 탭이 같은 판에서 바꾸면 뒤엣것 409 version_conflict + 새 단계 · 판(판을 표보다 먼저 봄)", async () => {
    const app = await startApp()
    const one = await app.login("agent-a")
    const two = await app.login("agent-a")
    const id = caseId(app, "a", 1)
    const seen = (await detail(app, two, id)).version
    const first = await move(app, one, id, {
      stage: "picked_up",
      version: seen,
    })
    assert.equal(first.status, 200)
    const before = fingerprint(app)
    // 뒤 탭은 옛 판 — 그 판에서는 되는 거절도 막힘
    for (const stage of ["rejected", "picked_up"]) {
      const body = await refused(
        await move(app, two, id, { stage, version: seen }),
        409,
        "version_conflict",
      )
      assert.equal(body.stage, "picked_up")
      assert.equal(body.version, seen + 1)
    }
    assert.equal(fingerprint(app), before)
  })

  it("T-134 입금 기다림 → 끝은 대조가 맞음 뒤만 — 금액 다름이면 409 deposit_required + 지금 단계 · 판", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const id = caseId(app, "a", 3)
    const now = await detail(app, c, id)
    assert.equal(now.stage, "awaiting_deposit")
    assert.equal(now.reconResult, "amount_mismatch")
    assert.deepEqual(now.next, ["rejected"])
    const before = fingerprint(app)
    const body = await refused(
      await move(app, c, id, { stage: "done", version: now.version }),
      409,
      "deposit_required",
    )
    assert.equal(body.stage, "awaiting_deposit")
    assert.equal(body.version, now.version)
    assert.equal(fingerprint(app), before)
  })

  it("T-134 같은 주문에 끝나지 않은 건 → 409 open_case_exists + caseId · no · 끝난 뒤에는 다시 접수 · 검사가 빠져도 DB 부분 색인이 막음", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const open = caseId(app, "a", 1)
    const conv = String(
      conversationOf(
        app.db(),
        "a",
        "channel = 'store' AND order_no = 'OD-20261220-0233'",
      ).id,
    )
    const input = {
      conversationId: conv,
      kind: "refund",
      orderNo: "OD-20261220-0233",
      reason: "환불을 원하십니다.",
      amountDue: 0,
    }
    const before = fingerprint(app)
    const body = await refused(
      await create(app, c, input),
      409,
      "open_case_exists",
    )
    assert.equal(body.caseId, open)
    assert.equal(body.no, 1)
    assert.equal(fingerprint(app), before)
    assert.throws(
      () =>
        app
          .db()
          .prepare(
            `INSERT INTO return_case (id, tenant_id, no, conversation_id, order_no, kind, stage, reason, amount_due, version, created_at, updated_at)
             VALUES ('r_dup', 'a', 99, ?, 'OD-20261220-0233', 'refund', 'received', 'x', 0, 1, 'x', 'x')`,
          )
          .run(conv),
      /UNIQUE/,
    )
    const v = (await detail(app, c, open)).version
    assert.equal(
      (await move(app, c, open, { stage: "rejected", version: v })).status,
      200,
    )
    const again = await create(app, c, input)
    assert.equal(again.status, 201)
    assert.equal((await again.json()).case.no, 4)
  })

  it("T-134 틀린 꼴 → 400 fields · 다른 고객사 대화 · 주문 · 처리 건 → 404 · 세션 없음 → 401 · 모두 변경 0", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const conv = String(conversationOf(app.db(), "a", "channel = 'web'").id)
    const otherConv = String(
      conversationOf(app.db(), "b", "channel = 'web'").id,
    )
    const good = {
      conversationId: conv,
      kind: "exchange",
      orderNo: FREE_ORDER_A,
      reason: "교환",
      amountDue: 0,
    }
    const before = fingerprint(app)
    /** @type {[Record<string, unknown>, string][]} */
    const bad = [
      [{ kind: "swap" }, "kind"],
      [{ orderNo: "OD 1" }, "orderNo"],
      [{ reason: "   " }, "reason"],
      [{ reason: "가".repeat(501) }, "reason"],
      [{ amountDue: -1 }, "amountDue"],
      [{ amountDue: 10_000_001 }, "amountDue"],
      [{ amountDue: 1.5 }, "amountDue"],
      [{ amountDue: "0" }, "amountDue"],
      [{ conversationId: "" }, "conversationId"],
    ]
    for (const [patch, field] of bad) {
      const body = await refused(
        await create(app, c, { ...good, ...patch }),
        400,
        "invalid",
      )
      assert.deepEqual(body.fields, [field], field)
    }
    // 경계 안 — 500자 · 10,000,000원은 됨(따로 확인 · 여기서는 꼴만)
    for (const patch of [
      { conversationId: otherConv },
      { orderNo: "OD-20990101-0000" },
      { conversationId: "c_none" },
    ])
      await refused(
        await create(app, c, { ...good, ...patch }),
        404,
        "not_found",
      )
    const otherCase = caseId(app, "b", 1)
    await refused(
      await app.get(`/api/inbox/returns/${otherCase}`, { cookie: c }),
      404,
      "not_found",
    )
    await refused(
      await move(app, c, otherCase, { stage: "picked_up", version: 2 }),
      404,
      "not_found",
    )
    await refused(
      await app.get("/api/inbox/returns?stage=bogus", { cookie: c }),
      400,
      "invalid",
    )
    for (const body of [
      {},
      { stage: "picked_up" },
      { stage: "picked_up", version: 0 },
      { stage: "x", version: 1 },
    ])
      await refused(
        await move(app, c, caseId(app, "a", 1), body),
        400,
        "invalid",
      )
    assert.equal((await create(app, "", good)).status, 401)
    assert.equal((await app.get("/api/inbox/returns")).status, 401)
    assert.equal(fingerprint(app), before)
    // 경계 값은 받음
    const edge = await create(app, c, {
      ...good,
      reason: "가".repeat(500),
      amountDue: 10_000_000,
    })
    assert.equal(edge.status, 201)
  })

  it("T-134 목록: 그 고객사 처리 건만 · 접수 최근 차례 · ?stage=로 거름 · 다른 고객사 건 없음", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const list = (
      await (await app.get("/api/inbox/returns", { cookie: c })).json()
    ).items
    assert.deepEqual(
      list.map((/** @type {any} */ x) => x.no),
      [1, 2, 3],
    )
    for (const x of list) assert.deepEqual(Object.keys(x).sort(), SUMMARY_KEYS)
    const mine = new Set([1, 2, 3].map((no) => caseId(app, "a", no)))
    for (const x of list) assert.ok(mine.has(x.id))
    const waiting = (
      await (
        await app.get("/api/inbox/returns?stage=awaiting_deposit", {
          cookie: c,
        })
      ).json()
    ).items
    assert.deepEqual(
      waiting.map((/** @type {any} */ x) => x.no),
      [2, 3],
    )
    assert.deepEqual(
      waiting.map((/** @type {any} */ x) => x.reconResult),
      ["matched", "amount_mismatch"],
    )
  })

  it("T-134 같은 고객사 트리거: 다른 고객사 대화 · 처리 건을 잇는 쓰기를 DB가 막음(서버 검사가 빠져도)", async () => {
    const app = await startApp()
    const otherConv = String(
      conversationOf(app.db(), "b", "channel = 'web'").id,
    )
    assert.throws(
      () =>
        app
          .db()
          .prepare(
            `INSERT INTO return_case (id, tenant_id, no, conversation_id, order_no, kind, stage, reason, amount_due, version, created_at, updated_at)
             VALUES ('r_x', 'a', 98, ?, ?, 'refund', 'received', 'x', 0, 1, 'x', 'x')`,
          )
          .run(otherConv, FREE_ORDER_A),
      /tenant/i,
    )
    const unowned = depositId(app, "a", "김하늘", 6000)
    assert.throws(
      () =>
        app
          .db()
          .prepare(
            "UPDATE deposit SET case_id = ?, link = 'manual' WHERE id = ?",
          )
          .run(caseId(app, "b", 3), unowned),
      /tenant/i,
    )
  })

  it("T-75 처리 건 이벤트 기록에 실패를 주입 → 처리 건 · 이력 · 입금 행도 남지 않음 · 롤백은 순번을 남기지 않음", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const conv = String(conversationOf(app.db(), "a", "channel = 'web'").id)
    const lastSeq = () =>
      Number(
        /** @type {any} */ (
          app
            .db()
            .prepare(
              "SELECT seq AS s FROM sqlite_sequence WHERE name = 'event'",
            )
            .get()
        )?.s ?? 0,
      )
    const mismatch = caseId(app, "a", 3)
    const cases = /** @type {const} */ ([
      [
        "return.updated",
        () =>
          create(app, c, {
            conversationId: conv,
            kind: "exchange",
            orderNo: FREE_ORDER_A,
            reason: "실패 주입",
            amountDue: 0,
          }),
      ],
      [
        "deposit.updated",
        () =>
          link(app, c, depositId(app, "a", "서예준", 4000), {
            caseId: mismatch,
          }),
      ],
    ])
    try {
      for (const [type, act] of cases) {
        const before = fingerprint(app)
        const seq = lastSeq()
        setEventInsertFault(type)
        const r = await act()
        assert.equal(r.status, 500, type)
        setEventInsertFault(null)
        assert.equal(fingerprint(app), before, type)
        assert.equal(lastSeq(), seq, `${type} — 롤백이 순번을 남김`)
      }
    } finally {
      setEventInsertFault(null)
    }
  })

  it("T-134 처리 건 쓰기 빈도 한도: 접수 · 단계 · 손 연결이 한 통 · 세션마다 1분 31번째 → 429 · 변경 0 · 다른 세션은 따로", async () => {
    const clock = Date.parse("2026-12-26T03:00:00.000Z")
    const app = await startApp({ now: () => clock })
    const c = await app.login("agent-a")
    const id = caseId(app, "a", 1)
    const conv = String(
      conversationOf(
        app.db(),
        "a",
        "channel = 'store' AND order_no = 'OD-20261220-0233'",
      ).id,
    )
    const dep = depositId(app, "a", "김하늘", 6000)
    const acts = [
      () =>
        create(app, c, {
          conversationId: conv,
          kind: "refund",
          orderNo: "OD-20261220-0233",
          reason: "한도",
          amountDue: 0,
        }),
      () => move(app, c, id, { stage: "done", version: 2 }),
      () => link(app, c, dep, { caseId: id }),
    ]
    for (let i = 0; i < RETURN_LIMIT; i++) {
      const r = await acts[i % 3]()
      assert.equal(r.status, 409, `${i}: ${r.status}`)
    }
    const before = fingerprint(app)
    for (const act of acts) {
      const r = await act()
      assert.equal(r.status, 429)
      assert.ok(Number(r.headers.get("retry-after")) > 0)
    }
    assert.equal(fingerprint(app), before)
    const other = await app.login("agent-a")
    assert.equal(
      (await move(app, other, id, { stage: "done", version: 2 })).status,
      409,
    )
  })
})

describe("입금 대조", () => {
  it("T-135 시드 대조: 맞음 · 금액 다름 · 주인 없는 입금 — 요약(건수 · 금액) · 한 줄은 입금 하나와 짝 하나 · 다른 고객사 입금 없음", async () => {
    const app = await startApp()
    for (const [account, t, matched, mismatch] of /** @type {const} */ ([
      ["agent-a", "a", "정민서", "서예준"],
      ["agent-b", "b", "탁서윤", "홍지안"],
    ])) {
      const c = await app.login(account)
      const table = await (
        await app.get("/api/inbox/deposits", { cookie: c })
      ).json()
      assert.deepEqual(Object.keys(table).sort(), ["rows", "summary"])
      assert.deepEqual(table.summary, {
        matched: { count: 1, amount: 3000 },
        amount_mismatch: { count: 1, amount: 4000 },
        missing: { count: 0, amount: 0 },
        unowned: { count: 3, amount: 12000 },
      })
      assert.equal(table.rows.length, 5)
      const mine = new Set(
        /** @type {{ id: string }[]} */ (
          app.db().prepare("SELECT id FROM deposit WHERE tenant_id = ?").all(t)
        ).map((d) => d.id),
      )
      for (const row of table.rows) {
        assert.deepEqual(Object.keys(row).sort(), ["case", "deposit", "result"])
        assert.ok(mine.has(row.deposit.id))
      }
      const byResult = (/** @type {string} */ r) =>
        table.rows.filter((/** @type {any} */ x) => x.result === r)
      assert.equal(byResult("matched")[0].deposit.depositorLabel, matched)
      assert.equal(byResult("matched")[0].case.no, 2)
      assert.equal(
        byResult("amount_mismatch")[0].deposit.depositorLabel,
        mismatch,
      )
      assert.equal(byResult("amount_mismatch")[0].case.no, 3)
      for (const x of byResult("unowned")) assert.equal(x.case, null)
      // 같은 표기 · 같은 금액이라도 기다림 전 입금은 짝이 아님(주인 없음)
      assert.ok(
        byResult("unowned").some(
          (/** @type {any} */ x) => x.deposit.depositorLabel === matched,
        ),
      )
    }
  })

  it("T-135 입금 없음: 짝이 없고 기다림 7일이 지나면 · 7일 안은 결과 없음 — 입금 칸 없는 줄", async () => {
    let clock = Date.now()
    const app = await startApp({ now: () => clock })
    let c = await app.login("agent-a")
    const id = caseId(app, "a", 3)
    // 3번의 금액 다름 짝을 지움 — 짝 없는 입금 기다림(시험이 만든 상태)
    app
      .db()
      .prepare("DELETE FROM deposit WHERE id = ?")
      .run(depositId(app, "a", "서예준", 4000))
    assert.equal((await detail(app, c, id)).reconResult, null)
    clock += 8 * 24 * 60 * 60_000
    // 세션도 시각을 따라 끝남 — 새로 로그인
    c = await app.login("agent-a")
    const late = await detail(app, c, id)
    assert.equal(late.reconResult, "missing")
    assert.equal(late.deposit, null)
    const table = await (
      await app.get("/api/inbox/deposits", { cookie: c })
    ).json()
    const missing = table.rows.filter(
      (/** @type {any} */ x) => x.result === "missing",
    )
    assert.equal(missing.length, 1)
    assert.equal(missing[0].deposit, null)
    assert.equal(missing[0].case.id, id)
    assert.deepEqual(table.summary.missing, { count: 1, amount: 5000 })
    // 2번은 짝 입금이 기간 안이라 그대로 맞음
    assert.equal(
      (await detail(app, c, caseId(app, "a", 2))).reconResult,
      "matched",
    )
  })

  it("T-135 손으로 잇기: 금액 다름 짝을 이음 → 맞음 · 「손으로 이음」 · 이력 · 이벤트 둘 · 끝으로 옮김(자동 잇기 줄 없음)", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const id = caseId(app, "a", 3)
    const dep = depositId(app, "a", "서예준", 4000)
    const r = await link(app, c, dep, { caseId: id })
    assert.equal(r.status, 200)
    const body = await r.json()
    assert.deepEqual(Object.keys(body).sort(), ["case", "deposit"])
    assert.equal(body.deposit.id, dep)
    assert.equal(body.deposit.link, "manual")
    assert.equal(body.deposit.caseId, id)
    assert.equal(body.case.reconResult, "matched")
    const now = await detail(app, c, id)
    assert.equal(now.deposit.link, "manual")
    assert.deepEqual(now.next, ["done", "rejected"])
    const last = now.history.at(-1)
    assert.equal(last.kind, "link")
    assert.equal(last.depositAmount, 4000)
    assert.ok(last.agentName)
    assert.equal(
      eventsOf(app, "deposit.updated", null).at(-1).deposit.link,
      "manual",
    )
    assert.equal(
      eventsOf(app, "return.updated", now.conversationId).at(-1).case
        .reconResult,
      "matched",
    )
    await walk(app, c, id, ["done"])
    const done = await detail(app, c, id)
    assert.equal(
      done.history.filter((/** @type {any} */ h) => h.kind === "link").length,
      1,
    )
    assert.equal(done.deposit.link, "manual")
    const table = await (
      await app.get("/api/inbox/deposits", { cookie: c })
    ).json()
    assert.equal(table.summary.amount_mismatch.count, 0)
    assert.equal(table.summary.matched.count, 2)
  })

  it("T-135 이미 이어진 입금 · 건 → 409 already_linked · 입금 기다림이 아닌 건 → 409 stage_not_allowed · 다른 고객사 → 404 · 틀린 꼴 400 · 검사가 빠져도 DB가 막음", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const mismatch = caseId(app, "a", 3)
    const dep = depositId(app, "a", "서예준", 4000)
    assert.equal((await link(app, c, dep, { caseId: mismatch })).status, 200)
    const unowned = depositId(app, "a", "김하늘", 6000)
    const before = fingerprint(app)
    await refused(
      await link(app, c, unowned, { caseId: mismatch }),
      409,
      "already_linked",
    )
    await refused(
      await link(app, c, dep, { caseId: caseId(app, "a", 2) }),
      409,
      "already_linked",
    )
    await refused(
      await link(app, c, unowned, { caseId: caseId(app, "a", 1) }),
      409,
      "stage_not_allowed",
    )
    await refused(
      await link(app, c, unowned, { caseId: caseId(app, "b", 3) }),
      404,
      "not_found",
    )
    await refused(
      await link(app, c, depositId(app, "b", "문가온", 6000), {
        caseId: caseId(app, "a", 2),
      }),
      404,
      "not_found",
    )
    for (const body of [{}, { caseId: "" }, { caseId: 3 }]) {
      await refused(await link(app, c, unowned, body), 400, "invalid")
    }
    assert.equal(fingerprint(app), before)
    // 처리 건 하나에 입금 하나(부분 색인) · 잇기 칸은 둘 다 있거나 둘 다 없음(CHECK)
    assert.throws(
      () =>
        app
          .db()
          .prepare(
            "UPDATE deposit SET case_id = ?, link = 'manual' WHERE id = ?",
          )
          .run(mismatch, unowned),
      /UNIQUE/,
    )
    assert.throws(
      () =>
        app
          .db()
          .prepare("UPDATE deposit SET link = 'manual' WHERE id = ?")
          .run(unowned),
      /CHECK/,
    )
  })
})

/** 상세에서 요약 칸만 @param {any} d */
function pickSummary(d) {
  return Object.fromEntries(SUMMARY_KEYS.map((k) => [k, d[k]]))
}
