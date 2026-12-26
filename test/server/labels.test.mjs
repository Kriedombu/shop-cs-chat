// 대화 라벨 API(REQ-18 · api.md 「라벨」 · 결정 D-039) — 앱을 이 프로세스에 띄워 실제 HTTP로
//   시험은 자기가 만든 라벨 · 그 시험이 고른 대화만 센다(시험 위생 ⑨)
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { setEventInsertFault } from "../../src/server/events.js"
import {
  CONVERSATION_LABEL_MAX,
  LABEL_LIMIT,
  LABEL_MAX,
} from "../../src/server/labels.js"
import seedData from "../../src/server/seed-data.json" with { type: "json" }
import { conversationOf, count, startApp } from "../helpers/app.mjs"
import { openSse } from "../helpers/sse.mjs"
import { until } from "../helpers/until.mjs"

/** @typedef {Awaited<ReturnType<typeof startApp>>} App */

/** 시드 라벨 ID @param {App} app @param {"a" | "b"} t @param {string} name */
const labelId = (app, t, name) =>
  String(
    /** @type {any} */ (
      app
        .db()
        .prepare("SELECT id FROM label WHERE tenant_id = ? AND name = ?")
        .get(t, name)
    ).id,
  )

/** 대화에 달린 라벨 ID(단 차례) @param {App} app @param {string} id */
const labelsOn = (app, id) =>
  /** @type {any[]} */ (
    app
      .db()
      .prepare(
        "SELECT label_id FROM conversation_label WHERE conversation_id = ? ORDER BY created_at, rowid",
      )
      .all(id)
  ).map((r) => String(r.label_id))

/** 라벨이 하나도 없는 그 고객사 스토어 대화(시험 위생 ⑩ — 늘 같은 줄) @param {App} app @param {"a" | "b"} t */
const bareConversation = (app, t) =>
  String(
    conversationOf(
      app.db(),
      t,
      "channel = 'store' AND id NOT IN (SELECT conversation_id FROM conversation_label)",
    ).id,
  )

/** 바뀌면 안 되는 것의 지문 — 라벨 · 대화 라벨 · 이벤트 @param {App} app */
const fingerprint = (app) =>
  JSON.stringify({
    labels: app.db().prepare("SELECT * FROM label ORDER BY id").all(),
    on: app
      .db()
      .prepare(
        "SELECT * FROM conversation_label ORDER BY conversation_id, label_id",
      )
      .all(),
    events: count(app.db(), "event"),
  })

/** @param {App} app @param {string} cookie @param {unknown} body */
const create = (app, cookie, body) =>
  app.post("/api/inbox/labels", body, { cookie })
/** @param {App} app @param {string} cookie @param {string} id @param {unknown} body */
const change = (app, cookie, id, body) =>
  app.post(`/api/inbox/conversations/${id}/labels`, body, { cookie })

/** 이벤트 표의 그 종류 @param {App} app @param {string} type */
const eventsOf = (app, type) =>
  /** @type {any[]} */ (
    app
      .db()
      .prepare("SELECT * FROM event WHERE type = ? ORDER BY seq")
      .all(type)
  ).map((e) => ({ ...e, data: JSON.parse(e.data) }))

