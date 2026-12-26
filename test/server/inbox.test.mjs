// 상담원 인박스 API(REQ-03 · REQ-04 · REQ-05 · REQ-06 · api.md 「문의 목록」 – 「상태」) — 앱을 이 프로세스에 띄워 실제 HTTP로
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { MESSAGE_LIMIT, PAGE_SIZE } from "../../src/server/inbox.js"
import { newId } from "../../src/server/ids.js"
import { seed as realSeed } from "../../src/server/seed.js"
import { conversationOf, count, startApp } from "../helpers/app.mjs"

/** @param {import("node:sqlite").DatabaseSync} db @param {string} [conversationId] */
const eventsOf = (db, conversationId) =>
  /** @type {any[]} */ (
    conversationId
      ? db
          .prepare("SELECT * FROM event WHERE conversation_id = ? ORDER BY seq")
          .all(conversationId)
      : db.prepare("SELECT * FROM event ORDER BY seq").all()
  ).map((e) => ({ ...e, data: JSON.parse(e.data) }))

/** 바뀌면 안 되는 것의 지문 — 메시지 · 이벤트 수 · 대화 상태 @param {import("node:sqlite").DatabaseSync} db */
const fingerprint = (db) =>
  JSON.stringify({
    messages: count(db, "message"),
    events: count(db, "event"),
    conversations: db
      .prepare(
        "SELECT id, status, unread, last_message_at FROM conversation ORDER BY id",
      )
      .all(),
  })

/** 응답 JSON 안의 모든 칸 이름 @param {unknown} v @returns {string[]} */
const keysDeep = (v) =>
  Array.isArray(v)
    ? v.flatMap(keysDeep)
    : v && typeof v === "object"
      ? Object.entries(v).flatMap(([k, x]) => [k, ...keysDeep(x)])
      : []

const SUMMARY_KEYS = [
  "channel",
  "customer",
  "id",
  "labels",
  "lastMessageAt",
  "needsReview",
  "preview",
  "status",
  "tag",
  "unread",
]
const MESSAGE_KEYS = [
  "agentName",
  "author",
  "body",
  "createdAt",
  "id",
  "viaSuggestion",
]

