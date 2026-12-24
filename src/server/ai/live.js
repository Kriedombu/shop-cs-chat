// 실제 모델 호출 — @anthropic-ai/sdk는 이 파일에서만 부른다(정적 검사: test/unit/ai-boundary.test.mjs · README N38)
//   SDK는 실제 모드일 때 처음 부를 때만 동적으로 불러온다 — 모의 모드(공개 배포)에서는 모듈이 메모리에 올라오지도 않는다
//   설정(결정 D-038 A1 · A3 · 잰 값 3-0): 모델 claude-opus-5-5 · effort low · 구조화된 출력(JSON 스키마) · 거절 때 서버 쪽 대체 모델(fallbacks "default")
//   시간 한도 config.timeoutMs · SDK 재시도 0(기본 재시도면 500에 세 번 닿음 — 한 번 누름 = 한 번 호출)
//   거절(stop_reason refusal) · 잘림(max_tokens)은 SDK가 200 성공으로 준다 → 여기서 stop_reason을 보고 실패로 바꾼다

/** 모델(공식 문서 Claude API 스킬 모델 표 2026-11-03 — 기본 모델 · 데모 A와 같음) */
export const MODEL = "claude-opus-5-5"
export const EFFORT = /** @type {const} */ ("low")
/** 거절 때 서버 쪽 대체 모델의 beta 머리글(공식 문서 — 이 모델에 기본으로 켬) */
export const FALLBACK_BETA = "server-side-fallback-2026-07-01"
/** 답 셋 · 짧은 글이지만 생각(적응형)에도 쓰므로 넉넉히 — 잘리면 truncated로 실패 */
const MAX_TOKENS = 16_000

/**
 * 실패 까닭(api.md 「답변 후보」 실패 표 · suggestion_run.error_type)
 * @typedef {"no_key" | "auth" | "timeout" | "rate_limit" | "overloaded" | "server" | "connection" | "refusal" | "truncated" | "shape"} AiErrorType
 */

export class AiError extends Error {
  /** @param {AiErrorType} type */
  constructor(type) {
    super(type)
    this.type = type
  }
}

/** @type {Promise<typeof import("@anthropic-ai/sdk")> | null} */
let sdk = null
const loadSdk = () => (sdk ??= import("@anthropic-ai/sdk"))

/**
 * SDK 오류 → 까닭. 하위 클래스를 먼저 본다(시간 넘김은 연결 오류의 하위 · 과부하는 5xx의 하위 — 잰 값 3-0)
 * @param {unknown} e
 * @param {typeof import("@anthropic-ai/sdk").default} A
 * @returns {AiErrorType}
 */
export function classify(e, A) {
  if (e instanceof A.APIConnectionTimeoutError) return "timeout"
  if (
    e instanceof A.AuthenticationError ||
    e instanceof A.PermissionDeniedError
  )
    return "auth"
  if (e instanceof A.RateLimitError) return "rate_limit"
  if (e instanceof A.OverloadedError) return "overloaded"
  if (e instanceof A.APIConnectionError) return "connection"
  // 5xx와 그 밖 API 오류(400 등 — 이 서버가 보낸 요청이 틀린 경우도 화면에는 「후보를 만들지 못했습니다」)
  return "server"
}

/**
 * 모델 하나 — 호출마다 같은 클라이언트
 * @param {{ apiKey: string, baseURL?: string, timeoutMs: number }} o
 */
export function createLiveModel({ apiKey, baseURL, timeoutMs }) {
  /** @type {import("@anthropic-ai/sdk").default | null} */
  let client = null
  return {
    /**
     * @param {{ system: string, user: string, schema: Record<string, unknown> }} req
     * @returns {Promise<{ value: unknown, model: string, usage: { input: number, output: number } }>} 구조화된 출력을 푼 값(꼴 검사는 부르는 쪽) · 답한 모델(대체 모델이면 그 이름) · 토큰 수(실행기 요약 — 비용)
     */
    async generate({ system, user, schema }) {
      const { default: A } = await loadSdk()
      client ??= new A({
        apiKey,
        ...(baseURL ? { baseURL } : {}),
        timeout: timeoutMs,
        maxRetries: 0,
      })
      let r
      try {
        r = await client.beta.messages.create({
          model: MODEL,
          max_tokens: MAX_TOKENS,
          betas: [FALLBACK_BETA],
          fallbacks: "default",
          output_config: {
            effort: EFFORT,
            format: { type: "json_schema", schema },
          },
          system,
          messages: [{ role: "user", content: user }],
        })
      } catch (e) {
        throw new AiError(classify(e, A))
      }
      if (r.stop_reason === "refusal") throw new AiError("refusal")
      if (r.stop_reason === "max_tokens") throw new AiError("truncated")
      const text = r.content
        .flatMap((b) => (b.type === "text" ? [b.text] : []))
        .join("")
      /** @type {unknown} */
      let value
      try {
        value = JSON.parse(text)
      } catch {
        throw new AiError("shape")
      }
      return {
        value,
        model: r.model,
        usage: {
          input: r.usage?.input_tokens ?? 0,
          output: r.usage?.output_tokens ?? 0,
        },
      }
    },
  }
}
