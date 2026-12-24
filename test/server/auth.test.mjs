// 상담원 로그인 · 로그아웃 · 세션(REQ-02 · api.md 「상담원 로그인」 · 결정 D-009) — 앱을 이 프로세스에 띄워 실제 HTTP로
// T-20(서버가 다시 뜸)만 실제 서버 프로세스로(포트 4326 — 결정 D-010)
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { COPY } from "../../src/copy.js"
import { SESSION_MAX_AGE } from "../../src/server/gate.js"
import { sha256 } from "../../src/server/ids.js"
import { LOGIN_LIMIT } from "../../src/server/auth.js"
import { cookieFrom, count, startApp, tokenOf } from "../helpers/app.mjs"
import { startServer } from "../helpers/server.mjs"

describe("상담원 세션", () => {
  it("T-10 로그인: __Host-sid 속성 다섯 · DB에는 해시만 · 응답에 토큰 · 해시 없음", async () => {
    const app = await startApp()
    const r = await app.post("/api/session", { account: "agent-a" })
    assert.equal(r.status, 200)
    const set = r.headers.get("set-cookie") ?? ""
    for (const part of [
      "HttpOnly",
      "Secure",
      "SameSite=Lax",
      "Path=/",
      `Max-Age=${SESSION_MAX_AGE}`,
    ])
      assert.ok(set.split("; ").includes(part), `쿠키 속성 ${part}: ${set}`)
    assert.match(set, /^__Host-sid=[A-Za-z0-9_-]{43};/)
    const body = await r.json()
    assert.deepEqual(body, {
      agent: { name: "한지민" },
      tenant: { name: COPY.tenants.a },
    })
    const token = tokenOf(cookieFrom(r))
    const rows = /** @type {any[]} */ (
      app.db().prepare("SELECT * FROM agent_session").all()
    )
    assert.equal(rows.length, 1)
    assert.equal(rows[0].token_hash, sha256(token))
    assert.ok(
      !JSON.stringify(rows).includes(token),
      "토큰 원문이 DB에 남지 않음",
    )
    assert.ok(!JSON.stringify(body).includes(token))
  })

  it("T-11 로그인할 때마다 새 토큰 — 로그인 전 쿠키를 들고 와도 이어 쓰지 않음", async () => {
    const app = await startApp()
    const first = await app.login("agent-a")
    // 살아 있는 세션 쿠키를 들고 다시 로그인 → 새 토큰 · 들고 온 세션은 끝남
    const r = await app.post(
      "/api/session",
      { account: "agent-b" },
      { cookie: first },
    )
    const second = cookieFrom(r)
    assert.notEqual(tokenOf(second), tokenOf(first))
    assert.equal((await app.get("/api/session", { cookie: first })).status, 401)
    const now = await app.get("/api/session", { cookie: second })
    assert.equal((await now.json()).tenant.name, COPY.tenants.b)
    // 남이 심어 둔(서버가 모르는) 값을 들고 와도 그 값을 쓰지 않음
    const planted = "__Host-sid=" + "A".repeat(43)
    const third = cookieFrom(
      await app.post(
        "/api/session",
        { account: "agent-a" },
        { cookie: planted },
      ),
    )
    assert.notEqual(tokenOf(third), "A".repeat(43))
    assert.equal(
      (await app.get("/api/session", { cookie: planted })).status,
      401,
    )
  })

  it("T-12 로그아웃은 그 세션만 — 로그아웃한 쿠키 401 · 같은 계정의 다른 세션은 그대로", async () => {
    const app = await startApp()
    const one = await app.login("agent-a")
    const two = await app.login("agent-a")
    const out = await app.post("/api/session/logout", {}, { cookie: one })
    assert.equal(out.status, 204)
    assert.match(
      out.headers.get("set-cookie") ?? "",
      /^__Host-sid=;.*Max-Age=0/,
    )
    assert.equal((await app.get("/api/session", { cookie: one })).status, 401)
    assert.equal((await app.get("/api/session", { cookie: two })).status, 200)
    assert.equal(count(app.db(), "agent_session"), 1)
    // 끝난 세션으로 다시 로그아웃 → 401
    assert.equal(
      (await app.post("/api/session/logout", {}, { cookie: one })).status,
      401,
    )
  })

  it("T-13 세션 없는 요청 → 401(지금 세션 · 목록 · 상세 · 답장 · 상태 변경) — SSE 몫은 B5", async () => {
    const app = await startApp()
    const id = /** @type {any} */ (
      app.db().prepare("SELECT id FROM conversation LIMIT 1").get()
    ).id
    const asks = [
      app.get("/api/session"),
      app.get("/api/inbox/conversations"),
      app.get(`/api/inbox/conversations/${id}`),
      app.post(`/api/inbox/conversations/${id}/messages`, {
        body: "안녕하십니까",
        clientId: "c1",
      }),
      app.post(`/api/inbox/conversations/${id}/status`, { status: "done" }),
    ]
    for (const r of await Promise.all(asks)) {
      assert.equal(r.status, 401)
      assert.equal((await r.json()).error, "unauthenticated")
    }
    assert.equal(count(app.db(), "event"), 0)
  })

  it("T-13 만료된 세션(12시간 지남) → 401", async () => {
    let clock = Date.parse("2026-12-24T03:00:00.000Z")
    const app = await startApp({ now: () => clock })
    const c = await app.login("agent-a")
    clock += SESSION_MAX_AGE * 1000 - 1000
    assert.equal((await app.get("/api/session", { cookie: c })).status, 200)
    clock += 1000
    assert.equal((await app.get("/api/session", { cookie: c })).status, 401)
  })

  it("T-57 로그인 빈도 한도: 1분에 21번째 → 429 + Retry-After · 세션 0", async () => {
    let clock = Date.parse("2026-12-24T03:00:00.000Z")
    const app = await startApp({ now: () => clock })
    for (let i = 0; i < LOGIN_LIMIT; i++) await app.login("agent-a")
    const before = count(app.db(), "agent_session")
    const r = await app.post("/api/session", { account: "agent-a" })
    assert.equal(r.status, 429)
    assert.equal(r.headers.get("retry-after"), "60")
    const body = await r.json()
    assert.equal(body.error, "rate_limited")
    assert.equal(body.retryAfter, 60)
    assert.equal(r.headers.get("set-cookie"), null)
    assert.equal(count(app.db(), "agent_session"), before)
    // 1분 창이 지나면 다시 됨
    clock += 60_000
    assert.equal(
      (await app.post("/api/session", { account: "agent-a" })).status,
      200,
    )
  })

  it("T-58 로그인 입력 검사: 없는 계정 · 모르는 칸 · 빠진 칸 · 틀린 꼴 · 꼴이 틀린 JSON → 400 · 세션 0", async () => {
    const app = await startApp()
    /** @type {[unknown, string[]][]} */
    const cases = [
      [{ account: "agent-z" }, ["account"]],
      [{ account: "agent-a", tenant: "b" }, ["tenant"]],
      [{}, ["account"]],
      [{ account: 7 }, ["account"]],
      [["agent-a"], ["body"]],
    ]
    for (const [body, fields] of cases) {
      const r = await app.post("/api/session", body)
      assert.equal(r.status, 400, JSON.stringify(body))
      assert.deepEqual(await r.json(), {
        error: "invalid",
        message: "입력한 값을 확인해 주십시오.",
        fields,
      })
    }
    const broken = await app.post("/api/session", null, { raw: "{account" })
    assert.equal(broken.status, 400)
    assert.deepEqual((await broken.json()).fields, ["body"])
    assert.equal(count(app.db(), "agent_session"), 0)
  })

  it("T-20 서버가 다시 뜨면 세션이 사라짐 → 옛 쿠키 401", async () => {
    const env = { APP_ORIGIN: "http://127.0.0.1:4326" }
    const first = await startServer({ port: 4326, env })
    /** @type {string} */
    let cookie
    try {
      await first.waitEvent("boot.api_open")
      const r = await fetch(`${first.url}/api/session`, {
        method: "POST",
        headers: { origin: env.APP_ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({ account: "agent-a" }),
      })
      assert.equal(r.status, 200)
      cookie = cookieFrom(r)
      const ok = await fetch(`${first.url}/api/session`, {
        headers: { cookie },
      })
      assert.equal(ok.status, 200)
    } finally {
      await first.stop()
    }
    const second = await startServer({ port: 4326, env })
    try {
      await second.waitEvent("boot.api_open")
      const r = await fetch(`${second.url}/api/session`, {
        headers: { cookie },
      })
      assert.equal(r.status, 401)
      assert.equal((await r.json()).error, "unauthenticated")
    } finally {
      await second.stop()
    }
  })
})
