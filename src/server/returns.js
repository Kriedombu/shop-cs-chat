// 교환 · 환불 · 수거 처리 건과 입금 대조(docs/spec/api.md 「처리 건」 · 「입금 대조」 · REQ-28 · REQ-29 · 결정 D-050)
//   단계는 단계 표의 「됨」만(R3) · 두 탭이 같은 판에서 바꾸면 뒤엣것 409(T-134) · 입금 기다림 → 끝은 대조 「맞음」 뒤만
//   대조는 읽을 때 계산(reconcile — 순수 함수 · R4) · 저장은 손 연결과 끝낼 때의 짝 고정(link auto)만
//   입금 기다림에 들어가면 같은 트랜잭션에 모의 은행 입금(R5) · 쓰기는 모두 이벤트와 한 트랜잭션(REQ-14)
//   데이터 접근 함수는 고객사 인자 대신 세션을 받는다(inbox.js와 같은 꼴 — T-14)
import { COPY } from "../copy.js"
import { transaction } from "./db.js"
import { writeEvent } from "./events.js"
import { fail, guard, requireSession } from "./gate.js"
import { newId } from "./ids.js"
import { ORDER_NO } from "./orders.js"
import {
  KINDS,
  STAGES,
  moveCheck,
  nextStages,
} from "../public/ui/return-stages.js"

/** @typedef {import("./gate.js").Session} Session @typedef {import("./gate.js").Req} Req */
/** @typedef {import("node:sqlite").DatabaseSync} DB */
/** @typedef {import("../public/ui/return-stages.js").Kind} Kind */
/** @typedef {import("../public/ui/return-stages.js").Stage} Stage */
/** @typedef {"matched" | "amount_mismatch" | "missing"} CaseResult */
/** @typedef {"matched" | "amount_mismatch" | "missing" | "unowned"} RowResult */

export { KINDS, STAGES, moveCheck, nextStages }
/** 대조 기간(README 정한 값 — 입금 기다림에 들어간 때부터 7일) */
export const RECON_DAYS = 7
const RECON_MS = RECON_DAYS * 24 * 60 * 60_000
/** 글자 수(코드 포인트 — inbox.js chars와 같음 · 서로 부르지 않게 따로) @param {string} s */
const chars = (s) => [...s].length
/** 까닭 길이 · 받을 금액 상한(결정 D-050 R11) */
export const REASON_MAX = 500
export const AMOUNT_MAX = 10_000_000
/** 처리 건 쓰기 셋(접수 · 단계 · 손 연결)의 한 통 빈도 한도(세션마다 1분 — 라벨과 같은 값 · R12) */
export const RETURN_LIMIT = 30

/**
 * @typedef {{ id: string, stage: Stage, amountDue: number, waitingAt: string | null, label: string }} ReconCase
 * @typedef {{ id: string, amount: number, depositorLabel: string, depositedAt: string, caseId: string | null }} ReconDeposit
 */

/**
 * 입금 대조(data-model.md 「입금 대조」 · R4) — 읽을 때 계산하는 순수 함수
 * ① 이어진 입금(손 연결 · 끝낼 때 고정)의 짝은 「맞음」 ② 입금 기다림 · 받을 금액 > 0 · 이어지지 않은 건을 들어간 차례로 돌며
 *    입금자 표기 · 7일 기간이 맞는 이어지지 않은 입금 가운데 같은 금액 → 「맞음」(그 입금은 다른 건에 쓰지 않음)
 * ③ 남은 건은 금액만 다른 입금(먼저 들어온 것) → 「금액 다름」 ④ 짝이 없고 7일이 지남 → 「입금 없음」 · 7일 안 → 결과 없음
 * ⑤ 어느 건의 짝도 아닌 입금 → 「주인 없는 입금」
 * @param {ReconCase[]} cases @param {ReconDeposit[]} deposits @param {number} now
 * @returns {{ cases: Map<string, { result: CaseResult, depositId: string | null }>, deposits: Map<string, { result: RowResult, caseId: string | null }> }}
 */
