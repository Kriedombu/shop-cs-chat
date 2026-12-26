// 처리 건 단계 표 · 입금 대조 · 모의 수거의 순수 함수(data-model.md 「교환 · 환불 · 수거」 · 「입금 대조」 · 결정 D-050 R3 · R4 · R9)
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  moveCheck,
  nextStages,
  pickupOf,
  RECON_DAYS,
  reconcile,
  STAGES,
} from "../../src/server/returns.js"

const DAY = 24 * 60 * 60_000
const T0 = Date.parse("2026-12-20T00:00:00.000Z")
/** @param {number} ms */
const iso = (ms) => new Date(ms).toISOString()

/** @param {string} id @param {Partial<import("../../src/server/returns.js").ReconCase>} [o] @returns {import("../../src/server/returns.js").ReconCase} */
const kase = (id, o = {}) => ({
  id,
  stage: "awaiting_deposit",
  amountDue: 3000,
  waitingAt: iso(T0),
  label: "가",
  ...o,
})
/** @param {string} id @param {Partial<import("../../src/server/returns.js").ReconDeposit>} [o] @returns {import("../../src/server/returns.js").ReconDeposit} */
const dep = (id, o = {}) => ({
  id,
  amount: 3000,
  depositorLabel: "가",
  depositedAt: iso(T0 + 60_000),
  caseId: null,
  ...o,
})

describe("단계 표(R3)", () => {
  it("T-134 「됨」 칸만 됨 · 같은 단계 · 뒤로 · 끝난 단계에서는 모두 막힘", () => {
    /** @type {Record<string, string[]>} */
    const allowed = {
      received: ["pickup_requested", "rejected"],
      pickup_requested: ["picked_up", "rejected"],
      picked_up: ["inspecting"],
      inspecting: ["awaiting_deposit", "done", "rejected"],
      awaiting_deposit: ["done", "rejected"],
      done: [],
      rejected: [],
    }
    for (const from of STAGES)
      for (const to of STAGES) {
        const want = allowed[from].includes(to)
        // 받을 금액 · 대조에 기대는 칸은 그 조건을 맞춘 채로 표만 본다
        const amount = from === "inspecting" && to === "done" ? 0 : 1000
        const got = moveCheck(from, to, amount, true)
        assert.equal(got === "ok", want, `${from} → ${to}`)
        if (!want) assert.equal(got, "stage_not_allowed", `${from} → ${to}`)
      }
  })

  it("T-134 받을 금액에 따라 검수 다음이 갈림 · 입금 기다림 → 끝은 대조 맞음 뒤만", () => {
    assert.equal(
      moveCheck("inspecting", "awaiting_deposit", 0, false),
      "stage_not_allowed",
    )
    assert.equal(moveCheck("inspecting", "done", 1, false), "stage_not_allowed")
    assert.equal(moveCheck("inspecting", "done", 0, false), "ok")
    assert.equal(
      moveCheck("awaiting_deposit", "done", 1, false),
      "deposit_required",
    )
    assert.equal(moveCheck("awaiting_deposit", "done", 1, true), "ok")
    assert.equal(moveCheck("awaiting_deposit", "rejected", 1, false), "ok")
    assert.deepEqual(nextStages("inspecting", 0, false), ["done", "rejected"])
    assert.deepEqual(nextStages("inspecting", 5, false), [
      "awaiting_deposit",
      "rejected",
    ])
    assert.deepEqual(nextStages("awaiting_deposit", 5, false), ["rejected"])
    assert.deepEqual(nextStages("awaiting_deposit", 5, true), [
      "done",
      "rejected",
    ])
  })
})

