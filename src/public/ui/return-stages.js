// 처리 건 종류 · 단계 · 단계 표(docs/spec/data-model.md 「교환 · 환불 · 수거」 · 결정 D-050 R2 · R3) — 서버(이동 검사 · 409)와 화면(다음 단계 단추)이 같은 표
//   이름은 copy.js returns.stage · returns.kind

/** @typedef {"exchange" | "return" | "refund"} Kind */
/** @typedef {"received" | "pickup_requested" | "picked_up" | "inspecting" | "awaiting_deposit" | "done" | "rejected"} Stage */

/** @type {Kind[]} */
export const KINDS = ["exchange", "return", "refund"]
/** @type {Stage[]} */
export const STAGES = [
  "received",
  "pickup_requested",
  "picked_up",
  "inspecting",
  "awaiting_deposit",
  "done",
  "rejected",
]

/** 단계 표(data-model.md — 「됨」인 다음 단계) @type {Record<Stage, Stage[]>} */
const TABLE = {
  received: ["pickup_requested", "rejected"],
  pickup_requested: ["picked_up", "rejected"],
  picked_up: ["inspecting"],
  inspecting: ["awaiting_deposit", "done", "rejected"],
  awaiting_deposit: ["done", "rejected"],
  done: [],
  rejected: [],
}

/**
 * 이 이동이 되는지(R3) — 받을 금액이 있으면 검수 → 입금 기다림 · 0이면 검수 → 끝 · 입금 기다림 → 끝은 대조 「맞음」 뒤만
 * @param {Stage} from @param {string} to @param {number} amountDue @param {boolean} matched
 * @returns {"ok" | "stage_not_allowed" | "deposit_required"}
 */
export function moveCheck(from, to, amountDue, matched) {
  if (!(/** @type {string[]} */ (TABLE[from]).includes(to)))
    return "stage_not_allowed"
  if (from === "inspecting" && to === "awaiting_deposit" && amountDue === 0)
    return "stage_not_allowed"
  if (from === "inspecting" && to === "done" && amountDue > 0)
    return "stage_not_allowed"
  if (from === "awaiting_deposit" && to === "done" && !matched)
    return "deposit_required"
  return "ok"
}

/** 지금 옮길 수 있는 단계(화면 단추 · 상세 next) @param {Stage} from @param {number} amountDue @param {boolean} matched */
export const nextStages = (from, amountDue, matched) =>
  TABLE[from].filter((to) => moveCheck(from, to, amountDue, matched) === "ok")

/** 앞으로 가는 다음 단계 하나(목록 줄 단추 — 거절은 상세에서만) · 없으면 null @param {Stage} from @param {number} amountDue @param {boolean} matched */
export const forwardStage = (from, amountDue, matched) =>
  nextStages(from, amountDue, matched).find((s) => s !== "rejected") ?? null

/** 단계 띠 칸(R2 — 받을 금액 0이면 입금 기다림 칸 없음 · 거절은 띠에 없음) @param {number} amountDue @returns {Stage[]} */
export const pathOf = (amountDue) =>
  STAGES.filter(
    (s) => s !== "rejected" && (amountDue > 0 || s !== "awaiting_deposit"),
  )