describe("문의 목록", () => {
  it("T-21 세 채널 · 상태 · 마지막 글 최근 순 · 상태 · 채널 거르기", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const r = await app.get("/api/inbox/conversations", { cookie: c })
    assert.equal(r.status, 200)
    const { items, nextCursor } = await r.json()
    assert.equal(items.length, 12)
    assert.equal(nextCursor, null)
    assert.deepEqual(
      [...new Set(items.map((/** @type {any} */ i) => i.channel))].sort(),
      ["email", "store", "web"],
    )
    assert.deepEqual(
      [...new Set(items.map((/** @type {any} */ i) => i.status))].sort(),
      ["done", "in_progress", "waiting"],
    )
    const times = items.map((/** @type {any} */ i) => i.lastMessageAt)
    assert.deepEqual(times, [...times].sort().reverse())
    for (const i of items) assert.ok([...i.preview].length <= 40)
    for (const [k, v] of [
      ["status", "waiting"],
      ["channel", "email"],
    ]) {
      const f = await (
        await app.get(`/api/inbox/conversations?${k}=${v}`, { cookie: c })
      ).json()
      assert.ok(f.items.length > 0)
      for (const i of f.items) assert.equal(i[k], v)
    }
    const both = await (
      await app.get("/api/inbox/conversations?status=waiting&channel=web", {
        cookie: c,
      })
    ).json()
    for (const i of both.items)
      assert.deepEqual([i.status, i.channel], ["waiting", "web"])
  })

  it("T-21 다음 쪽(커서): 50개씩 · 빠짐 · 겹침 없음 · 끝은 null", async () => {
    const app = await startApp({
      seed: async (db) => {
        await realSeed(db)
        const put = db.prepare(
          `INSERT INTO conversation (id, tenant_id, channel, status, customer_label, visitor_id, external_id, subject, state_version, unread, tag, tag_state, created_at, last_message_at)
           VALUES (?, 'a', 'email', 'waiting', ?, NULL, ?, NULL, 1, 0, 'other', 'done', ?, ?)`,
        )
        // 같은 시각이 여럿이어도 (시각, ID)로 이어진다
        // 시드 안 — 뜰 때 채우기와 같은 한 트랜잭션(boot.js transaction · D-008)
        for (let i = 0; i < 120; i++) {
          const at = new Date(
            Date.parse("2026-12-20T00:00:00.000Z") + Math.floor(i / 3) * 1000,
          ).toISOString()
          put.run(newId("c"), `손님 ${i}`, newId("x"), at, at)
        }
      },
    })
    const c = await app.login("agent-a")
    /** @type {any[]} */
    const seen = []
    /** @type {string | null} */
    let cursor = null
    const sizes = []
    do {
      const q = cursor ? `?cursor=${cursor}` : ""
      const page = /** @type {any} */ (
        await (
          await app.get(`/api/inbox/conversations${q}`, { cookie: c })
        ).json()
      )
      sizes.push(page.items.length)
      seen.push(...page.items)
      cursor = page.nextCursor
    } while (cursor)
    assert.deepEqual(sizes, [PAGE_SIZE, PAGE_SIZE, 132 - 2 * PAGE_SIZE])
    assert.equal(new Set(seen.map((i) => i.id)).size, 132)
    const key = seen.map((i) => `${i.lastMessageAt} ${i.id}`)
    assert.deepEqual(key, [...key].sort().reverse())
  })

  it("T-21 모르는 값 · 모르는 칸 · 꼴이 틀린 커서 → 400", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    for (const [q, field] of [
      ["status=closed", "status"],
      ["channel=phone", "channel"],
      ["cursor=abc", "cursor"],
      // 태그는 B12부터 아는 칸 — 열 밖 값은 400
      ["tag=weather", "tag"],
      ["status=waiting&status=done", "status"],
    ]) {
      const r = await app.get(`/api/inbox/conversations?${q}`, { cookie: c })
      assert.equal(r.status, 400, q)
      assert.deepEqual((await r.json()).fields, [field])
    }
  })
})