describe("입금 대조(R4)", () => {
  it("T-135 같은 표기 · 같은 금액 · 기간 안 → 맞음 · 금액만 다르면 금액 다름 · 기간 밖 · 다른 표기는 짝이 아님(주인 없음)", () => {
    const r = reconcile(
      [kase("c1"), kase("c2", { label: "나", amountDue: 5000 })],
      [
        dep("d1"),
        dep("d2", { depositorLabel: "나", amount: 4000 }),
        dep("before", { depositedAt: iso(T0 - 60_000) }),
        dep("after", { depositedAt: iso(T0 + RECON_DAYS * DAY + 1) }),
        dep("other", { depositorLabel: "다" }),
      ],
      T0 + DAY,
    )
    assert.deepEqual(r.cases.get("c1"), { result: "matched", depositId: "d1" })
    assert.deepEqual(r.cases.get("c2"), {
      result: "amount_mismatch",
      depositId: "d2",
    })
    for (const id of ["before", "after", "other"])
      assert.deepEqual(
        r.deposits.get(id),
        { result: "unowned", caseId: null },
        id,
      )
    // 기간 경계는 들어감
    const edge = reconcile(
      [kase("c")],
      [dep("d", { depositedAt: iso(T0 + RECON_DAYS * DAY) })],
      T0,
    )
    assert.equal(edge.cases.get("c")?.result, "matched")
  })

  it("T-135 같은 금액 짝이 먼저(앞서 들어온 다른 금액보다) · 한 입금은 한 건에만 · 들어간 차례로 고름", () => {
    const r = reconcile(
      [kase("late", { waitingAt: iso(T0 + 1000) }), kase("early")],
      [
        dep("other", { amount: 9000, depositedAt: iso(T0 + 2000) }),
        dep("same", { depositedAt: iso(T0 + 5000) }),
      ],
      T0 + DAY,
    )
    // 먼저 들어간 early가 같은 금액 입금을 가짐 → late는 남은 다른 금액 입금과 금액 다름
    assert.deepEqual(r.cases.get("early"), {
      result: "matched",
      depositId: "same",
    })
    assert.deepEqual(r.cases.get("late"), {
      result: "amount_mismatch",
      depositId: "other",
    })
    assert.equal(r.deposits.get("same")?.caseId, "early")
  })

  it("T-135 이어진 입금(손 연결 · 끝낼 때 고정)은 금액과 상관없이 맞음 · 다른 건의 짝이 되지 않음", () => {
    const r = reconcile(
      [kase("linked"), kase("free")],
      [
        dep("d", { amount: 100, caseId: "linked" }),
        dep("d2", { amount: 3000 }),
      ],
      T0 + DAY,
    )
    assert.deepEqual(r.cases.get("linked"), {
      result: "matched",
      depositId: "d",
    })
    assert.deepEqual(r.cases.get("free"), {
      result: "matched",
      depositId: "d2",
    })
  })

  it("T-135 짝이 없으면 7일이 지나야 입금 없음 · 그 전은 결과 없음 · 입금 기다림이 아니거나 받을 금액 0이면 대조 안 함", () => {
    const cases = [
      kase("wait"),
      kase("zero", { amountDue: 0 }),
      kase("inspect", { stage: "inspecting", waitingAt: null }),
    ]
    const soon = reconcile(cases, [], T0 + RECON_DAYS * DAY)
    assert.equal(soon.cases.has("wait"), false)
    const late = reconcile(cases, [], T0 + RECON_DAYS * DAY + 1)
    assert.deepEqual(late.cases.get("wait"), {
      result: "missing",
      depositId: null,
    })
    assert.equal(late.cases.has("zero"), false)
    assert.equal(late.cases.has("inspect"), false)
  })
})

describe("모의 수거(R9)", () => {
  it("T-134 단계에서 계산 — 접수 전 · 수거 요청 기다림 · 그 뒤 완료 · 거절이면 거절 때 단계로", () => {
    const h = (/** @type {string[]} */ s) =>
      s.map((stage) => ({ kind: "stage", stage }))
    assert.equal(pickupOf("received", []), "before")
    assert.equal(pickupOf("pickup_requested", []), "waiting")
    for (const s of /** @type {const} */ ([
      "picked_up",
      "inspecting",
      "awaiting_deposit",
      "done",
    ]))
      assert.equal(pickupOf(s, []), "done", s)
    assert.equal(pickupOf("rejected", h(["received", "rejected"])), "before")
    assert.equal(
      pickupOf("rejected", h(["received", "pickup_requested", "rejected"])),
      "waiting",
    )
    assert.equal(
      pickupOf(
        "rejected",
        h([
          "received",
          "pickup_requested",
          "picked_up",
          "inspecting",
          "rejected",
        ]),
      ),
      "done",
    )
  })
})
