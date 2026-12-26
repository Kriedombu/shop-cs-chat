// 주문 정보(docs/spec/api.md 「주문 정보」 · REQ-26 · 결정 D-048)
//   모의 주문은 시드(shop_order) · 대화의 order_no가 같은 고객사 주문을 가리킨다(복합 외래 키 — 다른 고객사 주문은 DB도 막음 · O1)
//   응답은 화면 칸만 — 주문자 표기(customer_label)는 입금 대조(B13)가 쓰고 싣지 않음(T-130 · 장부 C-023)
//   스토어 문의의 주문은 새 문의 웹훅의 orderNo로만(webhook.js) · 상담원 연결은 웹 채팅 · 이메일(O3) · 다시 이음 됨 · 끊기 없음(O4)
//   데이터 접근 함수는 고객사 인자 대신 세션을 받는다(inbox.js와 같은 꼴 — T-14)
import { transaction } from "./db.js"
import { writeEvent } from "./events.js"
import { fail, guard } from "./gate.js"

/** 주문 번호 꼴(웹훅 본문 · 연결 요청이 같이 씀) — 1 – 32자 · 영문 · 숫자 · `-` */
export const ORDER_NO = /^[A-Za-z0-9-]{1,32}$/

/** @typedef {import("./gate.js").Session} Session @typedef {import("./gate.js").Req} Req */
/** @typedef {import("node:sqlite").DatabaseSync} DB */
/**
 * 응답 칸(api.md 「주문 정보」 — 이 칸만)
 * @typedef {{ orderNo: string, items: { name: string, qty: number }[], amount: number, paymentStatus: "paid" | "awaiting_deposit" | "refunded", shippingStatus: "preparing" | "shipping" | "delivered" | "returning" | null, orderedAt: string }} Order
 */

/** @param {any} r @returns {Order} */
export const orderOut = (r) => ({
  orderNo: r.no,
  items: /** @type {{ name: string, qty: number }[]} */ (JSON.parse(r.items)),
  amount: r.amount,
  paymentStatus: r.payment_status,
  shippingStatus: r.shipping_status ?? null,
  orderedAt: r.ordered_at,
})

const ORDER_SQL =
  "SELECT no, items, amount, payment_status, shipping_status, ordered_at FROM shop_order"

/** 그 고객사의 주문 하나 — 다른 고객사 번호는 없는 것과 같다 @param {DB} db @param {string} tenantId @param {string | null | undefined} no */
export function orderOf(db, tenantId, no) {
  if (!no) return null
  const r = db
    .prepare(`${ORDER_SQL} WHERE tenant_id = ? AND no = ?`)
    .get(tenantId, no)
  return r ? orderOut(r) : null
}

/** 그 고객사 주문 전부(번호 → 응답 칸 — 스냅샷이 대화마다 붙임) @param {DB} db @param {string} tenantId */
export function ordersOf(db, tenantId) {
  /** @type {Map<string, Order>} */
  const by = new Map()
  for (const r of /** @type {any[]} */ (
    db.prepare(`${ORDER_SQL} WHERE tenant_id = ?`).all(tenantId)
  ))
    by.set(r.no, orderOut(r))
  return by
}

/**
 * 주문 연결 — 웹 채팅 · 이메일만(스토어는 storeOrder · E90) · 없는 · 다른 고객사 번호는 missing(E70)
 * 같은 주문이면 변경 0 · 이벤트 0 · 다르면 한 트랜잭션에 대화 칸 + conversation.order(T-131)
 * @param {DB} db @param {Session} s @param {string} id @param {string} orderNo @param {string} at
 * @returns {Promise<null | { storeOrder: true } | { missing: true } | { changed: boolean, order: Order }>}
 */
export async function linkOrder(db, s, id, orderNo, at) {
  return transaction(db, () => {
    const c =
      /** @type {{ channel: string, order_no: string | null } | undefined} */ (
        db
          .prepare(
            "SELECT channel, order_no FROM conversation WHERE id = ? AND tenant_id = ?",
          )
          .get(id, s.tenantId)
      )
    if (!c) return null
    if (c.channel === "store") return { storeOrder: true }
    const order = orderOf(db, s.tenantId, orderNo)
    if (!order) return { missing: true }
    if (c.order_no === order.orderNo) return { changed: false, order }
    db.prepare("UPDATE conversation SET order_no = ? WHERE id = ?").run(
      order.orderNo,
      id,
    )
    writeEvent(db, {
      tenantId: s.tenantId,
      conversationId: id,
      type: "conversation.order",
      data: { conversationId: id, order },
      at,
    })
    return { changed: true, order }
  })
}

/**
 * @param {import("express").Router} api
 * @param {{ appOrigin: string, db: () => DB, now: () => number }} o
 */
export function mountOrders(api, { appOrigin, db, now }) {
  api.post(
    "/inbox/conversations/:id/order",
    ...guard({
      appOrigin,
      db,
      now,
      auth: "session",
      shape: {
        orderNo: (v) => typeof v === "string" && ORDER_NO.test(v),
      },
    }),
    async (req, res) => {
      const out = await linkOrder(
        db(),
        /** @type {Session} */ (/** @type {Req} */ (req).session),
        String(req.params.id),
        /** @type {Req} */ (req).input.orderNo,
        new Date(now()).toISOString(),
      )
      if (!out || "missing" in out) return fail(res, 404, "not_found")
      if ("storeOrder" in out) return fail(res, 409, "store_order")
      res.json(out)
    },
  )
}