export function reconcile(cases, deposits, now) {
  /** @type {Map<string, { result: CaseResult, depositId: string | null }>} */
  const byCase = new Map()
  /** @type {Map<string, { result: RowResult, caseId: string | null }>} */
  const byDeposit = new Map()
  for (const d of deposits)
    if (d.caseId) {
      byDeposit.set(d.id, { result: "matched", caseId: d.caseId })
      byCase.set(d.caseId, { result: "matched", depositId: d.id })
    }
  const open = cases
    .filter(
      (c) =>
        c.stage === "awaiting_deposit" &&
        c.amountDue > 0 &&
        c.waitingAt &&
        !byCase.has(c.id),
    )
    .sort(
      (x, y) =>
        String(x.waitingAt).localeCompare(String(y.waitingAt)) ||
        x.id.localeCompare(y.id),
    )
  const free = deposits
    .filter((d) => !d.caseId)
    .sort(
      (x, y) =>
        x.depositedAt.localeCompare(y.depositedAt) || x.id.localeCompare(y.id),
    )
  /** @param {ReconCase} c */
  const fits = (c) => {
    const from = Date.parse(String(c.waitingAt))
    return free.filter((d) => {
      const t = Date.parse(d.depositedAt)
      return (
        !byDeposit.has(d.id) &&
        d.depositorLabel === c.label &&
        t >= from &&
        t <= from + RECON_MS
      )
    })
  }
  for (const c of open) {
    const same = fits(c).find((d) => d.amount === c.amountDue)
    if (!same) continue
    byCase.set(c.id, { result: "matched", depositId: same.id })
    byDeposit.set(same.id, { result: "matched", caseId: c.id })
  }
  for (const c of open) {
    if (byCase.has(c.id)) continue
    const other = fits(c)[0]
    if (other) {
      byCase.set(c.id, { result: "amount_mismatch", depositId: other.id })
      byDeposit.set(other.id, { result: "amount_mismatch", caseId: c.id })
    } else if (now > Date.parse(String(c.waitingAt)) + RECON_MS)
      byCase.set(c.id, { result: "missing", depositId: null })
  }
  for (const d of free)
    if (!byDeposit.has(d.id))
      byDeposit.set(d.id, { result: "unowned", caseId: null })
  return { cases: byCase, deposits: byDeposit }
}

// ───── 자료 ─────

const CASE_SQL = `SELECT r.id, r.no, r.kind, r.order_no, r.stage, r.reason, r.amount_due, r.version, r.created_at, r.updated_at,
    r.conversation_id, c.customer_label AS customer, c.channel, o.items, o.customer_label AS order_label,
    (SELECT MAX(s.at) FROM return_stage s WHERE s.case_id = r.id AND s.kind = 'stage' AND s.stage = 'awaiting_deposit') AS waiting_at
  FROM return_case r
  JOIN conversation c ON c.id = r.conversation_id
  JOIN shop_order o ON o.tenant_id = r.tenant_id AND o.no = r.order_no`

const DEPOSIT_SQL =
  "SELECT id, amount, depositor_label, deposited_at, case_id, link FROM deposit"

/** @param {any} r */
const depositOut = (r) => ({
  id: String(r.id),
  amount: Number(r.amount),
  depositorLabel: String(r.depositor_label),
  depositedAt: String(r.deposited_at),
  link: /** @type {"auto" | "manual" | null} */ (r.link ?? null),
  caseId: /** @type {string | null} */ (r.case_id ?? null),
})

/** 그 고객사 처리 건 행 전부(접수 최근 차례) @param {DB} db @param {string} tenantId */
const caseRows = (db, tenantId) =>
  /** @type {any[]} */ (
    db
      .prepare(
        `${CASE_SQL} WHERE r.tenant_id = ? ORDER BY r.created_at DESC, r.no DESC`,
      )
      .all(tenantId)
  )

/** 그 고객사 입금 전부 @param {DB} db @param {string} tenantId */
const depositRows = (db, tenantId) =>
  /** @type {any[]} */ (
    db
      .prepare(
        `${DEPOSIT_SQL} WHERE tenant_id = ? ORDER BY deposited_at DESC, id`,
      )
      .all(tenantId)
  ).map(depositOut)