describe("라벨 만들기", () => {
  it("T-87 이름을 정리해 만듦(NFC · 앞뒤 · 안쪽 공백) · 201 · label.created 하나 · 목록에 개수 0", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    // 「한」을 자모로 나눈 글(NFD)도 NFC로 모음
    const r = await create(app, c, { name: "  한  정    손님 " })
    assert.equal(r.status, 201)
    const body = await r.json()
    assert.deepEqual(Object.keys(body).sort(), ["id", "name"])
    assert.equal(body.name, "한 정 손님")
    assert.match(body.id, /^l_[A-Za-z0-9_-]{10}$/)
    const ev = eventsOf(app, "label.created")
    assert.equal(ev.length, 1)
    assert.deepEqual(ev[0].data, body)
    assert.equal(ev[0].tenant_id, "a")
    assert.equal(ev[0].conversation_id, null)
    const list = await (
      await app.get("/api/inbox/labels", { cookie: c })
    ).json()
    assert.deepEqual(Object.keys(list), ["items"])
    // 만든 차례: 시드 넷 다음
    assert.deepEqual(
      list.items.map((/** @type {any} */ i) => i.name),
      [...seedData.labels.a, "한 정 손님"],
    )
    for (const i of list.items)
      assert.deepEqual(Object.keys(i).sort(), ["count", "id", "name"])
    assert.equal(list.items.at(-1).count, 0)
    const seeded = seedData.conversations.a.filter((x) =>
      (x.labels ?? []).includes("단골 손님"),
    ).length
    assert.equal(list.items[0].count, seeded)
  })

  it("T-87 이름 검사: 빈 글 · 공백만 · 21자 · 줄바꿈 · 제어 문자 · 글이 아님 · 모르는 칸 → 400 · 변경 0 · 20자는 됨", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const before = fingerprint(app)
    /** @type {[unknown, string[]][]} */
    const cases = [
      [{ name: "" }, ["name"]],
      [{ name: "   " }, ["name"]],
      [{ name: "가".repeat(21) }, ["name"]],
      [{ name: "줄\n바꿈" }, ["name"]],
      [{ name: "제어\u0007글자" }, ["name"]],
      [{ name: "탭\t글자" }, ["name"]],
      [{ name: 7 }, ["name"]],
      [{}, ["name"]],
      [{ name: "새 라벨", tenant: "b" }, ["tenant"]],
    ]
    for (const [body, fields] of cases) {
      const r = await create(app, c, body)
      assert.equal(r.status, 400, JSON.stringify(body))
      assert.deepEqual((await r.json()).fields, fields)
    }
    assert.equal(fingerprint(app), before)
    // 그림 글자(서로게이트 쌍)도 한 자로 셈
    const ok = await create(app, c, { name: "🎁".repeat(20) })
    assert.equal(ok.status, 201)
  })

  it("T-87 같은 이름(대소문자 · 공백만 다름) → 409 duplicate · 다른 고객사는 같은 이름 됨 · 30개 넘음 → 409 limit tenant · 변경 0", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    assert.equal((await create(app, c, { name: "VIP 손님" })).status, 201)
    let before = fingerprint(app)
    for (const name of ["vip 손님", " VIP   손님 ", "단골 손님"]) {
      const r = await create(app, c, { name })
      assert.equal(r.status, 409, name)
      const b = await r.json()
      assert.equal(b.error, "duplicate")
      assert.equal(typeof b.message, "string")
    }
    assert.equal(fingerprint(app), before)
    // 다른 고객사는 따로(시드 이름이 같아도 ID가 다름)
    const cb = await app.login("agent-b")
    assert.equal((await create(app, cb, { name: "VIP 손님" })).status, 201)
    // 고객사 A를 30개까지 채움(시드 4 + VIP 1 + 25)
    const have = Number(
      /** @type {any} */ (
        app
          .db()
          .prepare("SELECT COUNT(*) AS n FROM label WHERE tenant_id = 'a'")
          .get()
      ).n,
    )
    for (let i = have; i < LABEL_MAX; i++)
      assert.equal((await create(app, c, { name: `라벨 ${i}` })).status, 201)
    before = fingerprint(app)
    const r = await create(app, c, { name: "서른하나" })
    assert.equal(r.status, 409)
    const b = await r.json()
    assert.deepEqual([b.error, b.scope], ["limit", "tenant"])
    assert.equal(fingerprint(app), before)
  })
})

