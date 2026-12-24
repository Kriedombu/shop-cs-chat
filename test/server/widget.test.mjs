// 위젯 API · 문서 · 스트림(REQ-03 · REQ-06 · REQ-09 – REQ-12 · api.md 「위젯 문서」 – 「되찾기」) — 앱을 이 프로세스에 띄워 실제 HTTP로
// 브라우저가 하는 확인(frame-ancestors로 막힘 · postMessage · 저장소)은 화면 시험(test/e2e/widget.test.mjs)이 본다
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { COPY } from "../../src/copy.js"
import { sha256 } from "../../src/server/ids.js"
import { DEFAULT_SHOP_ORIGINS } from "../../src/server/origins.js"
import {
  OPEN_LIMIT,
  RECOVER_COOKIE,
  RECOVER_LIMIT,
  TENANT_CONVERSATION_MAX,
  VISITOR_MESSAGE_LIMIT,
} from "../../src/server/widget.js"
import seedData from "../../src/server/seed-data.json" with { type: "json" }
import { count, startApp } from "../helpers/app.mjs"
import { until } from "../helpers/until.mjs"

const WA = seedData.widgets.a
const WB = seedData.widgets.b
const SHOP_A = DEFAULT_SHOP_ORIGINS.a[0]
const SHOP_B = DEFAULT_SHOP_ORIGINS.b[0]
const MESSAGE_KEYS = ["agentName", "author", "body", "createdAt", "id"]

/** @typedef {Awaited<ReturnType<typeof startApp>>} App */
/** @typedef {{ status: number, conversationId: string, token: string, cookie: string, body: any, res: Response }} Opened */

/** 바뀌면 안 되는 것의 지문 @param {import("node:sqlite").DatabaseSync} db */
const fingerprint = (db) =>
  JSON.stringify({
    messages: count(db, "message"),
    events: count(db, "event"),
    conversations: db
      .prepare(
        "SELECT id, status, unread, last_message_at FROM conversation ORDER BY id",
      )
      .all(),
    visitors: count(db, "visitor"),
    tokens: db
      .prepare(
        "SELECT token_hash, revoked_at FROM visitor_token ORDER BY token_hash",
      )
      .all(),
  })

/** Set-Cookie의 되찾기 쿠키 글(`__Host-scs_rv=<값>`) @param {Response} r */
function recoverCookieOf(r) {
  const set = r.headers.get("set-cookie") ?? ""
  const m = set.match(new RegExp(`${RECOVER_COOKIE}=([^;]*)`))
  return m ? `${RECOVER_COOKIE}=${m[1]}` : ""
}

/** 새 대화 @param {App} app @param {string} widget @param {{ body?: string, token?: string, clientId?: string }} [o] @returns {Promise<Opened>} */
async function open(app, widget, o = {}) {
  const res = await app.post(
    `/api/w/${widget}/conversations`,
    {
      body: o.body ?? "주문한 상품이 언제 오나요?",
      clientId: o.clientId ?? crypto.randomUUID(),
    },
    o.token ? { headers: { authorization: `Bearer ${o.token}` } } : {},
  )
  const body = await res.json()
  return {
    status: res.status,
    conversationId: body.conversationId,
    token: body.token,
    cookie: recoverCookieOf(res),
    body,
    res,
  }
}

/** 위젯 글 @param {App} app @param {string} token @param {string} conversationId @param {unknown} [body] */
const say = (app, token, conversationId, body) =>
  app.post(
    `/api/w/conversations/${conversationId}/messages`,
    body ?? { body: "하나 더 묻겠습니다", clientId: crypto.randomUUID() },
    { headers: { authorization: `Bearer ${token}` } },
  )

/** 되찾기 @param {App} app @param {string} widget @param {{ cookie?: string, origin?: string | null, header?: boolean }} [o] */
const recover = (app, widget, o = {}) =>
  app.post(
    `/api/w/${widget}/recover`,
    {},
    {
      ...(o.origin !== undefined ? { origin: o.origin } : {}),
      ...(o.cookie ? { cookie: o.cookie } : {}),
      headers: o.header === false ? {} : { "x-scs-recover": "1" },
    },
  )

/**
 * 위젯 스트림을 열고 받은 이벤트를 모은다 — close()로 끊음
 * @param {App} app @param {string} token
 */
