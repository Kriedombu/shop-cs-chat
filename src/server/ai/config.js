// AI 모드 판정(docs/spec/api.md 「답변 후보」 · README 「AI 모드」 · N38 · 결정 D-038)
//   AI_MODE 없음 → 모의 · AI_MODE=live → 실제 호출(서버 키 ANTHROPIC_API_KEY — 없으면 요청마다 503 ai_unavailable)
//   공개 배포는 늘 모의(원문 2장 5번) — 운영(NODE_ENV=production)에서 live면 던진다 → main.js가 뜨지 않고 종료 1(실수를 몰래 모의로 숨기지 않음)
//   키 값은 이 설정 객체 안에만 — 로그 · 응답 · 오류 글에 싣지 않는다
//   AI_TIMEOUT_MS(시험 손잡이 — 운영이 아닐 때만): 모델 호출 시간 한도(기본 30초)

/** 모델 호출 시간 한도(README 「AI 모드」 — 한 번 30초) */
export const AI_TIMEOUT_MS = 30_000

/**
 * @typedef {{ mode: "mock" } | { mode: "live", apiKey: string | null, baseURL?: string, timeoutMs: number }} AiConfig
 */

/** @type {AiConfig} */
export const MOCK = Object.freeze({ mode: "mock" })

/**
 * @param {Record<string, string | undefined>} env
 * @returns {AiConfig}
 */
export function aiFromEnv(env) {
  const raw = env.AI_MODE
  if (raw === undefined || raw === "") return MOCK
  if (raw !== "live")
    throw new Error(`AI_MODE 값을 모름: ${raw} — 없음(모의) 또는 live`)
  if (env.NODE_ENV === "production")
    throw new Error(
      "운영에서 AI_MODE=live — 공개 배포는 늘 모의(원문 2장 5번)라 뜨지 않는다",
    )
  let timeoutMs = AI_TIMEOUT_MS
  if (env.AI_TIMEOUT_MS !== undefined) {
    timeoutMs = Number(env.AI_TIMEOUT_MS)
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1)
      throw new Error(`AI_TIMEOUT_MS 값이 틀림: ${env.AI_TIMEOUT_MS}`)
  }
  return {
    mode: "live",
    apiKey: env.ANTHROPIC_API_KEY ? env.ANTHROPIC_API_KEY : null,
    // 시험의 가짜 모델 서버(api.md 시험 손잡이 · N42) — 없으면 SDK 기본 주소
    ...(env.ANTHROPIC_BASE_URL ? { baseURL: env.ANTHROPIC_BASE_URL } : {}),
    timeoutMs,
  }
}