describe("대화 라벨 바꾸기", () => {
  it("T-87 달기 · 떼기: 바뀐 것만 이벤트 하나 · 단 차례 · 목록 · 상세 같음 · 바뀐 것 없음 → 변경 0 · 이벤트 0", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const id = bareConversation(app, "a")
    const vip = labelId(app, "a", "단골 손님")
    const re = labelId(app, "a", "재입고 요청")
    const r = await change(app, c, id, { add: [re, vip] })
    assert.equal(r.status, 200)
    const body = await r.json()
    assert.deepEqual(Object.keys(body).sort(), ["changed", "labels"])
    assert.equal(body.changed, true)
    assert.deepEqual(
      body.labels.map((/** @type {any} */ l) => l.name),
      ["재입고 요청", "단골 손님"],
    )
    for (const l of body.labels)
      assert.deepEqual(Object.keys(l).sort(), ["id", "name"])
    const ev = eventsOf(app, "conversation.labels")
    assert.equal(ev.length, 1)
    assert.deepEqual(ev[0].data, { conversationId: id, labels: body.labels })
    assert.equal(ev[0].scope, "agent")
    // 목록 · 상세에 같은 값
    const list = await (
      await app.get("/api/inbox/conversations", { cookie: c })
    ).json()
    const row = list.items.find((/** @type {any} */ i) => i.id === id)
    assert.deepEqual(row.labels, body.labels)
    const detail = await (
      await app.get(`/api/inbox/conversations/${id}`, { cookie: c })
    ).json()
    assert.deepEqual(detail.labels, body.labels)
    // 이미 단 것 더하기 · 없는 것 떼기 → 변경 0 · 이벤트 0
    const before = fingerprint(app)
    const same = await change(app, c, id, {
      add: [vip],
      remove: [labelId(app, "a", "파손 접수")],
    })
    assert.equal(same.status, 200)
    assert.deepEqual(await same.json(), { changed: false, labels: body.labels })
    assert.equal(fingerprint(app), before)
    // 떼기
    const off = await (await change(app, c, id, { remove: [re] })).json()
    assert.equal(off.changed, true)
    assert.deepEqual(
      off.labels.map((/** @type {any} */ l) => l.id),
      [vip],
    )
    assert.equal(eventsOf(app, "conversation.labels").length, 2)
  })

  it("T-87 대화마다 5개 — 6번째는 409 limit conversation · 변경 0 · 한 요청에 떼고 더하면 됨", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const id = bareConversation(app, "a")
    const ids = [...seedData.labels.a.map((n) => labelId(app, "a", n))]
    for (let i = ids.length; i < CONVERSATION_LABEL_MAX + 1; i++)
      ids.push((await (await create(app, c, { name: `더 ${i}` })).json()).id)
    assert.equal(
      (await change(app, c, id, { add: ids.slice(0, CONVERSATION_LABEL_MAX) }))
        .status,
      200,
    )
    const before = fingerprint(app)
    const r = await change(app, c, id, { add: [ids[CONVERSATION_LABEL_MAX]] })
    assert.equal(r.status, 409)
    const b = await r.json()
    assert.deepEqual([b.error, b.scope], ["limit", "conversation"])
    assert.equal(fingerprint(app), before)
    // 떼고 더하면 다섯 그대로
    const swap = await change(app, c, id, {
      add: [ids[CONVERSATION_LABEL_MAX]],
      remove: [ids[0]],
    })
    assert.equal(swap.status, 200)
    assert.equal(labelsOn(app, id).length, CONVERSATION_LABEL_MAX)
  })

  it("T-87 두 탭이 거의 함께 서로 다른 라벨을 바꿔도 둘 다 남음 — 바꿀 것만 받음(E85 · README N46)", async () => {
    const app = await startApp()
    const c1 = await app.login("agent-a")
    const c2 = await app.login("agent-a")
    const id = bareConversation(app, "a")
    const vip = labelId(app, "a", "단골 손님")
    const re = labelId(app, "a", "재입고 요청")
    const broken = labelId(app, "a", "파손 접수")
    assert.equal((await change(app, c1, id, { add: [re] })).status, 200)
    // 탭 1은 「단골」을 더하고, 아직 그 이벤트를 받지 못한 탭 2는 「재입고」를 떼고 「파손」을 더함 — 둘을 함께 보냄
    const [a, b] = await Promise.all([
      change(app, c1, id, { add: [vip] }),
      change(app, c2, id, { add: [broken], remove: [re] }),
    ])
    assert.deepEqual([a.status, b.status], [200, 200])
    assert.deepEqual(new Set(labelsOn(app, id)), new Set([vip, broken]))
    // 마지막 이벤트가 최종 상태(화면이 이벤트대로 그리면 서버와 같음)
    const last = eventsOf(app, "conversation.labels").at(-1)
    assert.deepEqual(
      new Set(last.data.labels.map((/** @type {any} */ l) => l.id)),
      new Set([vip, broken]),
    )
  })

  it("T-58 입력 검사: 둘 다 빔 · 두 칸에 같은 ID · 한 칸 안 겹침 · 꼴 틀린 ID · 31개 · 배열 아님 · 옛 본문 labelIds · 모르는 칸 → 400 · 변경 0", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const id = bareConversation(app, "a")
    const vip = labelId(app, "a", "단골 손님")
    const many = Array.from(
      { length: LABEL_MAX + 1 },
      (_, i) => `l_${String(i).padStart(10, "0")}`,
    )
    const before = fingerprint(app)
    /** @type {[unknown, string[]][]} */
    const cases = [
      [{}, ["add", "remove"]],
      [{ add: [], remove: [] }, ["add", "remove"]],
      [{ add: [vip], remove: [vip] }, ["add", "remove"]],
      [{ add: [vip, vip] }, ["add"]],
      [{ add: ["l_짧음"] }, ["add"]],
      [{ remove: [7] }, ["remove"]],
      [{ add: many }, ["add"]],
      [{ add: vip }, ["add"]],
      [{ labelIds: [vip] }, ["labelIds"]],
      [{ add: [vip], tenant: "b" }, ["tenant"]],
    ]
    for (const [body, fields] of cases) {
      const r = await change(app, c, id, body)
      assert.equal(r.status, 400, JSON.stringify(body).slice(0, 80))
      assert.deepEqual(
        (await r.json()).fields,
        fields,
        JSON.stringify(body).slice(0, 80),
      )
    }
    assert.equal(fingerprint(app), before)
  })

  it("T-14 다른 고객사 대화 · 다른 고객사 라벨이 섞임 · 없는 ID → 404 · 변경 0 · 이벤트 0", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const mine = bareConversation(app, "a")
    const theirs = bareConversation(app, "b")
    const vip = labelId(app, "a", "단골 손님")
    const bVip = labelId(app, "b", "단골 손님")
    const before = fingerprint(app)
    for (const [id, body] of /** @type {[string, unknown][]} */ ([
      [theirs, { add: [vip] }],
      [mine, { add: [vip, bVip] }],
      [mine, { remove: [bVip] }],
      [mine, { add: ["l_0000000000"] }],
      ["c_0000000000", { add: [vip] }],
    ])) {
      const r = await change(app, c, id, body)
      assert.equal(r.status, 404, JSON.stringify(body))
      assert.equal((await r.json()).error, "not_found")
    }
    assert.equal(fingerprint(app), before)
    // 목록 API에서도 남의 라벨은 404 · 꼴이 틀리면 400
    assert.equal(
      (await app.get(`/api/inbox/conversations?label=${bVip}`, { cookie: c }))
        .status,
      404,
    )
    assert.equal(
      (await app.get("/api/inbox/conversations?label=VIP", { cookie: c }))
        .status,
      400,
    )
    // DB도 막음 — 고객사가 다른 행은 트리거가 거절
    assert.throws(() =>
      app
        .db()
        .prepare(
          "INSERT INTO conversation_label (conversation_id, label_id, tenant_id, created_at) VALUES (?, ?, 'a', '2026-12-25T00:00:00.000Z')",
        )
        .run(mine, bVip),
    )
  })

  it("T-75 라벨 이벤트 기록에 실패를 주입 → 라벨 · 대화 라벨 행도 남지 않음 · 롤백은 순번을 남기지 않음", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const id = bareConversation(app, "a")
    const vip = labelId(app, "a", "단골 손님")
    const lastSeq = () =>
      Number(
        /** @type {any} */ (
          app
            .db()
            .prepare(
              "SELECT seq AS s FROM sqlite_sequence WHERE name = 'event'",
            )
            .get()
        )?.s ?? 0,
      )
    const cases = /** @type {const} */ ([
      ["label.created", () => create(app, c, { name: "실패 주입" })],
      ["conversation.labels", () => change(app, c, id, { add: [vip] })],
    ])
    try {
      for (const [type, act] of cases) {
        const before = fingerprint(app)
        const seq = lastSeq()
        setEventInsertFault(type)
        const r = await act()
        assert.equal(r.status, 500, type)
        setEventInsertFault(null)
        assert.equal(fingerprint(app), before, type)
        assert.equal(lastSeq(), seq, `${type} — 롤백이 순번을 남김`)
      }
    } finally {
      setEventInsertFault(null)
    }
  })

  it("T-57 라벨 쓰기 빈도 한도: 만들기 · 대화 라벨이 한 통 · 세션마다 1분 31번째 → 429 · 변경 0 · 다른 세션은 따로", async () => {
    const clock = Date.parse("2026-12-25T03:00:00.000Z")
    const app = await startApp({ now: () => clock })
    const c = await app.login("agent-a")
    const id = bareConversation(app, "a")
    const vip = labelId(app, "a", "단골 손님")
    for (let i = 0; i < LABEL_LIMIT; i++) {
      const r =
        i % 2
          ? await change(
              app,
              c,
              id,
              i % 4 === 1 ? { add: [vip] } : { remove: [vip] },
            )
          : await create(app, c, { name: `한도 ${i}` })
      assert.ok([200, 201].includes(r.status), `${i}: ${r.status}`)
    }
    const before = fingerprint(app)
    for (const r of [
      await create(app, c, { name: "넘침" }),
      await change(app, c, id, { add: [vip] }),
    ]) {
      assert.equal(r.status, 429)
      assert.ok(Number(r.headers.get("retry-after")) > 0)
    }
    assert.equal(fingerprint(app), before)
    const other = await app.login("agent-a")
    assert.equal((await create(app, other, { name: "다른 세션" })).status, 201)
  })
})

