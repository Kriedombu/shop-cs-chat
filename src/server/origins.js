// 고객사마다 위젯을 끼울 수 있는 쇼핑몰 출처(docs/spec/api.md 「위젯 문서」 · README N16)
//   SHOP_ORIGINS_A · SHOP_ORIGINS_B = 띄어 쓴 출처 목록(예: `https://a.example https://www.a.example`)
//   로컬 기본은 *.localhost 하위 이름 — 서버(localhost)와 서로 다른 사이트(2026-12-24 Chrome으로 잼 · 결정 D-036)
//   운영(NODE_ENV=production)에서는 둘 다 있어야 뜬다 — 로컬 기본값으로 뜨면 위젯이 어느 쇼핑몰에도 붙지 않는데 알아채기 어렵다

/** @type {Record<"a" | "b", string[]>} */
export const DEFAULT_SHOP_ORIGINS = {
  a: ["http://shop-a.localhost:4311"],
  b: ["http://shop-b.localhost:4312"],
}

/**
 * 출처 하나가 꼴에 맞는지 — 스킴 http(s) · 경로 · 질의 · 끝 빗금 없음(`frame-ancestors` · `event.origin`과 글자 그대로 견준다)
 * @param {string} v
 */
export function isOrigin(v) {
  try {
    const u = new URL(v)
    return (u.protocol === "http:" || u.protocol === "https:") && u.origin === v
  } catch {
    return false
  }
}

/**
 * @param {Record<string, string | undefined>} env
 * @returns {Record<"a" | "b", string[]>} 틀린 값 · 운영에서 빠진 값이면 던진다(main이 종료 1)
 */
export function shopOriginsFromEnv(env) {
  const production = env.NODE_ENV === "production"
  /** @type {Record<"a" | "b", string[]>} */
  const out = { ...DEFAULT_SHOP_ORIGINS }
  for (const t of /** @type {const} */ (["a", "b"])) {
    const key = `SHOP_ORIGINS_${t.toUpperCase()}`
    const raw = env[key]
    if (raw === undefined) {
      if (production)
        throw new Error(`${key} 없음 — 운영에서는 쇼핑몰 출처가 있어야 뜬다`)
      continue
    }
    const list = raw.split(/\s+/).filter(Boolean)
    const bad = list.filter((v) => !isOrigin(v))
    if (!list.length || bad.length)
      throw new Error(
        `${key} 값이 출처 목록이 아님: ${bad.join(" ") || "(빈 값)"}`,
      )
    out[t] = list
  }
  return out
}
