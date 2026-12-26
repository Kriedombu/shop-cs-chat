// T-86 실제 모드(사람 키) — 시드 대화 셋(배송 · 교환 · 환불 — 주제가 다른 것)에 한 번씩 실제 모델을 부른다(순서 B6 · 계획 3-E · 결정 D-038 A13)
//   사람이 `pnpm suggest:live`로만 돌린다 — 실행기(scripts/suggest-live.sh)가 키 파일을 `node --env-file`로 이 시험 프로세스에만 넘김
//   (세션 · 실행기는 키 파일을 읽지 않음 · test:server · test:e2e · gate에 들지 않는 폴더). 호출 셋 · 수 센트(추정)
//   셋 모두 mode live · partial false · 접근 셋이 서로 다른 글 · 응답 칸은 계약 표만 · 걸린 시간 · 토큰 수를 적고,
//   후보 글은 자세히 파일(SUGGEST_LIVE_OUT — 실행기가 요약에 붙임)에 — 접근이 정말 다른지는 사람이 읽고 판정
// T-209 실제 모드 자동 분류(순서 B12 · 결정 D-049 P10) — 원문 다섯 유형(취소 · 환불 · 반품 · 교환 · AS)의 새 문의 다섯에 분류 호출 하나씩
//   열 값 중 하나(실패 아님) · 걸린 시간 · 토큰을 적고, 기대 유형과 받은 태그를 자세히 파일에 — 맞는지는 사람이 읽고 판정. 호출 다섯 · 몇 센트(추정)
// 포트 4339(결정 D-010)
import assert from "node:assert/strict"
import { appendFileSync } from "node:fs"
import { after, before, describe, it } from "node:test"
import { COPY } from "../../src/copy.js"
import { topicOf } from "../../src/server/ai/mock.js"
import { TAGS } from "../../src/public/ui/tags.js"
import { startServer } from "../helpers/server.mjs"
import { until } from "../helpers/until.mjs"
import { visitorNew } from "../helpers/visitor.mjs"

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
      SCS_WIDGET_OPEN_LIMIT: "1000",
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
    if (OUT) appendFileSync(OUT, `${report.join("\n")}\n`)
  })
})

/** 원문 다섯 유형 — 기대 태그와 손님 첫 글(새 문의) */
const TAG_CASES = /** @type {const} */ ([
  [
    "cancel",
    "어제 주문한 거 아직 안 보내셨으면 주문 자체를 없던 걸로 해 주세요.",
  ],
  [
    "refund",
    "상품은 이미 돌려보냈는데 돈이 아직 안 들어왔어요. 언제 돌려받나요?",
  ],
  [
    "return",
    "받아 보니 생각과 달라서 그냥 돌려보내고 싶어요. 어떻게 보내면 되나요?",
  ],
  ["exchange", "신발이 작아서 한 치수 큰 걸로 바꿔 받고 싶어요."],
  ["repair", "산 지 석 달 된 의자 다리가 흔들려요. 고쳐 주실 수 있나요?"],
])

describe("T-209 실제 모드 자동 분류(사람 키)", () => {
  it("T-209 원문 다섯 유형의 새 문의 → 열 값 중 하나(실패 아님) · 걸린 시간 · 토큰 · 기대와 받은 값", async () => {
    /** @type {string[]} */
    const report = ["## 자동 분류(기대 → 받은 값)"]
    for (const [want, body] of TAG_CASES) {
      const t0 = Date.now()
      const { conversationId } = await visitorNew(s.url, body)
      const line = /** @type {any} */ (
        await until(
          () =>
            s.lines.find(
              (l) =>
                (l.event === "tag.done" || l.event === "tag.failed") &&
                l.conversationId === conversationId,
            ),
          { what: `${want} 분류 끝`, timeoutMs: 120000 },
        )
      )
      const ms = Date.now() - t0
      assert.equal(
        line.event,
        "tag.done",
        `${want} 분류 실패 ${line.errorType ?? ""}`,
      )
      const d = line.detail
      assert.ok(TAGS.includes(d.tag), `${want} 열 값 밖 ${d.tag}`)
      report.push(
        `- ${COPY.tags.names[want]} → ${COPY.tags.names[/** @type {import("../../src/public/ui/tags.js").Tag} */ (d.tag)]}${d.tag === want ? "" : " (다름 — 사람 판정)"} · 걸린 시간 ${ms}ms(서버 ${d.ms}ms) · 모델 ${d.model} · 토큰 입력 ${d.inputTokens} · 출력 ${d.outputTokens} · 「${body}」`,
      )
    }
    if (OUT) appendFileSync(OUT, `${report.join("\n")}\n`)
  })
})
