// 자동 분류 태그 값(docs/spec/data-model.md 「자동 분류」 · 결정 D-049 P1) — 서버(스키마 CHECK · 분류 · 거르기 검사)와 화면(거르기 메뉴 차례)이 같은 목록
//   원문 다섯(취소 · 환불 · 반품 · 교환 · AS) 다음에 명세에만 있던 다섯 · 이름은 copy.js tags.names

export const TAGS = /** @type {const} */ ([
  "cancel",
  "refund",
  "return",
  "exchange",
  "repair",
  "shipping",
  "payment",
  "product",
  "order_change",
  "other",
])

/** @typedef {(typeof TAGS)[number]} Tag */