describe("라벨로 거르기 · 실시간", () => {
  it("T-87 목록 API label 거르기: 그 라벨이 달린 줄만 · 상태 · 채널과 함께 걸림", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const vip = labelId(app, "a", "단골 손님")
    const list = async (/** @type {string} */ q) =>
      /** @type {any[]} */ (
        (
          await (
            await app.get(`/api/inbox/conversations?${q}`, { cookie: c })
          ).json()
        ).items
      )
    const all = await list(`label=${vip}`)
    const want = seedData.conversations.a.filter((x) =>
      (x.labels ?? []).includes("단골 손님"),
    )
    assert.equal(all.length, want.length)
    for (const i of all)
      assert.ok(i.labels.some((/** @type {any} */ l) => l.id === vip))
    for (const [k, v] of [
      ["status", "waiting"],
      ["channel", "store"],
    ]) {
      const f = await list(`label=${vip}&${k}=${v}`)
      assert.equal(
        f.length,
        want.filter((x) => /** @type {any} */ (x)[k] === v).length,
        `${k}=${v}`,
      )
      for (const i of f) assert.equal(i[k], v)
    }
    // 새 라벨(아무 대화에도 없음) → 빈 목록 200
    const fresh = (await (await create(app, c, { name: "아직 없음" })).json())
      .id
    assert.deepEqual(await list(`label=${fresh}`), [])
  })

  it("T-87 스트림: 스냅샷에 고객사 라벨 전부 · 요약에 달린 라벨 · label.created · conversation.labels는 같은 고객사 상담원에게만 · 방문자 스트림에 0", async () => {
    const app = await startApp()
    const ca = await app.login("agent-a")
    const cb = await app.login("agent-b")
    const sa = await openSse(`${app.base}/api/inbox/stream`, { cookie: ca })
    const sb = await openSse(`${app.base}/api/inbox/stream`, { cookie: cb })
    // 방문자 — 새 대화를 열어 토큰을 받음
    const open = await app.post(`/api/w/${seedData.widgets.a}/conversations`, {
      body: "라벨 시험 방문자",
      clientId: crypto.randomUUID(),
    })
    assert.equal(open.status, 201)
    const { token, conversationId } = await open.json()
    const conversation = { id: String(conversationId) }
    const sv = await openSse(`${app.base}/api/w/stream`, {
      authorization: `Bearer ${token}`,
    })
    await until(
      () => sa.events.length && sb.events.length && sv.events.length,
      {
        what: "스냅샷 셋",
      },
    )
    const snap = /** @type {any} */ (sa.events[0])
    assert.equal(snap.type, "snapshot")
    assert.deepEqual(Object.keys(snap.data).sort(), [
      "aiMode",
      "conversations",
      "generation",
      "labels",
    ])
    assert.deepEqual(
      snap.data.labels.map((/** @type {any} */ l) => l.name),
      seedData.labels.a,
    )
    for (const l of snap.data.labels)
      assert.deepEqual(Object.keys(l).sort(), ["id", "name"])
    const seeded = seedData.conversations.a.filter((x) => x.labels?.length)
    assert.equal(
      snap.data.conversations.filter((/** @type {any} */ x) => x.labels.length)
        .length,
      seeded.length,
    )
    // 만들기 · 달기(방문자 대화에)
    const made = await (await create(app, ca, { name: "스트림 라벨" })).json()
    assert.equal(
      (await change(app, ca, conversation.id, { add: [made.id] })).status,
      200,
    )
    const has = (/** @type {any} */ s, /** @type {string} */ type) =>
      s.events.some(
        (/** @type {any} */ e) =>
          e.type === type &&
          (type === "label.created"
            ? e.data.id === made.id
            : e.data.conversationId === conversation.id),
      )
    await until(
      () => has(sa, "label.created") && has(sa, "conversation.labels"),
      { what: "A 라벨 이벤트 둘" },
    )
    const ev = /** @type {any} */ (
      sa.events.find((e) => e.type === "conversation.labels")
    )
    assert.deepEqual(ev.data, {
      conversationId: conversation.id,
      labels: [made],
    })
    // 표지: B · 방문자 쪽에 그 뒤 이벤트가 닿은 것을 확인한 뒤 라벨 이벤트가 없음을 셈(고정 시간 기다림 없이)
    const idb = String(conversationOf(app.db(), "b", "channel = 'store'").id)
    assert.equal(
      (
        await app.post(
          `/api/inbox/conversations/${idb}/messages`,
          { body: "라벨 시험 B 표지", clientId: crypto.randomUUID() },
          { cookie: cb },
        )
      ).status,
      201,
    )
    assert.equal(
      (
        await app.post(
          `/api/inbox/conversations/${conversation.id}/messages`,
          { body: "라벨 시험 방문자 표지", clientId: crypto.randomUUID() },
          { cookie: ca },
        )
      ).status,
      201,
    )
    const marked = (/** @type {any} */ s, /** @type {string} */ m) =>
      s.events.some(
        (/** @type {any} */ e) =>
          e.type === "message.created" && e.data.message.body === m,
      )
    await until(
      () =>
        marked(sb, "라벨 시험 B 표지") && marked(sv, "라벨 시험 방문자 표지"),
      { what: "B · 방문자 표지" },
    )
    // A가 만든 라벨 · A가 바꾼 대화의 라벨 이벤트(이 시험의 표지 — made.id · conversation.id)
    for (const s of [sb, sv])
      assert.equal(
        s.events.filter(
          (/** @type {any} */ e) =>
            e.data?.id === made.id ||
            (e.type === "conversation.labels" &&
              e.data?.conversationId === conversation.id),
        ).length,
        0,
      )
    // 방문자 스냅샷 · 메시지에 라벨 칸 없음
    assert.doesNotMatch(sv.raw(), /labels/)
    for (const s of [sa, sb, sv]) s.close()
  })
})