async function stream(app, token) {
  const ac = new AbortController()
  const res = await fetch(`${app.base}/api/w/stream`, {
    headers: { authorization: `Bearer ${token}`, accept: "text/event-stream" },
    signal: ac.signal,
  })
  /** @type {{ id: string, type: string, data: any }[]} */
  const events = []
  let raw = ""
  if (res.ok && res.body) {
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
    ;(async () => {
      let buf = ""
      try {
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          raw += value
          buf += value
          for (let i = buf.indexOf("\n\n"); i >= 0; i = buf.indexOf("\n\n")) {
            const block = buf.slice(0, i)
            buf = buf.slice(i + 2)
            const e = { id: "", type: "", data: /** @type {any} */ (null) }
            for (const line of block.split("\n")) {
              if (line.startsWith("id: ")) e.id = line.slice(4)
              else if (line.startsWith("event: ")) e.type = line.slice(7)
              else if (line.startsWith("data: "))
                e.data = JSON.parse(line.slice(6))
            }
            if (e.type) events.push(e)
          }
        }
      } catch {
        // 끊음
      }
    })()
  }
  return { res, events, raw: () => raw, close: () => ac.abort() }
}

describe("위젯 문서 · 스크립트", () => {
  it("T-38 T-55 A 문서 뒤 B 문서 → 그 고객사의 frame-ancestors · no-store · no-referrer · nosniff · 허용 출처를 문서에", async () => {
    const app = await startApp()
    const a = await app.get(`/w/${WA}`)
    const b = await app.get(`/w/${WB}`)
    for (const [r, own, other] of /** @type {const} */ ([
      [a, SHOP_A, SHOP_B],
      [b, SHOP_B, SHOP_A],
    ])) {
      assert.equal(r.status, 200)
      const csp = r.headers.get("content-security-policy") ?? ""
      assert.match(csp, new RegExp(`frame-ancestors ${own}(;|$)`))
      assert.ok(!csp.includes(other), csp)
      assert.equal(r.headers.get("cache-control"), "no-store")
      assert.equal(r.headers.get("referrer-policy"), "no-referrer")
      assert.equal(r.headers.get("x-content-type-options"), "nosniff")
      const html = await r.text()
      assert.ok(html.includes(`data-origins="${own}"`), "허용 출처를 문서에")
      assert.ok(!html.includes(other))
      assert.ok(!/\{\{\w+\}\}/.test(html), "채우지 않은 자리")
      const name = COPY.tenants[own === SHOP_A ? "a" : "b"]
      assert.ok(html.includes(`data-tenant="${name}"`))
      assert.ok(html.includes(`<title>${name}</title>`))
    }
    assert.equal((await app.get("/w/w_nope0000")).status, 404)
  })

  it("T-55 embed.js — 공용 캐시 5분 · 접근 이름을 채움 · nosniff", async () => {
    const app = await startApp()
    const r = await app.get("/embed.js")
    assert.equal(r.status, 200)
    assert.equal(r.headers.get("cache-control"), "public, max-age=300")
    assert.match(r.headers.get("content-type") ?? "", /javascript/)
    assert.equal(r.headers.get("x-content-type-options"), "nosniff")
    const js = await r.text()
    assert.ok(!js.includes("{{title}}"), "채우지 않은 자리")
    assert.ok(
      js.includes(`frame.title = ${JSON.stringify(COPY.widget.frameTitle)}`),
      "접근 이름",
    )
    assert.ok(js.includes("allow-scripts allow-same-origin allow-forms"))
    assert.ok(!js.includes('"*"'), "받는 쪽 출처 *")
  })

  it("T-39 다른 출처의 사전 요청 · 요청 · 문서 → CORS 허용 머리글이 하나도 없음", async () => {
    const app = await startApp()
    /** @param {Response} r */
    const acao = (r) =>
      [...r.headers.keys()].filter((k) => k.startsWith("access-control-"))
    const pre = await fetch(`${app.base}/api/w/${WA}/conversations`, {
      method: "OPTIONS",
      headers: {
        origin: SHOP_A,
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type, authorization",
      },
    })
    assert.deepEqual(acao(pre), [])
    const post = await app.post(
      `/api/w/${WA}/conversations`,
      { body: "안녕하세요", clientId: "c1" },
      { origin: SHOP_A },
    )
    assert.equal(post.status, 403)
    assert.deepEqual(acao(post), [])
    for (const path of [`/w/${WA}`, "/embed.js", "/api/w/stream"])
      assert.deepEqual(
        acao(await app.get(path, { headers: { origin: SHOP_A } })),
        [],
        path,
      )
  })
})

