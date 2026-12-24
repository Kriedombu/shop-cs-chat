// 서버가 만드는 ID · 토큰 · 해시(docs/spec/data-model.md 「공통」)
//   ID = 앞붙이(대화 c_ · 메시지 m_ · 상담원 g_ …) + 암호용 난수 base64url 10자 — 순서를 뜻하지 않는다
//   세션 토큰 = 암호용 난수 32바이트 base64url · DB에는 SHA-256 hex만(T-10)
import { createHash, randomBytes } from "node:crypto"

/** @param {string} prefix */
export const newId = (prefix) =>
  `${prefix}_${randomBytes(8).toString("base64url").slice(0, 10)}`

export const newToken = () => randomBytes(32).toString("base64url")

/** @param {string} value */
export const sha256 = (value) =>
  createHash("sha256").update(value).digest("hex")