describe("대화 상세 · 답장 · 상태", () => {
  it("T-22 상세: 메시지 시간 순 · 열면 안 읽은 수 0 + conversation.read 한 번", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const conv = conversationOf(app.db(), "a", "unread > 0")
    const r = await app.get(`/api/inbox/conversations/${conv.id}`, {
      cookie: c,
    })
    assert.equal(r.status, 200)
    const d = await r.json()
    assert.equal(d.unread, 0)
    const at = d.messages.map((/** @type {any} */ m) => m.createdAt)
    assert.deepEqual(at, [...at].sort())
    assert.ok(d.messages.length >= 1)
    assert.deepEqual(
      eventsOf(app.db(), conv.id).map((e) => [e.type, e.data]),
      [["conversation.read", { conversationId: conv.id }]],
    )
    // 다시 열면 바뀐 것이 없어 이벤트도 없음
    await app.get(`/api/inbox/conversations/${conv.id}`, { cookie: c })
    assert.equal(eventsOf(app.db(), conv.id).length, 1)
  })

  it("T-22 답장 → 메시지 하나 · 같은 clientId로 두 번 → 하나 · 대기면 처리 중 + 이벤트", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const conv = conversationOf(app.db(), "a", "status = 'waiting'")
    const before = count(app.db(), "message")
    const path = `/api/inbox/conversations/${conv.id}/messages`
    const send = () =>
      app.post(
        path,
        { body: "  확인해 보겠습니다.  ", clientId: "c-1", suggestion: null },
        { cookie: c },
      )
    const [a, b] = await Promise.all([send(), send()])
    const statuses = [a.status, b.status].sort()
    assert.deepEqual(statuses, [200, 201])
    const ma = (await a.json()).message
    const mb = (await b.json()).message
    assert.equal(ma.id, mb.id)
    assert.equal(ma.body, "확인해 보겠습니다.")
    assert.equal(ma.author, "agent")
    assert.equal(ma.agentName, "한지민")
    assert.equal(count(app.db(), "message"), before + 1)
    const row = conversationOf(app.db(), "a", `id = '${conv.id}'`)
    assert.equal(row.status, "in_progress")
    assert.equal(row.last_message_at, ma.createdAt)
    assert.deepEqual(
      eventsOf(app.db(), conv.id).map((e) => [e.type, e.scope]),
      [
        ["message.created", conv.channel === "web" ? "visitor" : "agent"],
        ["conversation.status", "agent"],
      ],
    )
    // 상세 끝에 새 글
    const d = await (
      await app.get(`/api/inbox/conversations/${conv.id}`, { cookie: c })
    ).json()
    assert.equal(d.messages.at(-1).id, ma.id)
  })

  it("T-58 답장 입력 검사: 빈 글 · 2,000자 넘음 · clientId 없음 · 답변 후보 값 · 모르는 칸 → 400 · 변경 0", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const conv = conversationOf(app.db(), "a")
    const path = `/api/inbox/conversations/${conv.id}/messages`
    const before = fingerprint(app.db())
    /** @type {[unknown, string[]][]} */
    const cases = [
      [{ body: "   ", clientId: "c" }, ["body"]],
      [{ body: "가".repeat(2001), clientId: "c" }, ["body"]],
      [{ body: "안녕하십니까" }, ["clientId"]],
      [{ body: "안녕하십니까", clientId: "c".repeat(65) }, ["clientId"]],
      [
        {
          body: "안녕하십니까",
          clientId: "c",
          suggestion: { runId: "x", index: 0, edited: false },
        },
        ["suggestion"],
      ],
      [{ body: "안녕하십니까", clientId: "c", tenant: "b" }, ["tenant"]],
    ]
    for (const [body, fields] of cases) {
      const r = await app.post(path, body, { cookie: c })
      assert.equal(r.status, 400, JSON.stringify(body).slice(0, 80))
      assert.deepEqual((await r.json()).fields, fields)
    }
    assert.equal(fingerprint(app.db()), before)
    // 2,000자 꼭 맞으면 됨
    const ok = await app.post(
      path,
      { body: "가".repeat(2000), clientId: "c-max" },
      { cookie: c },
    )
    assert.equal(ok.status, 201)
  })

  it("T-23 상태: 대기 → 처리 중 → 완료 → 대기 · 같은 상태는 변경 0 · 이벤트 0", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const conv = conversationOf(app.db(), "a", "status = 'waiting'")
    const path = `/api/inbox/conversations/${conv.id}/status`
    for (const status of ["in_progress", "done", "waiting"]) {
      const r = await app.post(path, { status }, { cookie: c })
      assert.equal(r.status, 200)
      assert.deepEqual(await r.json(), { changed: true, status })
    }
    const before = fingerprint(app.db())
    const same = await app.post(path, { status: "waiting" }, { cookie: c })
    assert.deepEqual(await same.json(), { changed: false })
    assert.equal(fingerprint(app.db()), before)
    assert.deepEqual(
      eventsOf(app.db(), conv.id).map((e) => e.data.status),
      ["in_progress", "done", "waiting"],
    )
    const bad = await app.post(path, { status: "closed" }, { cookie: c })
    assert.equal(bad.status, 400)
  })

  it("T-57 답장 빈도 한도: 세션마다 1분 31번째 → 429 · 변경 0", async () => {
    const clock = Date.parse("2026-12-24T03:00:00.000Z")
    const app = await startApp({ now: () => clock })
    const c = await app.login("agent-a")
    const conv = conversationOf(app.db(), "a")
    const path = `/api/inbox/conversations/${conv.id}/messages`
    for (let i = 0; i < MESSAGE_LIMIT; i++)
      assert.equal(
        (
          await app.post(
            path,
            { body: `답 ${i}`, clientId: `c${i}` },
            { cookie: c },
          )
        ).status,
        201,
      )
    const before = fingerprint(app.db())
    const r = await app.post(
      path,
      { body: "넘침", clientId: "cx" },
      { cookie: c },
    )
    assert.equal(r.status, 429)
    assert.ok(Number(r.headers.get("retry-after")) > 0)
    assert.equal(fingerprint(app.db()), before)
    // 다른 세션은 따로 센다
    const other = await app.login("agent-a")
    assert.equal(
      (
        await app.post(
          path,
          { body: "다른 세션", clientId: "cy" },
          { cookie: other },
        )
      ).status,
      201,
    )
  })
})

