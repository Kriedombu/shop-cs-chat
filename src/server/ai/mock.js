// 모의 답변 후보(README N40 · 결정 D-038 A9) — 공개 배포 · 시험
//   최근 손님 글의 낱말로 주제를 고르고(copy.js mockSuggest.topics — 앞에서부터 처음 맞는 것) 세 접근 견본에 손님 표시 · 주문 번호를 채운다
//   시각 · 난수를 쓰지 않는다 — 같은 내용이면 같은 후보(T-83) · 돌려줄 때마다 새 객체(C-026 상태 복사본)
import { COPY } from "../../copy.js"

const ORDER_NO = /OD-\d{8}-\d{4}/

/**
 * @typedef {{ author: "customer" | "agent" | "auto", body: string }} ConvMessage
 * @typedef {{ customer: string, channel: string, tenantName: string, messages: ConvMessage[] }} ConvInput
 * @typedef {{ direct: string, empathy: string, clarify: string }} Drafts
 */

/** @param {ConvInput} c @returns {keyof typeof COPY.mockSuggest.replies} */
export function topicOf(c) {
  const customerText = c.messages
    .filter((m) => m.author === "customer")
    .map((m) => m.body)
    .reverse()
  // 가장 최근 손님 글부터 — 그 글에 맞는 주제가 없으면 앞 글로
  for (const body of customerText)
    for (const t of COPY.mockSuggest.topics)
      if (t.words.some((w) => body.includes(w)))
        return /** @type {keyof typeof COPY.mockSuggest.replies} */ (t.key)
  return "other"
}

/** @param {ConvInput} c @returns {Drafts} */
export function mockDrafts(c) {
  const texts = c.messages.map((m) => m.body).reverse()
  const no = texts.map((t) => t.match(ORDER_NO)?.[0]).find(Boolean)
  const order = no
    ? COPY.mockSuggest.orderKnown(no)
    : COPY.mockSuggest.orderUnknown
  const fill = (/** @type {string} */ s) =>
    s.replaceAll("{customer}", c.customer).replaceAll("{order}", order)
  const r = COPY.mockSuggest.replies[topicOf(c)]
  return {
    direct: fill(r.direct),
    empathy: fill(r.empathy),
    clarify: fill(r.clarify),
  }
}