describe("방문자 · 토큰", () => {
  it("T-40 T-43 Origin을 꾸민 요청 · 토큰 없음 → 새 대화 열기만 되고 기존 대화(시드 웹 채팅)에는 닿지 못함", async () => {
    const app = await startApp()
    const db = app.db()
    const seeded = /** @type {any} */ (
      db
        .prepare(
          "SELECT id FROM conversation WHERE tenant_id = 'a' AND channel = 'web' LIMIT 1",
        )
        .get()
    )
    const before = fingerprint(db)
    const noToken = await app.post(
      `/api/w/conversations/${seeded.id}/messages`,
      { body: "남의 대화에 씀", clientId: "x1" },
    )
    assert.equal(noToken.status, 401)
    assert.equal((await noToken.json()).error, "unauthenticated")
    const wrong = await say(app, "A".repeat(43), seeded.id)
    assert.equal(wrong.status, 401)
    assert.equal((await wrong.json()).error, "token_unknown")
    assert.equal((await app.get("/api/w/stream")).status, 401)
    assert.equal(fingerprint(db), before)
    // 새 대화는 늘 새 대화 — 시드 대화를 고를 칸이 없음
    const o = await open(app, WA)
    assert.equal(o.status, 201)
    assert.notEqual(o.conversationId, seeded.id)
  })

  it("T-41 고객사 사이: A 공개 식별자 + B 토큰 · B 토큰으로 A 대화 → 404 · 변경 0", async () => {
    const app = await startApp()
    const db = app.db()
    const a = await open(app, WA)
    const b = await open(app, WB)
    const before = fingerprint(db)
    const cross = await open(app, WA, { token: b.token })
    assert.equal(cross.status, 404)
    assert.equal(cross.body.error, "not_found")
    const write = await say(app, b.token, a.conversationId)
    assert.equal(write.status, 404)
    assert.equal(fingerprint(db), before)
  })

  it("T-42 같은 고객사 다른 방문자의 대화에 쓰기 → 404 · 변경 0 · 스트림은 자기 대화만", async () => {
    const app = await startApp()
    const db = app.db()
    const v1 = await open(app, WA, { body: "첫 방문자" })
    const v2 = await open(app, WA, { body: "둘째 방문자" })
    const before = fingerprint(db)
    assert.equal((await say(app, v1.token, v2.conversationId)).status, 404)
    assert.equal(fingerprint(db), before)
    const s = await stream(app, v1.token)
    try {
      const snap = await until(
        () => s.events.find((e) => e.type === "snapshot"),
        {
          what: "스냅샷",
        },
      )
      assert.equal(snap.data.conversation.id, v1.conversationId)
      assert.deepEqual(
        snap.data.conversation.messages.map((/** @type {any} */ m) => m.body),
        ["첫 방문자"],
      )
      // 둘째 방문자가 쓴 글 · 첫 방문자가 쓴 글 — 첫 방문자 스트림에는 자기 글만
      assert.equal((await say(app, v2.token, v2.conversationId)).status, 201)
      assert.equal(
        (
          await say(app, v1.token, v1.conversationId, {
            body: "내 글",
            clientId: "m1",
          })
        ).status,
        201,
      )
      await until(
        () => s.events.some((e) => e.data?.message?.body === "내 글"),
        {
          what: "내 글 이벤트",
        },
      )
      assert.ok(
        s.events.every(
          (e) =>
            e.type === "snapshot" ||
            e.data.conversationId === v1.conversationId,
        ),
        JSON.stringify(s.events),
      )
    } finally {
      s.close()
    }
  })

  it("T-45 README N28 같은 사람이 두 쇼핑몰에서 열면 토큰 · 방문자가 다름 · 같은 고객사 토큰을 들고 새 대화면 같은 방문자 · 모르는 토큰이면 새 방문자", async () => {
    const app = await startApp()
    const db = app.db()
    const a = await open(app, WA)
    const b = await open(app, WB)
    assert.notEqual(a.token, b.token)
    /** @param {string} id */
    const visitorOf = (id) =>
      /** @type {any} */ (
        db.prepare("SELECT visitor_id FROM conversation WHERE id = ?").get(id)
      ).visitor_id
    assert.notEqual(visitorOf(a.conversationId), visitorOf(b.conversationId))
    const again = await open(app, WA, { token: a.token })
    assert.equal(again.status, 201)
    assert.notEqual(again.conversationId, a.conversationId)
    assert.notEqual(again.token, a.token)
    assert.equal(visitorOf(again.conversationId), visitorOf(a.conversationId))
    assert.notEqual(again.cookie, a.cookie, "되찾기 값도 새로")
    const unknown = await open(app, WA, { token: "B".repeat(43) })
    assert.equal(unknown.status, 201)
    assert.notEqual(
      visitorOf(unknown.conversationId),
      visitorOf(a.conversationId),
    )
  })

  it("T-50 T-51 토큰: 32바이트 난수 · DB에는 SHA-256만 · 발급 응답 본문 밖(쿠키 · 다른 응답 · 스트림 · 로그 · 주소)에 없음", async () => {
    /** @type {string[]} */
    const logs = []
    const keep = (/** @type {any[]} */ ...a) => logs.push(JSON.stringify(a))
    const app = await startApp({ log: { info: keep, error: keep } })
    const db = app.db()
    const o = await open(app, WA)
    assert.match(o.token, /^[A-Za-z0-9_-]{43}$/)
    assert.equal(Buffer.from(o.token, "base64url").length, 32)
    const row = /** @type {any} */ (
      db
        .prepare("SELECT * FROM visitor_token WHERE conversation_id = ?")
        .get(o.conversationId)
    )
    assert.equal(row.token_hash, sha256(o.token))
    // 어느 표의 어느 칸에도 토큰 평문 · 되찾기 값 평문이 없음
    const recoverValue = o.cookie.slice(o.cookie.indexOf("=") + 1)
    assert.ok(recoverValue.length >= 43)
    const tables = /** @type {any[]} */ (
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()
    ).map((t) => t.name)
    for (const t of tables) {
      const dump = JSON.stringify(db.prepare(`SELECT * FROM ${t}`).all())
      assert.ok(!dump.includes(o.token), `${t}에 토큰`)
      assert.ok(!dump.includes(recoverValue), `${t}에 되찾기 값`)
    }
    const visitor = /** @type {any} */ (
      db
        .prepare("SELECT recover_hash FROM visitor WHERE id = ?")
        .get(row.visitor_id)
    )
    assert.equal(visitor.recover_hash, sha256(recoverValue))
    assert.ok(
      !o.res.headers.get("set-cookie")?.includes(o.token),
      "쿠키에 토큰",
    )

    const said = await say(app, o.token, o.conversationId)
    assert.ok(!JSON.stringify(await said.json()).includes(o.token))
    const s = await stream(app, o.token)
    try {
      await until(() => s.events.find((e) => e.type === "snapshot"), {
        what: "스냅샷",
      })
      assert.ok(!s.raw().includes(o.token), "스트림에 토큰")
    } finally {
      s.close()
    }
    const doc = await (await app.get(`/w/${WA}`)).text()
    assert.ok(!doc.includes(o.token))
    await until(() => logs.length >= 3, { what: "요청 로그" })
    const all = logs.join("\n")
    assert.ok(!all.includes(o.token), "로그에 토큰")
    assert.ok(!all.includes(recoverValue), "로그에 되찾기 값")
  })

  it("T-24 위젯 응답 칸이 계약 표와 같음 — 새 대화 · 글 · 되찾기 · 스냅샷 · 이벤트(viaSuggestion · 해시 없음)", async () => {
    const app = await startApp()
    const o = await open(app, WA)
    assert.deepEqual(Object.keys(o.body).sort(), [
      "conversationId",
      "message",
      "token",
    ])
    assert.deepEqual(Object.keys(o.body.message).sort(), MESSAGE_KEYS)
    assert.equal(o.body.message.author, "customer")
    assert.equal(o.body.message.agentName, null)
    assert.ok(!Number.isNaN(Date.parse(o.body.message.createdAt)), "시각 꼴")
    const said = await (await say(app, o.token, o.conversationId)).json()
    assert.deepEqual(Object.keys(said), ["message"])
    assert.deepEqual(Object.keys(said.message).sort(), MESSAGE_KEYS)
    assert.ok(!Number.isNaN(Date.parse(said.message.createdAt)), "시각 꼴")
    const r = await (await recover(app, WA, { cookie: o.cookie })).json()
    assert.deepEqual(Object.keys(r).sort(), ["conversationId", "token"])

    const agent = await app.login("agent-a")
    const s = await stream(app, r.token)
    try {
      const snap = await until(
        () => s.events.find((e) => e.type === "snapshot"),
        {
          what: "스냅샷",
        },
      )
      assert.deepEqual(Object.keys(snap.data).sort(), [
        "conversation",
        "generation",
      ])
      assert.deepEqual(Object.keys(snap.data.conversation).sort(), [
        "id",
        "messages",
      ])
      for (const m of snap.data.conversation.messages)
        assert.deepEqual(Object.keys(m).sort(), MESSAGE_KEYS)
      const reply = await app.post(
        `/api/inbox/conversations/${o.conversationId}/messages`,
        { body: "확인해 드리겠습니다", clientId: "a1" },
        { cookie: agent },
      )
      assert.equal(reply.status, 201)
      const ev = await until(
        () =>
          s.events.find(
            (e) =>
              e.type === "message.created" && e.data.message.author === "agent",
          ),
        { what: "상담원 답 이벤트" },
      )
      assert.deepEqual(Object.keys(ev.data).sort(), [
        "conversationId",
        "message",
      ])
      assert.deepEqual(Object.keys(ev.data.message).sort(), MESSAGE_KEYS)
      assert.equal(typeof ev.data.message.agentName, "string")
      // 상담원 쪽 이벤트(상태 바뀜 등)는 방문자에게 오지 않음
      assert.ok(
        s.events.every(
          (e) => e.type === "snapshot" || e.type === "message.created",
        ),
        JSON.stringify(s.events.map((e) => e.type)),
      )
    } finally {
      s.close()
    }
  })

  it("T-22 위젯 글: 같은 clientId 두 번 → 200 처음 것 · 메시지 하나 · 손님 글은 안 읽음 + 1 · 완료면 대기로", async () => {
    const app = await startApp()
    const db = app.db()
    const o = await open(app, WA)
    const body = { body: "같은 글", clientId: "same-1" }
    const first = await say(app, o.token, o.conversationId, body)
    const second = await say(app, o.token, o.conversationId, body)
    assert.equal(first.status, 201)
    assert.equal(second.status, 200)
    assert.deepEqual(
      (await second.json()).message,
      (await first.json()).message,
    )
    const conv = () =>
      /** @type {any} */ (
        db
          .prepare("SELECT * FROM conversation WHERE id = ?")
          .get(o.conversationId)
      )
    assert.equal(conv().unread, 2)
    const mine = /** @type {any} */ (
      db
        .prepare("SELECT COUNT(*) AS n FROM message WHERE conversation_id = ?")
        .get(o.conversationId)
    )
    assert.equal(mine.n, 2, "첫 글 + 같은 clientId 글 하나")
    db.prepare("UPDATE conversation SET status = 'done' WHERE id = ?").run(
      o.conversationId,
    )
    assert.equal((await say(app, o.token, o.conversationId)).status, 201)
    assert.equal(conv().status, "waiting")
    const ev = /** @type {any[]} */ (
      db
        .prepare(
          "SELECT type, scope FROM event WHERE conversation_id = ? ORDER BY seq",
        )
        .all(o.conversationId)
    )
    assert.deepEqual(
      { ...ev.at(-1) },
      { type: "conversation.status", scope: "agent" },
    )
  })
})

