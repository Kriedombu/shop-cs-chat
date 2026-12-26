// 답변 후보 만들기(docs/spec/api.md 「답변 후보」 · REQ-17 · 결정 D-038)
//   모드(config.js)에 따라 모의(mock.js) 또는 실제 호출(live.js) — 실제 모드 실패를 모의로 바꾸지 않는다(원문 2장 5번 · T-84)
//   모델에 보내는 것(README N41): 고정 지시문(system-prompt.txt) + 고객사 표시 이름 · 채널 + 최근 메시지 20개(글쓴이 · 글)
//     대화 글은 <message>로 감싸 데이터로 — 글 안의 꺾쇠는 글자 참조로 바꿔 감싼 틀을 깨지 못하게
//   꼴 검사(A2): 칸마다 앞뒤 공백을 뺀 글이 1 – 2,000자이고 앞 칸과 같지 않으면 통과 · 통과 0이면 shape 실패
import { readFileSync } from "node:fs"
import { BODY_MAX, chars } from "../inbox.js"
import { AiError, createLiveModel } from "./live.js"
import { mockDrafts } from "./mock.js"

/** 접근 순서 = 후보 번호(index 0 · 1 · 2 — 일부만 와도 번호는 접근을 따름) */
export const APPROACHES = /** @type {const} */ ([
  "direct",
  "empathy",
  "clarify",
])
/** 모델에 보내는 최근 메시지 수(api.md) */
export const RECENT = 20

export const SYSTEM_PROMPT = readFileSync(
  new URL("./system-prompt.txt", import.meta.url),
  "utf8",
)

/** 구조화된 출력 스키마 — 접근마다 칸 하나(A2) */
export const SCHEMA = {
  type: "object",
  properties: Object.fromEntries(
    APPROACHES.map((a) => [a, { type: "string" }]),
  ),
  required: [...APPROACHES],
  additionalProperties: false,
}

/** @typedef {import("./mock.js").ConvInput} ConvInput */
/** @typedef {{ index: number, approach: (typeof APPROACHES)[number], body: string }} Item */

/** 대화 글을 꺾쇠 틀 안에 데이터로 — 글 안의 꺾쇠는 글자 참조로(자동 분류 tag.js도 씀) */
export const escape = (/** @type {string} */ s) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")

/** 사용자 차례 글 @param {ConvInput} c */
export function userContent(c) {
  const msgs = c.messages
    .slice(-RECENT)
    .map((m) => `<message author="${m.author}">${escape(m.body)}</message>`)
    .join("\n")
  return [
    `<tenant>${escape(c.tenantName)}</tenant>`,
    `<channel>${c.channel}</channel>`,
    `<customer>${escape(c.customer)}</customer>`,
    `<conversation>\n${msgs}\n</conversation>`,
  ].join("\n")
}

/**
 * 꼴 검사 — 통과한 칸만 후보로
 * @param {unknown} v
 * @returns {Item[]}
 */
export function checkDrafts(v) {
  if (!v || typeof v !== "object") return []
  const o = /** @type {Record<string, unknown>} */ (v)
  /** @type {Item[]} */
  const items = []
  APPROACHES.forEach((approach, index) => {
    const raw = o[approach]
    if (typeof raw !== "string") return
    const body = raw.trim()
    if (chars(body) < 1 || chars(body) > BODY_MAX) return
    if (items.some((it) => it.body === body)) return
    items.push({ index, approach, body })
  })
  return items
}

/**
 * 모드에 맞는 후보 만들기 함수
 * @param {import("./config.js").AiConfig} config
 * @returns {(c: ConvInput) => Promise<{ mode: "mock" | "live", items: Item[], partial: boolean, model?: string, usage?: { input: number, output: number } }>} 실패는 AiError로 던짐 · 실제 호출이면 답한 모델 · 토큰 수
 */
export function createSuggester(config) {
  if (config.mode === "mock")
    return async (c) => ({
      mode: "mock",
      items: checkDrafts(mockDrafts(c)),
      partial: false,
    })
  const { apiKey } = config
  const model = apiKey
    ? createLiveModel({
        apiKey,
        timeoutMs: config.timeoutMs,
        ...(config.baseURL ? { baseURL: config.baseURL } : {}),
      })
    : null
  return async (c) => {
    if (!model) throw new AiError("no_key")
    const out = await model.generate({
      system: SYSTEM_PROMPT,
      user: userContent(c),
      schema: SCHEMA,
    })
    const items = checkDrafts(out.value)
    if (!items.length) throw new AiError("shape")
    return {
      mode: /** @type {const} */ ("live"),
      items,
      partial: items.length < APPROACHES.length,
      model: out.model,
      usage: out.usage,
    }
  }
}