/**
 * 그 고객사의 처리 건 · 입금 · 대조(읽을 때 계산)
 * @param {DB} db @param {string} tenantId @param {number} now
 */
export function ledgerOf(db, tenantId, now) {
  const rows = caseRows(db, tenantId)
  const deposits = depositRows(db, tenantId)
  const recon = reconcile(
    rows.map((r) => ({
      id: String(r.id),
      stage: r.stage,
      amountDue: Number(r.amount_due),
      waitingAt: r.waiting_at ?? null,
      label: String(r.order_label),
    })),
    deposits,
    now,
  )
  return { rows, deposits, recon }
}

/** 처리 건 요약(api.md — 이 칸만) @param {any} r @param {ReturnType<typeof reconcile>} recon */
export function caseOut(r, recon) {
  const items = /** @type {{ name: string, qty: number }[]} */ (
    JSON.parse(r.items)
  )
  return {
    id: String(r.id),
    no: Number(r.no),
    kind: /** @type {Kind} */ (r.kind),
    orderNo: String(r.order_no),
    stage: /** @type {Stage} */ (r.stage),
    amountDue: Number(r.amount_due),
    reconResult: recon.cases.get(String(r.id))?.result ?? null,
    product: COPY.returns.product(items[0]?.name ?? "", items.length),
    customer: String(r.customer),
    conversationId: String(r.conversation_id),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    version: Number(r.version),
  }
}

/** 대화마다 처리 건 요약(스냅샷 · 상세 — R7) @param {DB} db @param {string} tenantId @param {number} now */
export function returnsByConversation(db, tenantId, now) {
  const { rows, recon } = ledgerOf(db, tenantId, now)
  /** @type {Map<string, ReturnType<typeof caseOut>[]>} */
  const by = new Map()
  for (const r of [...rows].reverse()) {
    const list = by.get(String(r.conversation_id)) ?? []
    list.push(caseOut(r, recon))
    by.set(String(r.conversation_id), list)
  }
  return by
}

/** 처리 건 목록(GET /api/inbox/returns) @param {DB} db @param {Session} s @param {number} now @param {Stage | null} stage */
export function listReturns(db, s, now, stage) {
  const { rows, recon } = ledgerOf(db, s.tenantId, now)
  return rows
    .filter((r) => !stage || r.stage === stage)
    .map((r) => caseOut(r, recon))
}

/**
 * 모의 수거 상태(R9 — 단계에서 계산 · 거절이면 거절 때 단계로)
 * @param {Stage} stage @param {{ kind: string, stage: string }[]} history
 * @returns {"before" | "waiting" | "done"}
 */
export function pickupOf(stage, history) {
  const at =
    stage === "rejected"
      ? (history
          .filter((h) => h.kind === "stage" && h.stage !== "rejected")
          .at(-1)?.stage ?? "received")
      : stage
  if (at === "received") return "before"
  if (at === "pickup_requested") return "waiting"
  return "done"
}