describe("되찾기", () => {
  it("T-53 서버 출처가 아닌 Origin · 전용 머리글 없음 → 403 · 쿠키 없음 · 다른 고객사 쿠키 → 404 · 변경 0", async () => {
    const app = await startApp()
    const db = app.db()
    const o = await open(app, WA)
    const before = fingerprint(db)
    for (const [r, status, error] of /** @type {const} */ ([
      [
        await recover(app, WA, { cookie: o.cookie, origin: SHOP_A }),
        403,
        "origin_rejected",
      ],
      [
        await recover(app, WA, { cookie: o.cookie, origin: null }),
        403,
        "origin_rejected",
      ],
      [
        await recover(app, WA, { cookie: o.cookie, header: false }),
        403,
        "origin_rejected",
      ],
      [await recover(app, WA), 404, "not_found"],
      [await recover(app, WB, { cookie: o.cookie }), 404, "not_found"],
      [
        await recover(app, WA, {
          cookie: `${RECOVER_COOKIE}=${"C".repeat(43)}`,
        }),
        404,
        "not_found",
      ],
    ])) {
      assert.equal(r.status, status)
      assert.equal((await r.json()).error, error)
    }
    assert.equal(fingerprint(db), before)
  })

  it("T-54 E36 되찾으면 새 토큰 · 옛 토큰 · 옛 쿠키는 못 씀 · 새 토큰은 그 방문자의 가장 최근 대화에만 · 7일 지난 토큰은 모름", async () => {
    let t = Date.parse("2026-12-24T09:00:00Z")
    const app = await startApp({ now: () => t })
    const first = await open(app, WA, { body: "앞 대화" })
    t += 60_000
    const latest = await open(app, WA, { body: "뒤 대화", token: first.token })
    const other = await open(app, WA, { body: "남의 대화" })
    const r = await recover(app, WA, { cookie: latest.cookie })
    assert.equal(r.status, 200)
    const got = await r.json()
    assert.equal(got.conversationId, latest.conversationId)
    assert.notEqual(got.token, latest.token)
    const newCookie = recoverCookieOf(r)
    assert.ok(newCookie && newCookie !== latest.cookie)
    // 옛 토큰(그 방문자의 것 모두) · 옛 쿠키
    for (const old of [first, latest]) {
      const said = await say(app, old.token, old.conversationId)
      assert.equal(said.status, 401)
      assert.equal((await said.json()).error, "token_unknown")
    }
    assert.equal(
      (await recover(app, WA, { cookie: latest.cookie })).status,
      404,
    )
    // 새 토큰은 그 대화에만
    assert.equal((await say(app, got.token, latest.conversationId)).status, 201)
    assert.equal((await say(app, got.token, first.conversationId)).status, 404)
    assert.equal((await say(app, got.token, other.conversationId)).status, 404)
    assert.equal((await recover(app, WA, { cookie: newCookie })).status, 200)
    // 7일 지나면 모르는 토큰(E36)
    const fresh = await open(app, WA)
    t += 7 * 24 * 3600 * 1000 + 1000
    const late = await say(app, fresh.token, fresh.conversationId)
    assert.equal(late.status, 401)
    assert.equal((await late.json()).error, "token_unknown")
  })
})

