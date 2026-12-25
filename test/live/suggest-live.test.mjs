// T-86 실제 모드(사람 키) — 시드 대화 셋(배송 · 교환 · 환불 — 주제가 다른 것)에 한 번씩 실제 모델을 부른다(순서 B6 · 계획 3-E · 결정 D-038 A13)
//   사람이 `pnpm suggest:live`로만 돌린다 — 실행기(scripts/suggest-live.sh)가 키 파일을 `node --env-file`로 이 시험 프로세스에만 넘김
//   (세션 · 실행기는 키 파일을 읽지 않음 · test:server · test:e2e · gate에 들지 않는 폴더). 호출 셋 · 수 센트(추정)
//   셋 모두 mode live · partial false · 접근 셋이 서로 다른 글 · 응답 칸은 계약 표만 · 걸린 시간 · 토큰 수를 적고,
//   후보 글은 자세히 파일(SUGGEST_LIVE_OUT — 실행기가 요약에 붙임)에 — 접근이 정말 다른지는 사람이 읽고 판정
// 포트 4339(결정 D-010)
import assert from "node:assert/strict"
import { writeFileSync } from "node:fs"
import { after, before, describe, it } from "node:test"
import { COPY } from "../../src/copy.js"
import { topicOf } from "../../src/server/ai/mock.js"
import { startServer } from "../helpers/server.mjs"

const PORT = 4339
const TOPICS = /** @type {const} */ (["delivery", "exchange", "refund"])
const OUT = process.env.SUGGEST_LIVE_OUT ?? ""

/** @type {Awaited<ReturnType<typeof startServer>>} */
let s
let cookie = ""
before(async () => {
  // 값은 찍지 않음 — 있는지만
  assert.ok(
    process.env.ANTHROPIC_API_KEY,
    "키 파일에 ANTHROPIC_API_KEY 줄이 없음(실행기 SCS_AI_ENV가 가리키는 파일)",
  )
  s = await startServer({
    port: PORT,
    env: {
      APP_ORIGIN: `http://127.0.0.1:${PORT}`,
      AI_MODE: "live",
      ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
    },
  })
  await s.waitEvent("boot.api_open")
  const r = await call("POST", "/api/session", { account: "agent-a" })
  assert.equal(r.status, 200)
  cookie = String(r.headers.get("set-cookie")).split(";")[0]
})
after(async () => {
  await s?.stop()
})

/** @param {string} method @param {string} path @param {unknown} [body] */
const call = (method, path, body) =>
  fetch(`${s.url}${path}`, {
    method,
    headers: {
      origin: s.url,
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

/** 주제마다 첫 대화(목록 차례 — 마지막 메시지 시각 순이라 늘 같음) */
async function pickConversations() {
  /** @type {any[]} */
  const all = []
  let cursor = ""
  for (;;) {
    const j = await (
      await call(
        "GET",
        `/api/inbox/conversations${cursor ? `?cursor=${cursor}` : ""}`,
      )
    ).json()
    all.push(...j.items)
    if (!j.nextCursor) break
    cursor = j.nextCursor
  }
  /** @type {Map<string, { id: string, customer: string }>} */
  const picked = new Map()
  for (const c of all) {
    const d = await (
      await call("GET", `/api/inbox/conversations/${c.id}`)
    ).json()
    const t = topicOf({
      customer: c.customer,
      channel: c.channel,
      tenantName: "",
      messages: d.messages,
    })
    if (TOPICS.includes(/** @type {any} */ (t)) && !picked.has(t))
      picked.set(t, { id: c.id, customer: c.customer })
  }
  return picked
}

describe("T-86 실제 모드(사람 키)", () => {
  it("T-86 시드 대화 셋(배송 · 교환 · 환불)에 후보 셋 · 접근이 서로 다른 글 · 걸린 시간 · 토큰", async () => {
    const picked = await pickConversations()
    assert.deepEqual([...picked.keys()].sort(), [...TOPICS].sort())
    /** @type {string[]} */
    const report = []
    for (const topic of TOPICS) {
      const c = /** @type {{ id: string, customer: string }} */ (
        picked.get(topic)
      )
      const t0 = Date.now()
      const r = await call(
        "POST",
        `/api/inbox/conversations/${c.id}/suggestions`,
        {},
      )
      const ms = Date.now() - t0
      const raw = await r.text()
      assert.equal(r.status, 200, `${topic} ${raw.slice(0, 200)}`)
      const b = JSON.parse(raw)
      assert.deepEqual(Object.keys(b).sort(), [
        "items",
        "mode",
        "partial",
        "runId",
      ])
      for (const item of b.items)
        assert.deepEqual(Object.keys(item).sort(), [
          "approach",
          "body",
          "index",
        ])
      assert.equal(b.mode, "live")
      assert.equal(b.partial, false, topic)
      assert.deepEqual(
        b.items.map((/** @type {any} */ x) => x.approach),
        ["direct", "empathy", "clarify"],
      )
      assert.equal(
        new Set(b.items.map((/** @type {any} */ x) => x.body.trim())).size,
        3,
        `${topic} 같은 글`,
      )
      const done = /** @type {any} */ (
        s.lines.find(
          (l) => l.event === "suggest.done" && l.detail?.runId === b.runId,
        )?.detail
      )
      report.push(
        `## ${topic} · ${c.customer} · 걸린 시간 ${ms}ms(서버 ${done?.ms ?? "?"}ms) · 모델 ${done?.model ?? "?"} · 토큰 입력 ${done?.inputTokens ?? "?"} · 출력 ${done?.outputTokens ?? "?"}`,
        ...b.items.map(
          (/** @type {any} */ x) =>
            `- ${COPY.suggest.approaches[/** @type {"direct" | "empathy" | "clarify"} */ (x.approach)]}: ${x.body.replace(/\s+/g, " ")}`,
        ),
      )
    }
    if (OUT) writeFileSync(OUT, `${report.join("\n")}\n`)
  })
})