/** 처리 건 상세(GET /api/inbox/returns/:id) — 다른 고객사 · 없는 ID는 null @param {DB} db @param {Session} s @param {string} id @param {number} now */
export function returnDetail(db, s, id, now) {
  const { rows, deposits, recon } = ledgerOf(db, s.tenantId, now)
  const r = rows.find((x) => x.id === id)
  if (!r) return null
  const history = /** @type {any[]} */ (
    db
      .prepare(
        `SELECT s.kind, s.stage, a.name AS agent_name, d.amount AS deposit_amount, s.at
         FROM return_stage s LEFT JOIN agent a ON a.id = s.agent_id LEFT JOIN deposit d ON d.id = s.deposit_id
         WHERE s.case_id = ? ORDER BY s.at, s.rowid`,
      )
      .all(id)
  ).map((h) => ({
    kind: /** @type {"stage" | "link"} */ (h.kind),
    stage: /** @type {Stage} */ (h.stage),
    agentName: /** @type {string | null} */ (h.agent_name ?? null),
    depositAmount: h.deposit_amount == null ? null : Number(h.deposit_amount),
    at: String(h.at),
  }))
  const order = /** @type {any} */ (
    db
      .prepare(
        "SELECT no, items, amount, payment_status, ordered_at, address FROM shop_order WHERE tenant_id = ? AND no = ?",
      )
      .get(s.tenantId, r.order_no)
  )
  const pair = recon.cases.get(id)?.depositId ?? null
  const d = pair ? deposits.find((x) => x.id === pair) : null
  const c = caseOut(r, recon)
  return {
    ...c,
    reason: String(r.reason),
    history,
    pickup: { status: pickupOf(c.stage, history) },
    deposit: d
      ? {
          id: d.id,
          amount: d.amount,
          depositorLabel: d.depositorLabel,
          at: d.depositedAt,
          link: d.link,
        }
      : null,
    order: {
      orderNo: String(order.no),
      items: /** @type {{ name: string, qty: number }[]} */ (
        JSON.parse(order.items)
      ),
      amount: Number(order.amount),
      paymentStatus: String(order.payment_status),
      orderedAt: String(order.ordered_at),
      address: String(order.address),
    },
    channel: String(r.channel),
    next: nextStages(c.stage, c.amountDue, c.reconResult === "matched"),
  }
}

/**
 * 입금 대조 표(GET /api/inbox/deposits — 한 줄은 입금 하나와 짝 처리 건 하나 · R10)
 * @param {DB} db @param {Session} s @param {number} now
 */
export function depositTable(db, s, now) {
  const { rows, deposits, recon } = ledgerOf(db, s.tenantId, now)
  const caseById = new Map(rows.map((r) => [String(r.id), r]))
  /** @param {any} r */
  const side = (r) => ({
    id: String(r.id),
    no: Number(r.no),
    kind: /** @type {Kind} */ (r.kind),
    amountDue: Number(r.amount_due),
    stage: /** @type {Stage} */ (r.stage),
    customer: String(r.customer),
    orderNo: String(r.order_no),
  })
  /** @param {ReturnType<typeof depositOut>} d */
  const dep = (d) => ({
    id: d.id,
    amount: d.amount,
    depositorLabel: d.depositorLabel,
    depositedAt: d.depositedAt,
    link: d.link,
  })
  /** @type {{ deposit: ReturnType<typeof dep> | null, case: ReturnType<typeof side> | null, result: RowResult, at: string }[]} */
  const out = []
  for (const d of deposits) {
    const j = recon.deposits.get(d.id)
    if (!j) continue
    const r = j.caseId ? caseById.get(j.caseId) : null
    out.push({
      deposit: dep(d),
      case: r ? side(r) : null,
      result: j.result,
      at: d.depositedAt,
    })
  }
  for (const r of rows) {
    const j = recon.cases.get(String(r.id))
    if (j?.result === "missing")
      out.push({
        deposit: null,
        case: side(r),
        result: "missing",
        at: String(r.waiting_at),
      })
  }
  out.sort((x, y) => y.at.localeCompare(x.at))
  /** @type {Record<RowResult, { count: number, amount: number }>} */
  const summary = {
    matched: { count: 0, amount: 0 },
    amount_mismatch: { count: 0, amount: 0 },
    missing: { count: 0, amount: 0 },
    unowned: { count: 0, amount: 0 },
  }
  for (const x of out) {
    summary[x.result].count += 1
    summary[x.result].amount += x.deposit?.amount ?? x.case?.amountDue ?? 0
  }
  return {
    rows: out.map((x) => ({
      deposit: x.deposit,
      case: x.case,
      result: x.result,
    })),
    summary,
  }
}

// ───── 쓰기 ─────

