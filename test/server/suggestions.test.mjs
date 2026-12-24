// 답변 후보 API(api.md 「답변 후보」 · 「답장」 · REQ-17 · 결정 D-038 — 판정 표 S1 – S11 · R1 – R5 · M1 – M2)
//   실제 모드는 가짜 모델 서버(test/helpers/fake-anthropic.mjs)로 — SDK의 실제 길을 지나감 · 키는 실행마다 무작위
import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { describe, it } from "node:test"
import { SYSTEM_PROMPT } from "../../src/server/ai/suggest.js"
import { conversationOf, count, startApp } from "../helpers/app.mjs"
import { DRAFTS, startFakeAnthropic } from "../helpers/fake-anthropic.mjs"
import { startServer } from "../helpers/server.mjs"

const key = () => "test-" + randomBytes(16).toString("hex")

/** @param {string} url @param {{ timeoutMs?: number, apiKey?: string | null }} [o] @returns {import("../../src/server/ai/config.js").AiConfig} */
const live = (url, o = {}) => ({
  mode: "live",
  apiKey: o.apiKey === undefined ? key() : o.apiKey,
  baseURL: url,
  timeoutMs: o.timeoutMs ?? 5000,
})

/** @param {Awaited<ReturnType<typeof startApp>>} app @param {string} cookie @param {string} id */
const ask = (app, cookie, id) =>
  app.post(`/api/inbox/conversations/${id}/suggestions`, {}, { cookie })

/** @param {Awaited<ReturnType<typeof startApp>>} app @param {string} cookie @param {string} id @param {string} body @param {unknown} [suggestion] */
const send = (app, cookie, id, body, suggestion) =>
  app.post(
    `/api/inbox/conversations/${id}/messages`,
    {
      body,
      clientId: crypto.randomUUID(),
      ...(suggestion === undefined ? {} : { suggestion }),
    },
    { cookie },
  )

/** @param {import("node:sqlite").DatabaseSync} d @param {string} runId */
const runOf = (d, runId) =>
  /** @type {any} */ (
    d.prepare("SELECT * FROM suggestion_run WHERE id = ?").get(runId)
  )