describe("고객사 가리기 · 출처 확인", () => {
  it("T-14 고객사 A 세션으로 B의 대화 읽기 · 답장 · 상태 → 404 · 변경 0 · 이벤트 0", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const theirs = conversationOf(app.db(), "b", "unread > 0")
    const before = fingerprint(app.db())
    const asks = [
      app.get(`/api/inbox/conversations/${theirs.id}`, { cookie: c }),
      app.post(
        `/api/inbox/conversations/${theirs.id}/messages`,
        { body: "남의 대화", clientId: "x" },
        { cookie: c },
      ),
      app.post(
        `/api/inbox/conversations/${theirs.id}/status`,
        { status: "done" },
        { cookie: c },
      ),
    ]
    for (const r of await Promise.all(asks)) {
      assert.equal(r.status, 404)
      assert.equal((await r.json()).error, "not_found")
    }
    assert.equal(fingerprint(app.db()), before)
    const list = await (
      await app.get("/api/inbox/conversations", { cookie: c })
    ).json()
    assert.ok(list.items.every((/** @type {any} */ i) => i.id !== theirs.id))
  })

  it("T-16 머리글 · 본문 · 주소에 고객사 값을 넣어도 B에 닿지 않음 — 머리글은 무시 · 본문 · 주소의 모르는 칸은 400", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const mine = conversationOf(app.db(), "a")
    const theirs = conversationOf(app.db(), "b")
    const headers = { "x-tenant-id": "b", "x-tenant": "b" }
    const list = await (
      await app.get("/api/inbox/conversations", { cookie: c, headers })
    ).json()
    const ids = new Set(list.items.map((/** @type {any} */ i) => i.id))
    assert.ok(ids.has(mine.id))
    assert.ok(!ids.has(theirs.id))
    const q = await app.get("/api/inbox/conversations?tenant=b", { cookie: c })
    assert.equal(q.status, 400)
    const before = fingerprint(app.db())
    const r = await app.post(
      `/api/inbox/conversations/${theirs.id}/status`,
      { status: "done", tenant: "b" },
      { cookie: c, headers },
    )
    assert.equal(r.status, 400)
    const r2 = await app.post(
      `/api/inbox/conversations/${theirs.id}/status`,
      { status: "done" },
      { cookie: c, headers },
    )
    assert.equal(r2.status, 404)
    assert.equal(fingerprint(app.db()), before)
  })

  it("T-17 T-18 T-19 다른 출처 · Origin 없음 · JSON 아닌 본문의 상태 변경 → 403 · 403 · 415 · 변경 0", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const conv = conversationOf(app.db(), "a", "status = 'waiting'")
    const before = fingerprint(app.db())
    const reply = `/api/inbox/conversations/${conv.id}/messages`
    const status = `/api/inbox/conversations/${conv.id}/status`
    const body = { body: "꾸민 요청", clientId: "evil" }
    /** @type {[string, unknown, Parameters<typeof app.post>[2], number, string][]} */
    const cases = [
      [
        reply,
        body,
        { cookie: c, origin: "http://evil.test" },
        403,
        "origin_rejected",
      ],
      [reply, body, { cookie: c, origin: null }, 403, "origin_rejected"],
      [reply, body, { cookie: c, origin: "null" }, 403, "origin_rejected"],
      [
        reply,
        null,
        {
          cookie: c,
          type: "application/x-www-form-urlencoded",
          raw: "body=x&clientId=y",
        },
        415,
        "json_only",
      ],
      [
        reply,
        null,
        { cookie: c, type: "text/plain", raw: JSON.stringify(body) },
        415,
        "json_only",
      ],
      [
        status,
        { status: "done" },
        { cookie: c, origin: "http://evil.test" },
        403,
        "origin_rejected",
      ],
      [
        status,
        { status: "done" },
        { cookie: c, origin: null },
        403,
        "origin_rejected",
      ],
      [
        status,
        null,
        { cookie: c, type: "multipart/form-data; boundary=x", raw: "--x--" },
        415,
        "json_only",
      ],
    ]
    for (const [path, b, opt, code, error] of cases) {
      const r = await app.post(path, b, opt)
      assert.equal(r.status, code, `${path} ${JSON.stringify(opt)}`)
      assert.equal((await r.json()).error, error)
    }
    assert.equal(fingerprint(app.db()), before)
  })
})