/** 이벤트 return.updated(대화에 붙임 — 다른 탭 · 옆 칸 카드) @param {DB} db @param {string} tenantId @param {string} id @param {number} now @param {string} at */
function caseEvent(db, tenantId, id, now, at) {
  const { rows, recon } = ledgerOf(db, tenantId, now)
  const r = rows.find((x) => x.id === id)
  const c = caseOut(r, recon)
  writeEvent(db, {
    tenantId,
    conversationId: c.conversationId,
    type: "return.updated",
    data: { conversationId: c.conversationId, case: c },
    at,
  })
  return c
}

/** 이벤트 deposit.updated @param {DB} db @param {string} tenantId @param {string} depositId @param {string} at */
function depositEvent(db, tenantId, depositId, at) {
  const d = depositOut(db.prepare(`${DEPOSIT_SQL} WHERE id = ?`).get(depositId))
  writeEvent(db, {
    tenantId,
    conversationId: null,
    type: "deposit.updated",
    data: { deposit: d },
    at,
  })
}

/**
 * 접수(POST /api/inbox/returns · T-134) — 한 트랜잭션에 처리 건 · 첫 이력 · 이벤트
 * @param {DB} db @param {Session} s @param {{ conversationId: string, kind: Kind, orderNo: string, reason: string, amountDue: number }} input @param {number} now
 * @returns {Promise<null | { open: { caseId: string, no: number } } | { case: ReturnType<typeof caseOut> }>}
 */
export async function createReturn(db, s, input, now) {
  const at = new Date(now).toISOString()
  return transaction(db, () => {
    const conv = db
      .prepare("SELECT id FROM conversation WHERE id = ? AND tenant_id = ?")
      .get(input.conversationId, s.tenantId)
    const order = db
      .prepare("SELECT no FROM shop_order WHERE tenant_id = ? AND no = ?")
      .get(s.tenantId, input.orderNo)
    if (!conv || !order) return null
    const open = /** @type {{ id: string, no: number } | undefined} */ (
      db
        .prepare(
          "SELECT id, no FROM return_case WHERE tenant_id = ? AND order_no = ? AND stage NOT IN ('done', 'rejected')",
        )
        .get(s.tenantId, input.orderNo)
    )
    if (open) return { open: { caseId: String(open.id), no: Number(open.no) } }
    const no =
      Number(
        /** @type {{ n: number | null }} */ (
          db
            .prepare("SELECT MAX(no) AS n FROM return_case WHERE tenant_id = ?")
            .get(s.tenantId)
        ).n ?? 0,
      ) + 1
    const id = newId("r")
    db.prepare(
      `INSERT INTO return_case (id, tenant_id, no, conversation_id, order_no, kind, stage, reason, amount_due, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'received', ?, ?, 1, ?, ?)`,
    ).run(
      id,
      s.tenantId,
      no,
      input.conversationId,
      input.orderNo,
      input.kind,
      input.reason.trim(),
      input.amountDue,
      at,
      at,
    )
    db.prepare(
      "INSERT INTO return_stage (case_id, kind, stage, deposit_id, agent_id, at) VALUES (?, 'stage', 'received', NULL, ?, ?)",
    ).run(id, s.agentId, at)
    return { case: caseEvent(db, s.tenantId, id, now, at) }
  })
}

/**
 * 단계 바꿈(POST /api/inbox/returns/:id/stage · T-134 · R3 – R5)
 * @param {DB} db @param {Session} s @param {string} id @param {{ stage: string, version: number }} input @param {number} now
 * @returns {Promise<null | { refused: "version_conflict" | "stage_not_allowed" | "deposit_required", stage: Stage, version: number } | { case: ReturnType<typeof caseOut> }>}
 */