describe("답변 후보 — 모의 모드", () => {
  it("T-83 모의: 접근 셋(바로 답 · 공감 먼저 · 확인 질문) · mode mock · 같은 대화면 같은 후보 · 받은 객체를 고쳐도 다음이 같음(C-026)", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const conv = conversationOf(app.db(), "a", "channel = 'store'")
    const r1 = await ask(app, c, conv.id)
    assert.equal(r1.status, 200)
    const b1 = await r1.json()
    assert.equal(b1.mode, "mock")
    assert.equal(b1.partial, false)
    assert.deepEqual(
      b1.items.map((/** @type {any} */ it) => [it.index, it.approach]),
      [
        [0, "direct"],
        [1, "empathy"],
        [2, "clarify"],
      ],
    )
    assert.equal(
      new Set(b1.items.map((/** @type {any} */ it) => it.body)).size,
      3,
    )
    // 손님 표시를 채움
    for (const it of b1.items) assert.ok(it.body.includes(conv.customer_label))
    b1.items[0].body = "바꿔 봄"
    const b2 = await (await ask(app, c, conv.id)).json()
    assert.notEqual(b2.runId, b1.runId)
    assert.deepEqual(
      b2.items.map((/** @type {any} */ it) => it.body),
      (await (await ask(app, c, conv.id)).json()).items.map(
        (/** @type {any} */ it) => it.body,
      ),
    )
    assert.notEqual(b2.items[0].body, "바꿔 봄")
    assert.equal(runOf(app.db(), b1.runId).mode, "mock")
    assert.equal(runOf(app.db(), b1.runId).result, "ok")
  })

  it("T-83 M2 공개 모드(서버 프로세스 · AI_MODE 없음): 가짜 모델 서버 주소를 줘도 닿은 수 0", async () => {
    const fake = await startFakeAnthropic()
    const s = await startServer({
      port: 4329,
      env: {
        APP_ORIGIN: "http://127.0.0.1:4329",
        ANTHROPIC_BASE_URL: fake.url,
        ANTHROPIC_API_KEY: key(),
      },
    })
    try {
      await s.waitEvent("boot.api_open")
      const listen = s.lines.find((l) => l.event === "boot.listen")
      assert.equal(/** @type {any} */ (listen).aiMode, "mock")
      const login = await fetch(`${s.url}/api/session`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: s.url },
        body: JSON.stringify({ account: "agent-a" }),
      })
      const cookie = String(login.headers.get("set-cookie")).split(";")[0]
      const list = await (
        await fetch(`${s.url}/api/inbox/conversations`, { headers: { cookie } })
      ).json()
      const r = await fetch(
        `${s.url}/api/inbox/conversations/${list.items[0].id}/suggestions`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: s.url,
            cookie,
          },
          body: "{}",
        },
      )
      assert.equal(r.status, 200)
      assert.equal((await r.json()).mode, "mock")
      assert.equal(fake.state.hits, 0)
      // 모의는 실제 호출 줄이 없음
      assert.equal(
        s.lines.some((l) => l.event === "suggest.done"),
        false,
      )
      // 로그에 키가 없음
      assert.equal(JSON.stringify(s.lines).includes("test-"), false)
    } finally {
      await s.stop()
    }
  })

  it("T-82 후보를 받기만 하면 아무것도 보내지 않음 — 메시지 0 · 이벤트 0", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const conv = conversationOf(app.db(), "a", "channel = 'store'")
    const m0 = count(app.db(), "message")
    const before = count(app.db(), "event")
    assert.equal((await ask(app, c, conv.id)).status, 200)
    assert.equal(count(app.db(), "message"), m0)
    assert.equal(count(app.db(), "event"), before)
  })

  it("T-57 상담원마다 1분 10번 넘음 → 429 + Retry-After · 기록 0", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const conv = conversationOf(app.db(), "a", "channel = 'store'")
    for (let i = 0; i < 10; i++)
      assert.equal((await ask(app, c, conv.id)).status, 200)
    const runs = count(app.db(), "suggestion_run")
    const r = await ask(app, c, conv.id)
    assert.equal(r.status, 429)
    assert.ok(Number(r.headers.get("retry-after")) > 0)
    assert.equal((await r.json()).error, "rate_limited")
    assert.equal(count(app.db(), "suggestion_run"), runs)
  })

  it("S11 다른 고객사 대화 404 · 없는 대화 404 · 세션 없음 401 · 본문에 칸이 있으면 400", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const theirs = conversationOf(app.db(), "b", "1")
    assert.equal((await ask(app, c, theirs.id)).status, 404)
    assert.equal((await ask(app, c, "c_none")).status, 404)
    const mine = conversationOf(app.db(), "a", "1")
    assert.equal(
      (await app.post(`/api/inbox/conversations/${mine.id}/suggestions`, {}))
        .status,
      401,
    )
    const bad = await app.post(
      `/api/inbox/conversations/${mine.id}/suggestions`,
      { prompt: "x" },
      { cookie: c },
    )
    assert.equal(bad.status, 400)
    assert.equal(count(app.db(), "suggestion_run"), 0)
  })
})

