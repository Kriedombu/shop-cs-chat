// 가짜 모델 서버(api.md 시험 손잡이 `ANTHROPIC_BASE_URL` · README N42 · 결정 D-038 A6)
//   실제 모드 답변 후보 시험이 SDK의 실제 길(오류 클래스 · 시간 한도 · 응답 풀기)을 그대로 지나가게 한다 — 서버 안에서 결과를 꾸미지 않음
//   응답 꼴은 3-0에서 SDK 1.25.0에 붙여 잰 것(성공 200의 stop_reason으로 거절 · 잘림이 옴)
//   모드: ok · partial(empathy 빈 글) · same(셋이 같은 글) · badjson · refusal · truncated · hang(답하지 않고 붙잡음 — 시간 넘김은 클라이언트 한도가 만듦) · 401 · 403 · 429 · 500 · 529 · drop
//   hits = 받은 답변 후보 요청 수(공개 모드 실제 호출 0 · 재시도 0을 셈) · last = 마지막 요청(본문 · 머리글)
//   자동 분류 요청(구조화된 출력 스키마에 tag 칸 — B12)은 따로 받는다: tagMode · tagHits · tagLast(답변 후보 hits에 섞지 않음 — 실제 모드 서버는 새 문의마다 분류를 부름)
//     tagMode: ok(tagAnswer — 기본 exchange) · hold(releaseTags()까지 붙잡음 — 「분류하는 중」) · outside(열 밖 값) · refusal · 401 · 500 · hang
import { createServer } from "node:http"
import { after } from "node:test"

/** 열린 가짜 서버의 닫기 — 모듈 맨 위 after 하나로 파일 끝에 모두 닫음(server.mjs와 같은 꼴).
 *  부른 자리의 after에 걸면 before 갈고리 안에서 부를 때 그 갈고리가 끝나자마자 닫혀 연결 실패(ai_failed · 닿은 수 0)가 남(B6 화면 시험) */
/** @type {Set<() => Promise<unknown>>} */
const live = new Set()
after(async () => {
  for (const close of live) await close()
})

export const DRAFTS = Object.freeze({
  direct: "가짜 바로 답 글입니다.",
  empathy: "가짜 공감 먼저 글입니다.",
  clarify: "가짜 확인 질문 글입니다.",
})

/** @param {string} stop @param {string} text */
const message = (stop, text) => ({
  id: "msg_fake",
  type: "message",
  role: "assistant",
  model: "claude-opus-5-5",
  content: [{ type: "text", text }],
  stop_reason: stop,
  stop_sequence: null,
  stop_details:
    stop === "refusal"
      ? { type: "refusal", category: null, explanation: null }
      : null,
  usage: { input_tokens: 10, output_tokens: 5 },
})

/**
 * @typedef {"ok" | "partial" | "same" | "badjson" | "refusal" | "truncated" | "hang" | "401" | "403" | "429" | "500" | "529" | "drop"} FakeMode
 * @typedef {"ok" | "hold" | "outside" | "refusal" | "hang" | "401" | "500"} FakeTagMode
 */

export async function startFakeAnthropic() {
  const state = {
    /** @type {FakeMode} */
    mode: "ok",
    hits: 0,
    /** @type {FakeTagMode} */
    tagMode: "ok",
    tagAnswer: "exchange",
    tagHits: 0,
    /** @type {any} */
    tagLast: null,
    /** @type {{ path: string, headers: import("node:http").IncomingHttpHeaders, body: any } | null} */
    last: null,
  }
  /** 붙잡은 분류 응답(hold) @type {Array<() => void>} */
  const heldTags = []
  const server = createServer((req, res) => {
    let raw = ""
    req.on("data", (c) => (raw += c))
    req.on("end", () => {
      const body = JSON.parse(raw || "null")
      const json = (/** @type {number} */ code, /** @type {unknown} */ v) => {
        res.writeHead(code, { "content-type": "application/json" })
        res.end(JSON.stringify(v))
      }
      const err = (/** @type {number} */ code, /** @type {string} */ type) =>
        json(code, { type: "error", error: { type, message: type } })
      if (body?.output_config?.format?.schema?.properties?.tag) {
        state.tagHits++
        state.tagLast = body
        const tm = state.tagMode
        const ok = () =>
          json(
            200,
            message("end_turn", JSON.stringify({ tag: state.tagAnswer })),
          )
        if (tm === "ok") return ok()
        if (tm === "hold") return void heldTags.push(ok)
        if (tm === "outside")
          return json(200, message("end_turn", '{"tag": "weather"}'))
        if (tm === "refusal") return json(200, message("refusal", ""))
        if (tm === "hang") return
        return err(
          Number(tm),
          tm === "401" ? "authentication_error" : "api_error",
        )
      }
      state.hits++
      state.last = { path: String(req.url), headers: req.headers, body }
      const m = state.mode
      if (m === "ok")
        return json(200, message("end_turn", JSON.stringify(DRAFTS)))
      if (m === "partial")
        return json(
          200,
          message("end_turn", JSON.stringify({ ...DRAFTS, empathy: "   " })),
        )
      if (m === "same")
        return json(
          200,
          message(
            "end_turn",
            JSON.stringify({
              direct: DRAFTS.direct,
              empathy: DRAFTS.direct,
              clarify: DRAFTS.direct,
            }),
          ),
        )
      if (m === "badjson") return json(200, message("end_turn", "{not json"))
      if (m === "refusal") return json(200, message("refusal", ""))
      if (m === "truncated")
        return json(200, message("max_tokens", '{"direct": "가짜'))
      // 답하지 않음 — 닫을 때(closeAllConnections) 끊김
      if (m === "hang") return
      if (m === "drop") return void req.socket.destroy()
      const types = /** @type {Record<string, string>} */ ({
        401: "authentication_error",
        403: "permission_error",
        429: "rate_limit_error",
        500: "api_error",
        529: "overloaded_error",
      })
      return err(Number(m), types[m] ?? "api_error")
    })
  })
  await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)))
  const addr = /** @type {import("node:net").AddressInfo} */ (server.address())
  const close = () => {
    live.delete(close)
    if (!server.listening) return Promise.resolve()
    return new Promise((r) => {
      server.closeAllConnections()
      server.close(() => r(undefined))
    })
  }
  live.add(close)
  return {
    url: `http://127.0.0.1:${addr.port}`,
    state,
    /** @param {FakeMode} m */
    set: (m) => {
      state.mode = m
      state.hits = 0
    },
    /** 분류 모드 · 답(ok일 때 태그) @param {FakeTagMode} m @param {string} [answer] */
    setTag: (m, answer = "exchange") => {
      state.tagMode = m
      state.tagAnswer = answer
      state.tagHits = 0
    },
    /** 붙잡은 분류 응답을 모두 ok로 보냄 */
    releaseTags: () => {
      for (const send of heldTags.splice(0)) send()
    },
    close,
  }
}