export async function moveReturn(db, s, id, input, now) {
  const at = new Date(now).toISOString()
  return transaction(db, () => {
    const { rows, recon } = ledgerOf(db, s.tenantId, now)
    const r = rows.find((x) => x.id === id)
    if (!r) return null
    const from = /** @type {Stage} */ (r.stage)
    const version = Number(r.version)
    const pair = recon.cases.get(id)
    if (input.version !== version)
      return { refused: "version_conflict", stage: from, version }
    const ok = moveCheck(
      from,
      input.stage,
      Number(r.amount_due),
      pair?.result === "matched",
    )
    if (ok !== "ok") return { refused: ok, stage: from, version }
    const to = /** @type {Stage} */ (input.stage)
    if (from === "awaiting_deposit" && to === "done" && pair?.depositId) {
      // 「맞음」 짝을 고정(R4 — 끝난 뒤 다른 입금이 짝이 되지 않게) · 손 연결은 이미 이어져 있음
      //   이력에는 단계 줄 앞에 「모의 은행 입금을 맞춰 이었습니다」(link · 상담원 없음)
      const changed = db
        .prepare(
          "UPDATE deposit SET case_id = ?, link = 'auto' WHERE id = ? AND case_id IS NULL",
        )
        .run(id, pair.depositId).changes
      if (changed) {
        db.prepare(
          "INSERT INTO return_stage (case_id, kind, stage, deposit_id, agent_id, at) VALUES (?, 'link', ?, ?, NULL, ?)",
        ).run(id, from, pair.depositId, at)
        depositEvent(db, s.tenantId, pair.depositId, at)
      }
    }
    db.prepare(
      "UPDATE return_case SET stage = ?, version = version + 1, updated_at = ? WHERE id = ?",
    ).run(to, at, id)
    db.prepare(
      "INSERT INTO return_stage (case_id, kind, stage, deposit_id, agent_id, at) VALUES (?, 'stage', ?, NULL, ?, ?)",
    ).run(id, to, s.agentId, at)
    if (to === "awaiting_deposit") {
      // 모의 은행 입금(R5) — 받을 금액 · 주문자 표기 · 지금 시각
      const depositId = newId("d")
      db.prepare(
        "INSERT INTO deposit (id, tenant_id, amount, depositor_label, deposited_at, case_id, link) VALUES (?, ?, ?, ?, ?, NULL, NULL)",
      ).run(
        depositId,
        s.tenantId,
        Number(r.amount_due),
        String(r.order_label),
        at,
      )
      depositEvent(db, s.tenantId, depositId, at)
    }
    return { case: caseEvent(db, s.tenantId, id, now, at) }
  })
}

/**
 * 손 연결(POST /api/inbox/deposits/:id/link · T-135 · R6)
 * @param {DB} db @param {Session} s @param {string} depositId @param {string} caseId @param {number} now
 * @returns {Promise<null | { refused: "already_linked" | "stage_not_allowed" } | { deposit: ReturnType<typeof depositOut>, case: ReturnType<typeof caseOut> }>}
 */
export async function linkDeposit(db, s, depositId, caseId, now) {
  const at = new Date(now).toISOString()
  return transaction(db, () => {
    const d = /** @type {any} */ (
      db
        .prepare(`${DEPOSIT_SQL} WHERE id = ? AND tenant_id = ?`)
        .get(depositId, s.tenantId)
    )
    const r = /** @type {any} */ (
      db
        .prepare(
          "SELECT id, stage FROM return_case WHERE id = ? AND tenant_id = ?",
        )
        .get(caseId, s.tenantId)
    )
    if (!d || !r) return null
    const taken = db
      .prepare("SELECT id FROM deposit WHERE case_id = ?")
      .get(caseId)
    if (d.case_id || taken) return { refused: "already_linked" }
    if (r.stage !== "awaiting_deposit") return { refused: "stage_not_allowed" }
    db.prepare(
      "UPDATE deposit SET case_id = ?, link = 'manual' WHERE id = ?",
    ).run(caseId, depositId)
    db.prepare("UPDATE return_case SET updated_at = ? WHERE id = ?").run(
      at,
      caseId,
    )
    db.prepare(
      "INSERT INTO return_stage (case_id, kind, stage, deposit_id, agent_id, at) VALUES (?, 'link', ?, ?, ?, ?)",
    ).run(caseId, r.stage, depositId, s.agentId, at)
    depositEvent(db, s.tenantId, depositId, at)
    const c = caseEvent(db, s.tenantId, caseId, now, at)
    return {
      deposit: depositOut(
        db.prepare(`${DEPOSIT_SQL} WHERE id = ?`).get(depositId),
      ),
      case: c,
    }
  })
}

