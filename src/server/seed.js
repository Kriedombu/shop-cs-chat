// 시드 — 뜰 때마다 같은 시작 데이터(docs/spec/data-model.md 「시드」). 고객사 둘은 데모 A와 같은 이름(원문 4장 시나리오)
// 대화 · 메시지 자료는 seed-data.json(화면 글이 아니라 데모 자료 — 손님 말투가 섞여 문구 파일에 두지 않음)
//   시각은 뜰 때 기준 「몇 분 전」(ago)으로 적어 언제 띄워도 최근 대화로 보인다 · fill은 그 길이까지 글을 되풀이(긴 글 — 공통 디자인 규칙 6)
//   안 읽은 수(unread) = 마지막 상담원 · 자동 글 뒤의 손님 글 수
// 주문(B11 · 결정 D-048 O8): 고객사마다 모의 주문 20 · 스토어 시드 대화는 orderNo를 달고 들어온 문의(웹훅 원문에도)
// 웹훅(B8 · README N57): 스토어 · 이메일 시드 대화는 바깥 채널이 그 상태를 버전 1로 알린 문의 — 상태 버전 1 · 웹훅 기록 한 줄 · 모의 발신기 복사본(그 이벤트의 원문 바이트)
// 기능 순서마다 표와 함께 늘린다. 덩이마다 한 번 양보해(setImmediate) 채우는 동안에도 준비 문(/healthz)이 답한다
import { readFileSync } from "node:fs"
import { setImmediate as yieldLoop } from "node:timers/promises"
import { COPY } from "../copy.js"
import { mockTag } from "./ai/tag.js"
import { newId, newToken, sha256 } from "./ids.js"
import { cleanLabelName, labelKey } from "./labels.js"
import { DEFAULT_SHOP_ORIGINS } from "./origins.js"

export const TENANTS = /** @type {const} */ (["a", "b"])

/**
 * @typedef {{ author: "customer" | "agent" | "auto", ago: number, body: string, fill?: number }} SeedMessage
 * @typedef {{ channel: "web" | "store" | "email", status: "waiting" | "in_progress" | "done", customer: string, subject?: string, labels?: string[], orderNo?: string, messages: SeedMessage[] }} SeedConversation
 * @typedef {{ customer: string, subject: string, body: string, followUp: string, orderNo?: string }} MockText 모의 발신기 새 문의 글(채널마다 돌려 씀 · 스토어 글은 주문 번호를 실음)
 * @typedef {{ no: string, customer: string, items: { name: string, qty: number }[], amount: number, payment: "paid" | "awaiting_deposit" | "refunded", shipping: "preparing" | "shipping" | "delivered" | "returning" | null, address: string, at: string }} SeedOrder
 * @typedef {{ conversation: number, orderNo: string, kind: string, stage: string, reason: string, amountDue: number, path: [string, number][] }} SeedReturn 처리 건(B13 — conversation은 그 고객사 시드 대화 차례 · path는 [단계, 몇 분 전])
 * @typedef {{ amount: number, depositor: string, ago: number }} SeedDeposit 모의 입금(B13)
 * @typedef {{ widgets: Record<"a" | "b", string>, hooks: Record<"a" | "b", string>, mockChannel: Record<"store" | "email", MockText[]>, agents: Record<"a" | "b", { account: string, name: string }>, labels: Record<"a" | "b", string[]>, conversations: Record<"a" | "b", SeedConversation[]>, orders: Record<"a" | "b", SeedOrder[]>, returns: Record<"a" | "b", SeedReturn[]>, deposits: Record<"a" | "b", SeedDeposit[]> }} SeedData
 */

/** @type {SeedData} */
export const SEED = JSON.parse(
  readFileSync(new URL("./seed-data.json", import.meta.url), "utf8"),
)

/** @param {string} body @param {number | undefined} fill */
const filled = (body, fill) => {
  if (!fill) return body
  let out = body
  while (out.length < fill) out += `\n\n${body}`
  return out.slice(0, fill)
}

/** @param {SeedMessage[]} messages */
export const unreadOf = (messages) => {
  let n = 0
  for (const m of messages) n = m.author === "customer" ? n + 1 : 0
  return n
}