describe("응답 칸", () => {
  it("T-24 응답 칸이 계약 표(이 순서 칸)와 같음 · 토큰 · 해시 · 비밀 칸 없음 · 요청 ID", async () => {
    const app = await startApp()
    const login = await app.post(
      "/api/session",
      { account: "agent-a" },
      { headers: { "x-request-id": "req-abcdef12" } },
    )
    assert.equal(login.headers.get("x-request-id"), "req-abcdef12")
    const loginBody = await login.json()
    const c = (login.headers.get("set-cookie") ?? "").split(";")[0]
    const session = await (await app.get("/api/session", { cookie: c })).json()
    const list = await (
      await app.get("/api/inbox/conversations", { cookie: c })
    ).json()
    const conv = conversationOf(app.db(), "a", "status = 'waiting'")
    const detail = await (
      await app.get(`/api/inbox/conversations/${conv.id}`, { cookie: c })
    ).json()
    const reply = await (
      await app.post(
        `/api/inbox/conversations/${conv.id}/messages`,
        { body: "확인했습니다.", clientId: "k1" },
        { cookie: c },
      )
    ).json()
    const status = await (
      await app.post(
        `/api/inbox/conversations/${conv.id}/status`,
        { status: "done" },
        { cookie: c },
      )
    ).json()
    const err = await (
      await app.get("/api/inbox/conversations?x=1", { cookie: c })
    ).json()
    const sorted = (/** @type {object} */ o) => Object.keys(o).sort()
    // 로그인 응답은 이름만 · 지금 세션은 상담원 ID도(스트림에 실어 세션이 바뀐 것을 가림 — T-206 · api.md)
    for (const [s, agent] of /** @type {const} */ ([
      [loginBody, ["name"]],
      [session, ["id", "name"]],
    ])) {
      assert.deepEqual(sorted(s), ["agent", "tenant"])
      assert.deepEqual(sorted(s.agent), agent)
      assert.deepEqual(sorted(s.tenant), ["name"])
    }
    assert.deepEqual(sorted(list), ["items", "nextCursor"])
    for (const i of list.items) assert.deepEqual(sorted(i), SUMMARY_KEYS)
    assert.deepEqual(
      sorted(detail),
      [
        ...SUMMARY_KEYS,
        "messages",
        "order",
        "returns",
        "review",
        "webhookLog",
      ].sort(),
    )
    for (const m of detail.messages) assert.deepEqual(sorted(m), MESSAGE_KEYS)
    assert.deepEqual(sorted(reply), ["message"])
    assert.deepEqual(sorted(reply.message), MESSAGE_KEYS)
    assert.deepEqual(sorted(status), ["changed", "status"])
    assert.deepEqual(sorted(err), ["error", "fields", "message"])
    for (const body of [loginBody, session, list, detail, reply, status, err])
      for (const k of keysDeep(body))
        assert.doesNotMatch(
          k,
          /hash|token|secret|tenant_?id|agent_?id|client_?id/i,
          k,
        )
    // 처음 응답의 이벤트 · 세션 표 값이 응답에 새지 않음
    const raw = JSON.stringify([
      loginBody,
      session,
      list,
      detail,
      reply,
      status,
    ])
    const hash = /** @type {any} */ (
      app.db().prepare("SELECT token_hash FROM agent_session").get()
    ).token_hash
    assert.ok(!raw.includes(hash))
  })
})