// ───── 라우트 ─────

/**
 * @param {import("express").Router} api
 * @param {{ appOrigin: string, db: () => DB, now: () => number, limiter: ReturnType<typeof import("./gate.js").createLimiter> }} o
 */
export function mountReturns(api, { appOrigin, db, now, limiter }) {
  /** @param {import("express").Request} req */
  const sessionOf = (req) =>
    /** @type {Session} */ (/** @type {Req} */ (req).session)
  /** 쓰기 셋이 한 통(R12) @type {{ limiter: typeof limiter, key: (req: Req) => string }} */
  const limit = { limiter, key: (req) => `return:${req.session?.tokenHash}` }
  const base = {
    appOrigin,
    db,
    now,
    auth: /** @type {const} */ ("session"),
    limit,
  }
  /** @param {unknown} v */
  const text = (v) => typeof v === "string" && v.length >= 1 && v.length <= 64

  api.get("/inbox/returns", requireSession({ db, now }), (req, res) => {
    const stage = req.query.stage
    if (stage !== undefined && !STAGES.includes(/** @type {Stage} */ (stage)))
      return fail(res, 400, "invalid", { fields: ["stage"] })
    res.set("Cache-Control", "no-store")
    res.json({
      items: listReturns(
        db(),
        sessionOf(req),
        now(),
        /** @type {Stage | undefined} */ (stage) ?? null,
      ),
    })
  })

  api.get("/inbox/returns/:id", requireSession({ db, now }), (req, res) => {
    const out = returnDetail(db(), sessionOf(req), String(req.params.id), now())
    if (!out) return fail(res, 404, "not_found")
    res.set("Cache-Control", "no-store")
    res.json(out)
  })

  api.post(
    "/inbox/returns",
    ...guard({
      ...base,
      shape: {
        conversationId: text,
        kind: (v) => KINDS.includes(/** @type {Kind} */ (v)),
        orderNo: (v) => typeof v === "string" && ORDER_NO.test(v),
        reason: (v) =>
          typeof v === "string" &&
          chars(v.trim()) >= 1 &&
          chars(v.trim()) <= REASON_MAX,
        amountDue: (v) =>
          Number.isInteger(v) && Number(v) >= 0 && Number(v) <= AMOUNT_MAX,
      },
    }),
    async (req, res) => {
      const out = await createReturn(
        db(),
        sessionOf(req),
        /** @type {Req} */ (req).input,
        now(),
      )
      if (!out) return fail(res, 404, "not_found")
      if ("open" in out) return fail(res, 409, "open_case_exists", out.open)
      res.status(201).json(out)
    },
  )

  api.post(
    "/inbox/returns/:id/stage",
    ...guard({
      ...base,
      shape: {
        stage: (v) => STAGES.includes(/** @type {Stage} */ (v)),
        version: (v) => Number.isInteger(v) && Number(v) >= 1,
      },
    }),
    async (req, res) => {
      const out = await moveReturn(
        db(),
        sessionOf(req),
        String(req.params.id),
        /** @type {Req} */ (req).input,
        now(),
      )
      if (!out) return fail(res, 404, "not_found")
      if ("refused" in out)
        return fail(res, 409, out.refused, {
          stage: out.stage,
          version: out.version,
        })
      res.json(out)
    },
  )

  api.get("/inbox/deposits", requireSession({ db, now }), (req, res) => {
    res.set("Cache-Control", "no-store")
    res.json(depositTable(db(), sessionOf(req), now()))
  })

  api.post(
    "/inbox/deposits/:id/link",
    ...guard({ ...base, shape: { caseId: text } }),
    async (req, res) => {
      const out = await linkDeposit(
        db(),
        sessionOf(req),
        String(req.params.id),
        /** @type {Req} */ (req).input.caseId,
        now(),
      )
      if (!out) return fail(res, 404, "not_found")
      if ("refused" in out) return fail(res, 409, out.refused)
      res.json(out)
    },
  )
}