/**
 * @param {import("node:sqlite").DatabaseSync} db
 * @param {{ now?: number, origins?: Record<"a" | "b", string[]> }} [o] now: 시각 기준(밀리초 — 시험이 고정할 때만) · origins: 고객사마다 위젯을 끼울 수 있는 쇼핑몰 출처(main이 환경 변수에서)
 */
export async function seed(
  db,
  { now = Date.now(), origins = DEFAULT_SHOP_ORIGINS } = {},
) {
  const putTenant = db.prepare(
    "INSERT INTO tenant (id, name, widget_id, hook_key) VALUES (?, ?, ?, ?)",
  )
  const putOrigin = db.prepare(
    "INSERT INTO tenant_origin (tenant_id, origin) VALUES (?, ?)",
  )
  const putVisitor = db.prepare(
    "INSERT INTO visitor (id, tenant_id, recover_hash, created_at) VALUES (?, ?, ?, ?)",
  )
  const putAgent = db.prepare(
    "INSERT INTO agent (id, tenant_id, account, name) VALUES (?, ?, ?, ?)",
  )
  const putOrder = db.prepare(
    `INSERT INTO shop_order (tenant_id, no, customer_label, items, amount, payment_status, shipping_status, address, ordered_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  const putConversation = db.prepare(
    `INSERT INTO conversation (id, tenant_id, channel, status, customer_label, visitor_id, external_id, subject, state_version, unread, order_no, tag, tag_state, created_at, last_message_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'done', ?, ?)`,
  )
  const putHookEvent = db.prepare(
    `INSERT INTO webhook_event (tenant_id, channel, event_id, inquiry_id, version, status, result, response_body, conversation_id, received_at)
     VALUES (?, ?, ?, ?, 1, ?, 'applied', '{"result":"applied"}', ?, ?)`,
  )
  const putOutbox = db.prepare(
    `INSERT INTO mock_outbox (tenant_id, channel, inquiry_id, customer, subject, version, status, last_event_id, last_body, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
  )
  const putMessage = db.prepare(
    "INSERT INTO message (id, conversation_id, tenant_id, author, agent_id, body, client_id, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)",
  )
  const putLabel = db.prepare(
    "INSERT INTO label (id, tenant_id, name, name_key, created_at) VALUES (?, ?, ?, ?, ?)",
  )
  const putCase = db.prepare(
    `INSERT INTO return_case (id, tenant_id, no, conversation_id, order_no, kind, stage, reason, amount_due, version, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  const putCaseStage = db.prepare(
    "INSERT INTO return_stage (case_id, kind, stage, deposit_id, agent_id, at) VALUES (?, 'stage', ?, NULL, ?, ?)",
  )
  const putDeposit = db.prepare(
    "INSERT INTO deposit (id, tenant_id, amount, depositor_label, deposited_at, case_id, link) VALUES (?, ?, ?, ?, ?, NULL, NULL)",
  )
  const putConversationLabel = db.prepare(
    "INSERT INTO conversation_label (conversation_id, label_id, tenant_id, created_at) VALUES (?, ?, ?, ?)",
  )
  for (const t of TENANTS) {
    putTenant.run(t, COPY.tenants[t], SEED.widgets[t], SEED.hooks[t])
    for (const o of origins[t]) putOrigin.run(t, o)
    const agentId = newId("g")
    putAgent.run(agentId, t, SEED.agents[t].account, SEED.agents[t].name)
    for (const o of SEED.orders[t])
      putOrder.run(
        t,
        o.no,
        o.customer,
        JSON.stringify(o.items),
        o.amount,
        o.payment,
        o.shipping,
        o.address,
        o.at,
      )
    // 라벨(B7) — 만든 차례가 색 점 차례(README N48)라 1초씩 앞당겨 차례를 고정 · 이름은 API와 같은 정리를 지남
    /** @type {Map<string, string>} */
    const labelIds = new Map()
    SEED.labels[t].forEach((raw, i, all) => {
      const name = cleanLabelName(raw)
      if (name !== raw)
        throw new Error(`시드 라벨 이름이 규칙에 맞지 않음: ${raw}`)
      const id = newId("l")
      putLabel.run(
        id,
        t,
        name,
        labelKey(name),
        new Date(now - (all.length - i) * 1000 - 60 * 60_000).toISOString(),
      )
      labelIds.set(name, id)
    })
    /** @type {string[]} */
    const conversationIds = []
    for (const c of SEED.conversations[t]) {
      const id = newId("c")
      conversationIds.push(id)
      // 같은 분에 쓴 글의 순서를 지키려고 뒤 글일수록 1밀리초씩 늦춘다
      const times = c.messages.map((m, i) => now - m.ago * 60_000 + i)
      const iso = (/** @type {number} */ ms) => new Date(ms).toISOString()
      // 웹 채팅은 방문자가 있어야 한다(표 제약 · 외래 키). 시드 방문자의 되찾기 값은 버리는 난수이고 토큰이 없어 위젯에서 열리지 않는다
      let visitorId = null
      if (c.channel === "web") {
        visitorId = newId("v")
        putVisitor.run(
          visitorId,
          t,
          sha256(newToken()),
          iso(Math.min(...times)),
        )
      }
      const external = c.channel === "web" ? null : newId("x")
      putConversation.run(
        id,
        t,
        c.channel,
        c.status,
        c.customer,
        visitorId,
        external,
        c.subject ?? null,
        external ? 1 : null,
        unreadOf(c.messages),
        c.orderNo ?? null,
        // 자동 분류(B12) — 시드는 시드 때 모의 규칙으로 붙임(실제 모드에서도 모델을 부르지 않음 · 결정 D-049 P6)
        mockTag({
          tenantName: COPY.tenants[t],
          channel: c.channel,
          subject: c.subject ?? null,
          body: c.messages.find((m) => m.author === "customer")?.body ?? "",
        }),
        iso(Math.min(...times)),
        iso(Math.max(...times)),
      )
      if (external) {
        // 바깥 채널이 이 문의를 버전 1 · 시드 상태로 알렸다고 봄 — 기록 · 복사본(README N57)
        const eventId = newId("e")
        const first = c.messages.find((m) => m.author === "customer")
        const at = iso(Math.min(...times))
        const raw = JSON.stringify({
          eventId,
          inquiryId: external,
          version: 1,
          status: c.status,
          sentAt: at,
          customer: { name: c.customer },
          subject: c.subject ?? c.customer,
          ...(first ? { body: filled(first.body, first.fill) } : {}),
          ...(c.orderNo ? { orderNo: c.orderNo } : {}),
        })
        putHookEvent.run(t, c.channel, eventId, external, c.status, id, at)
        putOutbox.run(
          t,
          c.channel,
          external,
          c.customer,
          c.subject ?? c.customer,
          c.status,
          eventId,
          raw,
          at,
        )
      }
      ;(c.labels ?? []).forEach((name, i) => {
        const labelId = labelIds.get(name)
        if (!labelId) throw new Error(`시드에 없는 라벨: ${name}`)
        putConversationLabel.run(
          id,
          labelId,
          t,
          new Date(now - 60 * 60_000 + i).toISOString(),
        )
      })
      c.messages.forEach((m, i) =>
        putMessage.run(
          newId("m"),
          id,
          t,
          m.author,
          m.author === "agent" ? agentId : null,
          filled(m.body, m.fill),
          iso(times[i]),
        ),
      )
    }
    // 처리 건 · 모의 입금(B13 · 결정 D-050 R13) — 이력은 접수부터 지금 단계까지 · 시각은 「몇 분 전」 · 판 번호는 이력 줄 수
    const minutesAgo = (/** @type {number} */ m) =>
      new Date(now - m * 60_000).toISOString()
    SEED.returns[t].forEach((r, i) => {
      const id = newId("r")
      const first = minutesAgo(r.path[0][1])
      const last = minutesAgo(r.path[r.path.length - 1][1])
      putCase.run(
        id,
        t,
        i + 1,
        conversationIds[r.conversation],
        r.orderNo,
        r.kind,
        r.stage,
        r.reason,
        r.amountDue,
        r.path.length,
        first,
        last,
      )
      for (const [stage, ago] of r.path)
        putCaseStage.run(id, stage, agentId, minutesAgo(ago))
    })
    for (const d of SEED.deposits[t])
      putDeposit.run(newId("d"), t, d.amount, d.depositor, minutesAgo(d.ago))
    await yieldLoop()
  }
}
