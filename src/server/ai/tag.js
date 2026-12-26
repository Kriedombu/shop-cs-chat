// 자동 분류(docs/spec/api.md 「자동 분류」 · REQ-27 · 결정 D-049)
//   모드는 답변 후보와 같다(config.js): 모의 = 낱말 규칙(copy.js mockTag · P4 — 제목 먼저 · 다음 첫 글 · 앞 차례부터 처음 맞는 것 · 시각 · 난수 없음 → 같은 글이면 같은 태그 · T-132)
//   실제 = live.js 같은 모델 · 구조화된 출력(태그 값 열 enum · P5). 실패는 AiError로 던짐 — 부르는 쪽(tags.js)이 failed로 쓰고 모의로 바꾸지 않음(T-133)
//   모델에 보내는 것: 고객사 표시 이름 · 채널 · 제목 · 첫 손님 글(꺾쇠 틀 안 데이터) — 손님 표시 이름 · 주문 번호는 보내지 않음
import { readFileSync } from "node:fs"
import { COPY } from "../../copy.js"
import { TAGS } from "../../public/ui/tags.js"
import { AiError, createLiveModel } from "./live.js"
import { escape } from "./suggest.js"

/** 영문 낱말(AS · A/S)은 앞뒤가 영문자가 아닐 때만 맞음 — 한글 낱말은 들어 있으면 맞음 @param {string} text @param {string} w */
const hit = (text, w) =>
  /^[A-Za-z/]+$/.test(w)
    ? new RegExp(
        `(^|[^A-Za-z])${w.replace("/", "\\/")}([^A-Za-z]|$)`,
        "i",
      ).test(text)
    : text.includes(w)

/** @typedef {{ tenantName: string, channel: string, subject: string | null, body: string }} TagInput */

/** @param {TagInput} c @returns {import("../../public/ui/tags.js").Tag} */
export function mockTag(c) {
  // 제목이 용건을 가장 짧게 말함 — 제목에서 맞는 것이 없을 때만 첫 글(P4)
  for (const text of [c.subject ?? "", c.body])
    for (const r of COPY.mockTag)
      if (r.words.some((w) => hit(text, w)))
        return /** @type {import("../../public/ui/tags.js").Tag} */ (r.key)
  return "other"
}

export const TAG_PROMPT = readFileSync(
  new URL("./tag-prompt.txt", import.meta.url),
  "utf8",
)

/** 구조화된 출력 스키마 — 태그 하나(열 값 enum) */
export const TAG_SCHEMA = {
  type: "object",
  properties: { tag: { type: "string", enum: [...TAGS] } },
  required: ["tag"],
  additionalProperties: false,
}

/** 사용자 차례 글 @param {TagInput} c */
export function tagUserContent(c) {
  return [
    `<tenant>${escape(c.tenantName)}</tenant>`,
    `<channel>${c.channel}</channel>`,
    `<subject>${escape(c.subject ?? "")}</subject>`,
    `<message author="customer">${escape(c.body)}</message>`,
  ].join("\n")
}

/** 꼴 검사 — 열 값이 아니면 null @param {unknown} v @returns {import("../../public/ui/tags.js").Tag | null} */
export function checkTag(v) {
  if (!v || typeof v !== "object") return null
  const t = /** @type {Record<string, unknown>} */ (v).tag
  return typeof t === "string" &&
    /** @type {readonly string[]} */ (TAGS).includes(t)
    ? /** @type {import("../../public/ui/tags.js").Tag} */ (t)
    : null
}

/**
 * 모드에 맞는 분류 함수
 * @param {import("./config.js").AiConfig} config
 * @returns {(c: TagInput) => Promise<{ mode: "mock" | "live", tag: import("../../public/ui/tags.js").Tag, model?: string, usage?: { input: number, output: number } }>} 실패는 AiError로 던짐
 */
export function createTagger(config) {
  if (config.mode === "mock")
    return async (c) => ({ mode: "mock", tag: mockTag(c) })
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
      system: TAG_PROMPT,
      user: tagUserContent(c),
      schema: TAG_SCHEMA,
    })
    const tag = checkTag(out.value)
    if (!tag) throw new AiError("shape")
    return {
      mode: /** @type {const} */ ("live"),
      tag,
      model: out.model,
      usage: out.usage,
    }
  }
}