describe("빈도 · 입력", () => {
  it("T-57 E26 새 대화 · 되찾기 · 위젯 글 빈도 한도 → 429 + Retry-After · 변경 0 · 통은 따로", async () => {
    const app = await startApp()
    const db = app.db()
    /** @type {Opened[]} */
    const opened = []
    for (let i = 0; i < OPEN_LIMIT; i++) {
      const o = await open(app, WA)
      assert.equal(o.status, 201, `새 대화 ${i}`)
      opened.push(o)
    }
    let before = fingerprint(db)
    const over = await open(app, WB)
    assert.equal(over.status, 429)
    assert.equal(over.body.error, "rate_limited")
    assert.ok(Number(over.res.headers.get("retry-after")) >= 1)
    assert.equal(fingerprint(db), before)
    // 되찾기는 다른 통 — 새 대화가 다 써도 됨
    const last = /** @type {Opened} */ (opened.at(-1))
    let cookie = last.cookie
    for (let i = 0; i < RECOVER_LIMIT; i++) {
      const r = await recover(app, WA, { cookie })
      assert.equal(r.status, 200, `되찾기 ${i}`)
      cookie = recoverCookieOf(r)
    }
    before = fingerprint(db)
    const rOver = await recover(app, WA, { cookie })
    assert.equal(rOver.status, 429)
    assert.ok(Number(rOver.headers.get("retry-after")) >= 1)
    assert.equal(fingerprint(db), before)
    // 글은 토큰마다
    const o = opened[0]
    for (let i = 0; i < VISITOR_MESSAGE_LIMIT; i++)
      assert.equal(
        (await say(app, o.token, o.conversationId)).status,
        201,
        `글 ${i}`,
      )
    before = fingerprint(db)
    const mOver = await say(app, o.token, o.conversationId)
    assert.equal(mOver.status, 429)
    assert.ok(Number(mOver.headers.get("retry-after")) >= 1)
    assert.equal(fingerprint(db), before)
    assert.equal(
      (await say(app, opened[1].token, opened[1].conversationId)).status,
      201,
    )
  })

  it("T-57 E28 고객사 대화 수 상한 → 새 대화 429 tenant_full · 기존 대화 글은 그대로", async () => {
    const app = await startApp()
    const db = app.db()
    const o = await open(app, WA)
    const have = count(db, "conversation WHERE tenant_id = 'a'")
    const insert = db.prepare(
      `INSERT INTO conversation (id, tenant_id, channel, status, customer_label, visitor_id, external_id, subject, unread, created_at, last_message_at)
       VALUES (?, 'a', 'email', 'waiting', 'x', NULL, ?, NULL, 0, ?, ?)`,
    )
    const at = new Date().toISOString()
    for (let i = have; i < TENANT_CONVERSATION_MAX; i++)
      insert.run(`c_fill${i}`, `mail-${i}`, at, at)
    const before = fingerprint(db)
    const full = await open(app, WA)
    assert.equal(full.status, 429)
    assert.equal(full.body.error, "tenant_full")
    assert.equal(fingerprint(db), before)
    assert.equal((await say(app, o.token, o.conversationId)).status, 201)
    assert.equal((await open(app, WB)).status, 201, "다른 고객사는 그대로")
  })

  it("T-58 E27 빈 글 · 길이 넘침 · 모르는 칸 · 틀린 꼴 → 400 invalid · 변경 0", async () => {
    const app = await startApp()
    const db = app.db()
    const o = await open(app, WA)
    const before = fingerprint(db)
    const bad = [
      { body: "   ", clientId: "c" },
      { body: "가".repeat(2001), clientId: "c" },
      { body: "글", clientId: "c", tenantId: "b" },
      { body: 1, clientId: "c" },
      { body: "글" },
      { body: "글", clientId: "c".repeat(200) },
    ]
    for (const body of bad) {
      for (const r of [
        await app.post(`/api/w/${WA}/conversations`, body),
        await say(app, o.token, o.conversationId, body),
      ]) {
        assert.equal(r.status, 400, JSON.stringify(body).slice(0, 60))
        assert.equal((await r.json()).error, "invalid")
      }
    }
    const extra = await recover(app, WA, { cookie: o.cookie })
    assert.equal(extra.status, 200, "되찾기 빈 본문은 됨")
    const extraBody = await app.post(
      `/api/w/${WA}/recover`,
      { x: 1 },
      {
        cookie: o.cookie,
        headers: { "x-scs-recover": "1" },
      },
    )
    assert.equal(extraBody.status, 400)
    // 되찾기 성공 한 번(토큰 · 쿠키 바뀜)만 빼면 변경 0
    assert.equal(count(db, "message"), JSON.parse(before).messages)
    assert.equal(count(db, "event"), JSON.parse(before).events)
  })
})