describe("답변 후보 — 실제 모드(가짜 모델 서버)", () => {
  it("T-81 셋 · mode live · 고른 후보를 그대로 보냄 as_is · 고쳐 보냄 edited(서버 판정) · 상세 · 스트림 칸에 같은 값", async () => {
    const fake = await startFakeAnthropic()
    const app = await startApp({ ai: live(fake.url) })
    const c = await app.login("agent-a")
    const conv = conversationOf(app.db(), "a", "channel = 'store'")
    const r = await ask(app, c, conv.id)
    assert.equal(r.status, 200)
    const b = await r.json()
    assert.equal(b.mode, "live")
    assert.equal(b.partial, false)
    assert.deepEqual(
      b.items.map((/** @type {any} */ it) => it.body),
      [DRAFTS.direct, DRAFTS.empathy, DRAFTS.clarify],
    )
    assert.equal(fake.state.hits, 1)
    assert.equal(runOf(app.db(), b.runId).result, "ok")
    // 그대로(앞뒤 공백만 다름) → as_is
    const s1 = await send(app, c, conv.id, `  ${DRAFTS.direct}\n`, {
      runId: b.runId,
      index: 0,
    })
    assert.equal(s1.status, 201)
    assert.equal((await s1.json()).message.viaSuggestion, "as_is")
    // 고침 → edited · 한 실행을 여러 번 써도 됨
    const s2 = await send(app, c, conv.id, `${DRAFTS.clarify} 고침`, {
      runId: b.runId,
      index: 2,
    })
    assert.equal(s2.status, 201)
    assert.equal((await s2.json()).message.viaSuggestion, "edited")
    // 후보 없이 → null
    const s3 = await send(app, c, conv.id, "직접 쓴 글", null)
    assert.equal((await s3.json()).message.viaSuggestion, null)
    const detail = await (
      await app.get(`/api/inbox/conversations/${conv.id}`, { cookie: c })
    ).json()
    const tail = detail.messages
      .slice(-3)
      .map((/** @type {any} */ m) => m.viaSuggestion)
    assert.deepEqual(tail, ["as_is", "edited", null])
    const rows = /** @type {any[]} */ (
      app
        .db()
        .prepare(
          "SELECT via_suggestion, suggestion_run_id FROM message WHERE conversation_id = ? AND via_suggestion IS NOT NULL ORDER BY created_at, id",
        )
        .all(conv.id)
    )
    assert.deepEqual(
      rows.map((x) => [x.via_suggestion, x.suggestion_run_id]),
      [
        ["as_is", b.runId],
        ["edited", b.runId],
      ],
    )
  })

  it("T-84 실패는 정한 갈래로 · 모의 후보로 바꾸지 않음 · 닿은 수 1(재시도 0) · 실패도 기록", async () => {
    const fake = await startFakeAnthropic()
    const app = await startApp({ ai: live(fake.url, { timeoutMs: 300 }) })
    const c = await app.login("agent-a")
    const conv = conversationOf(app.db(), "a", "channel = 'store'")
    /** @type {[import("../helpers/fake-anthropic.mjs").FakeMode, number, string, string][]} */
    const cases = [
      ["hang", 504, "ai_timeout", "timeout"],
      ["401", 503, "ai_unavailable", "auth"],
      ["403", 503, "ai_unavailable", "auth"],
      ["429", 502, "ai_failed", "rate_limit"],
      ["500", 502, "ai_failed", "server"],
      ["529", 502, "ai_failed", "overloaded"],
      ["drop", 502, "ai_failed", "connection"],
      ["refusal", 502, "ai_failed", "refusal"],
      ["truncated", 502, "ai_failed", "truncated"],
      ["badjson", 502, "ai_failed", "shape"],
    ]
    for (const [mode, status, error, type] of cases) {
      fake.set(mode)
      const runs0 = count(app.db(), "suggestion_run")
      const r = await ask(app, c, conv.id)
      assert.equal(r.status, status, mode)
      const body = await r.json()
      assert.equal(body.error, error, mode)
      assert.equal("items" in body, false, `${mode} — 모의 후보로 바꿈`)
      assert.equal(fake.state.hits, 1, `${mode} — 닿은 수`)
      assert.equal(count(app.db(), "suggestion_run"), runs0 + 1, mode)
      const run = /** @type {any} */ (
        app
          .db()
          .prepare(
            "SELECT result, error_type, mode FROM suggestion_run ORDER BY created_at DESC, rowid DESC",
          )
          .all()[0]
      )
      assert.deepEqual(
        [run.result, run.error_type, run.mode],
        ["failed", type, "live"],
        mode,
      )
    }
    assert.equal(count(app.db(), "suggestion"), 0)
  })

  it("T-84 실제 모드인데 키 없음 → 503 ai_unavailable · 호출 0 · 기록 no_key", async () => {
    const fake = await startFakeAnthropic()
    const app = await startApp({ ai: live(fake.url, { apiKey: null }) })
    const c = await app.login("agent-a")
    const conv = conversationOf(app.db(), "a", "channel = 'store'")
    const r = await ask(app, c, conv.id)
    assert.equal(r.status, 503)
    assert.equal((await r.json()).error, "ai_unavailable")
    assert.equal(fake.state.hits, 0)
    const run = /** @type {any} */ (
      app.db().prepare("SELECT result, error_type FROM suggestion_run").all()[0]
    )
    assert.deepEqual([run.result, run.error_type], ["failed", "no_key"])
  })

  it("E63 셋 중 일부만 꼴 검사 통과 → 온 것만 · partial true · 번호는 접근을 따름 · 기록 partial", async () => {
    const fake = await startFakeAnthropic()
    const app = await startApp({ ai: live(fake.url) })
    const c = await app.login("agent-a")
    const conv = conversationOf(app.db(), "a", "channel = 'store'")
    fake.set("partial")
    const b = await (await ask(app, c, conv.id)).json()
    assert.equal(b.partial, true)
    assert.deepEqual(
      b.items.map((/** @type {any} */ it) => [it.index, it.approach]),
      [
        [0, "direct"],
        [2, "clarify"],
      ],
    )
    assert.equal(runOf(app.db(), b.runId).result, "partial")
    fake.set("same")
    const b2 = await (await ask(app, c, conv.id)).json()
    assert.equal(b2.partial, true)
    assert.equal(b2.items.length, 1)
  })

  it("T-85 응답 칸 = 계약 표만 · 지시문 · 원본 응답 · 내부 값 없음 · 로그에 키 · 지시문 없음 · 모델에 보낸 것은 정한 값뿐", async () => {
    const fake = await startFakeAnthropic()
    /** @type {any[]} */
    const lines = []
    const cfg = live(fake.url)
    const app = await startApp({
      ai: cfg,
      log: { info: (...a) => lines.push(a), error: (...a) => lines.push(a) },
    })
    const c = await app.login("agent-a")
    const conv = conversationOf(app.db(), "a", "channel = 'store'")
    const raw = await (await ask(app, c, conv.id)).text()
    const b = JSON.parse(raw)
    assert.deepEqual(Object.keys(b).sort(), [
      "items",
      "mode",
      "partial",
      "runId",
    ])
    for (const it of b.items)
      assert.deepEqual(Object.keys(it).sort(), ["approach", "body", "index"])
    for (const leak of [
      SYSTEM_PROMPT.slice(0, 30),
      "msg_fake",
      "usage",
      "stop_reason",
      "claude-opus",
    ])
      assert.equal(raw.includes(leak), false, leak)
    // 성공 로그(실행기 요약 · 비용): 답한 모델 · 토큰 수 · 걸린 시간만 — 후보 글 · 대화 글은 없음
    const done = lines.find((l) => l[0] === "suggest.done")
    assert.ok(done, "suggest.done 줄")
    assert.equal(done[2].model, "claude-opus-5-5")
    assert.equal(done[2].inputTokens, 10)
    assert.equal(done[2].outputTokens, 5)
    assert.equal(typeof done[2].ms, "number")
    assert.equal(JSON.stringify(done).includes(DRAFTS.direct), false)
    // 실패 로그에도 키 · 지시문 없음
    fake.set("500")
    await ask(app, c, conv.id)
    const logged = JSON.stringify(lines)
    assert.equal(logged.includes(/** @type {any} */ (cfg).apiKey), false)
    assert.equal(logged.includes(SYSTEM_PROMPT.slice(0, 30)), false)
    // 모델에 보낸 요청: 정한 모델 · effort · 대체 모델 · 스키마 · 지시문 · 데이터로 감싼 대화
    const sent = /** @type {any} */ (fake.state.last).body
    assert.equal(sent.model, "claude-opus-5-5")
    assert.equal(sent.output_config.effort, "low")
    assert.equal(sent.output_config.format.type, "json_schema")
    assert.equal(sent.fallbacks, "default")
    assert.equal(sent.system, SYSTEM_PROMPT)
    assert.match(
      String(/** @type {any} */ (fake.state.last).headers["anthropic-beta"]),
      /server-side-fallback-2026-07-01/,
    )
    const user = sent.messages[0].content
    assert.match(user, /<conversation>[\s\S]*<message author="customer">/)
    assert.equal(user.includes(conv.id), false, "대화 ID 같은 내부 값")
  })
})

