// 라벨 이름 정리(README N45 · 결정 D-039 L3) — 서버(labels.js)와 화면(inbox.js)이 같은 규칙을 쓴다
//   NFC → 제어 문자 · 줄바꿈 거절 → 앞뒤 공백 뺌 → 안쪽 거듭 공백 한 칸 → 1 – 20자(코드 포인트)

/** 이름 길이 상한(README 정한 값 「라벨」) */
export const LABEL_NAME_MAX = 20

/** @param {unknown} v @returns {string | null} 정리한 이름 · 틀리면 null */
export function cleanLabelName(v) {
  if (typeof v !== "string") return null
  const n = v.normalize("NFC")
  if (/\p{Cc}/u.test(n)) return null
  const out = n.trim().replace(/\s+/gu, " ")
  const len = [...out].length
  return len >= 1 && len <= LABEL_NAME_MAX ? out : null
}

/** 같은 이름을 가리는 열쇠 — 정리한 이름의 소문자 @param {string} name */
export const labelKey = (name) => name.toLowerCase()