describe("위젯 스트림 핵심(B4)", () => {
  it("T-30 스냅샷(기준 ID = 이벤트 기록 전체의 마지막 순번) 먼저 · 그 뒤 상담원 답이 실시간으로 · 같은 이벤트 한 번", async () => {
    const app = await startApp()
    const db = app.db()
    const o = await open(app, WA, { body: "첫 글" })
    const s = await stream(app, o.token)
    try {
      assert.equal(s.res.status, 200)
      assert.match(
        s.res.headers.get("content-type") ?? "",
        /^text\/event-stream/,
      )
      assert.equal(s.res.headers.get("cache-control"), "no-store")
      const snap = await until(() => s.events[0], { what: "첫 이벤트" })
      assert.equal(snap.type, "snapshot")
      const maxSeq = /** @type {any} */ (
        db.prepare("SELECT MAX(seq) AS s FROM event").get()
      ).s
      assert.equal(snap.id, `${snap.data.generation}-${maxSeq}`)
      assert.deepEqual(
        snap.data.conversation.messages.map((/** @type {any} */ m) => m.body),
        ["첫 글"],
      )
      const agent = await app.login("agent-a")
      await app.post(
        `/api/inbox/conversations/${o.conversationId}/messages`,
        { body: "답입니다", clientId: "r1" },
        { cookie: agent },
      )
      const ev = await until(
        () => s.events.find((e) => e.type === "message.created"),
        { what: "답 이벤트" },
      )
      const seq = Number(ev.id.slice(ev.id.lastIndexOf("-") + 1))
      assert.ok(seq > maxSeq)
      assert.equal(ev.data.message.body, "답입니다")
      assert.equal(s.events.filter((e) => e.id === ev.id).length, 1)
    } finally {
      s.close()
    }
  })
})