describe("답장 — 고른 후보 참조 검사(E66 · README N39)", () => {
  it("R3 다른 대화 · 다른 상담원 · 다른 고객사 실행 · 없는 번호 · 실패한 실행 → 400 invalid_suggestion · 변경 0", async () => {
    const fake = await startFakeAnthropic()
    const app = await startApp({ ai: live(fake.url) })
    const d = app.db()
    const ca = await app.login("agent-a")
    const cb = await app.login("agent-b")
    const conv = conversationOf(d, "a", "channel = 'store'")
    const other = conversationOf(d, "a", "channel = 'email'")
    const theirs = conversationOf(d, "b", "channel = 'store'")
    const mine = (await (await ask(app, ca, conv.id)).json()).runId
    const onOther = (await (await ask(app, ca, other.id)).json()).runId
    const bRun = (await (await ask(app, cb, theirs.id)).json()).runId
    fake.set("partial")
    const partialRun = (await (await ask(app, ca, conv.id)).json()).runId
    fake.set("500")
    await ask(app, ca, conv.id)
    const failedRun = /** @type {any} */ (
      d
        .prepare("SELECT id FROM suggestion_run WHERE result = 'failed'")
        .all()[0]
    ).id
    // 같은 고객사 다른 상담원의 실행 — 상담원 · 실행을 직접 넣음(모의 동료 시드는 뒤 순서)
    d.prepare(
      "INSERT INTO agent (id, tenant_id, account, name) VALUES ('ag_colleague', 'a', 'colleague-a', 'x')",
    ).run()
    d.prepare(
      "INSERT INTO suggestion_run (id, tenant_id, conversation_id, agent_id, mode, result, error_type, created_at) VALUES ('sr_colleague', 'a', ?, 'ag_colleague', 'live', 'ok', NULL, '2026-12-24T00:00:00.000Z')",
    ).run(conv.id)
    d.prepare(
      "INSERT INTO suggestion (run_id, idx, approach, body) VALUES ('sr_colleague', 0, 'direct', 'x')",
    ).run()
    // 기록이 꼬여 실패한 실행에 후보 줄이 있어도 받지 않음(결과 조건 — API로는 생기지 않는 상태)
    d.prepare(
      "INSERT INTO suggestion (run_id, idx, approach, body) VALUES (?, 0, 'direct', 'x')",
    ).run(failedRun)
    const m0 = count(d, "message")
    const before = count(d, "event")
    for (const [why, suggestion] of /** @type {const} */ ([
      ["다른 대화", { runId: onOther, index: 0 }],
      ["다른 상담원", { runId: "sr_colleague", index: 0 }],
      ["다른 고객사", { runId: bRun, index: 0 }],
      ["없는 번호(일부)", { runId: partialRun, index: 1 }],
      ["실패한 실행", { runId: failedRun, index: 0 }],
      ["없는 실행", { runId: "sr_none", index: 0 }],
    ])) {
      const r = await send(app, ca, conv.id, "글", suggestion)
      assert.equal(r.status, 400, why)
      assert.equal((await r.json()).error, "invalid_suggestion", why)
    }
    assert.equal(count(d, "message"), m0)
    assert.equal(count(d, "event"), before)
    // 바른 참조는 됨
    assert.equal(
      (await send(app, ca, conv.id, DRAFTS.direct, { runId: mine, index: 0 }))
        .status,
      201,
    )
  })

  it("R4 화면이 edited를 보냄 · 번호 꼴이 틀림 → 400 invalid(판정은 서버만) · R5 같은 clientId 다시 → 처음 것 200", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const conv = conversationOf(app.db(), "a", "channel = 'store'")
    const { runId } = await (await ask(app, c, conv.id)).json()
    for (const suggestion of [
      { runId, index: 0, edited: false },
      { runId, index: 3 },
      { runId, index: "0" },
      { runId: 1, index: 0 },
      [runId, 0],
    ]) {
      const r = await send(app, c, conv.id, "글", suggestion)
      assert.equal(r.status, 400, JSON.stringify(suggestion))
      assert.deepEqual((await r.json()).fields, ["suggestion"])
    }
    const clientId = crypto.randomUUID()
    const once = () =>
      app.post(
        `/api/inbox/conversations/${conv.id}/messages`,
        { body: "두 번 누름", clientId, suggestion: { runId, index: 1 } },
        { cookie: c },
      )
    const a = await once()
    const b = await once()
    assert.deepEqual([a.status, b.status], [201, 200])
    assert.equal((await a.json()).message.id, (await b.json()).message.id)
  })
})

describe("뜰 때 — 공개 배포는 늘 모의(README N38)", () => {
  it("M1 운영(NODE_ENV=production)에서 AI_MODE=live → 열지 않고 종료 코드 1", async () => {
    const s = await startServer({
      port: 4331,
      env: {
        NODE_ENV: "production",
        APP_ORIGIN: "http://127.0.0.1:4331",
        SHOP_ORIGINS_A: "http://shop-a.localhost:4311",
        SHOP_ORIGINS_B: "http://shop-b.localhost:4312",
        AI_MODE: "live",
        ANTHROPIC_API_KEY: key(),
      },
    })
    try {
      assert.equal(await s.waitExit(), 1)
      assert.ok(s.events().includes("boot.failed"))
      assert.equal(s.events().includes("boot.listen"), false)
      assert.equal(JSON.stringify(s.lines).includes("test-"), false)
    } finally {
      await s.stop()
    }
  })
})
