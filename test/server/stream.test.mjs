// 스트림(인박스 · 위젯) 서버 시험 — 실제 HTTP(docs/spec/api.md 「SSE 공통」 · data-model.md 「이벤트 ID 확인」 · REQ-13 – REQ-15)
//   시험은 자기가 남긴 것만 읽는다: 단언은 그 시험이 만든 대화 · 메시지(본문 표지)로 거른 뒤 센다 — 시드 · 다른 시험의 이벤트가 섞여도 같다(시험 위생 ⑨)
//   늦음 · 끼워 넣기는 서버 손잡이(stream 조정 값)로 만든다 — 옛 꼴 빨강 · 새 꼴 초록(0-나 위험 1)
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, describe, it } from "node:test"
import { pruneEvents, setEventInsertFault } from "../../src/server/events.js"
import {
  openStreamCount,
  PING_MS,
  tuningFromEnv,
} from "../../src/server/stream.js"
import seedData from "../../src/server/seed-data.json" with { type: "json" }
import { conversationOf, cookieFrom, count, startApp } from "../helpers/app.mjs"
import { openSse } from "../helpers/sse.mjs"
import { until } from "../helpers/until.mjs"

const TMP = mkdtempSync(join(tmpdir(), "scs-stream-"))
after(() => rmSync(TMP, { recursive: true, force: true }))
let files = 0
const holdFile = () => join(TMP, `hold-${++files}`)

/** @typedef {Awaited<ReturnType<typeof startApp>>} App */
/** @typedef {import("../helpers/sse.mjs").Sse} Sse */

/** 상담원 스트림 @param {App} app @param {string} cookie @param {string} [lastId] */
const agentStream = (app, cookie, lastId) =>
  openSse(`${app.base}/api/inbox/stream`, {
    cookie,
    ...(lastId ? { "last-event-id": lastId } : {}),
  })

/** 방문자 스트림 @param {App} app @param {string} token @param {string} [lastId] */
const visitorStream = (app, token, lastId) =>
  openSse(`${app.base}/api/w/stream`, {
    authorization: `Bearer ${token}`,
    ...(lastId ? { "last-event-id": lastId } : {}),
  })

/** 그 고객사의 스토어 시드 대화 하나 — 늘 같은 줄(시험 위생 ⑩) · 상태에 기대면 조건에 적음 @param {App} app @param {"a" | "b"} tenant @param {string} [where] */
const seedConversation = (app, tenant, where = "1") =>
  String(
    conversationOf(app.db(), tenant, `channel = 'store' AND (${where})`).id,
  )

/** 상담원 답장 — 본문이 이 시험의 표지 @param {App} app @param {string} cookie @param {string} id @param {string} body */
async function reply(app, cookie, id, body) {
  const r = await app.post(
    `/api/inbox/conversations/${id}/messages`,
    { body, clientId: crypto.randomUUID() },
    { cookie },
  )
  assert.equal(r.status, 201, `답장 ${r.status}`)
  return /** @type {{ message: { id: string, body: string } }} */ (
    await r.json()
  ).message
}

/** 방문자 새 대화 @param {App} app @param {string} body @param {string} [widget] */
async function openVisitor(app, body, widget = seedData.widgets.a) {
  const r = await app.post(`/api/w/${widget}/conversations`, {
    body,
    clientId: crypto.randomUUID(),
  })
  assert.equal(r.status, 201)
  return /** @type {{ conversationId: string, token: string }} */ (
    await r.json()
  )
}

/** 방문자 글 @param {App} app @param {{ conversationId: string, token: string }} v @param {string} body */
async function say(app, v, body) {
  const r = await app.post(
    `/api/w/conversations/${v.conversationId}/messages`,
    { body, clientId: crypto.randomUUID() },
    { headers: { authorization: `Bearer ${v.token}` } },
  )
  assert.equal(r.status, 201)
}

/** 받은 message.created 중 이 표지로 시작하는 글의 본문(받은 차례) @param {Sse} s @param {string} mark */
const bodies = (s, mark) =>
  s.events
    .filter(
      (e) =>
        e.type === "message.created" &&
        String(e.data.message.body).startsWith(mark),
    )
    .map((e) => String(e.data.message.body))

/** 스냅샷(상담원)에 든 이 표지의 글 @param {any} snap @param {string} mark */
const snapBodies = (snap, mark) =>
  /** @type {any[]} */ (snap.conversations ?? [snap.conversation])
    .flatMap((c) => c.messages)
    .map((m) => String(m.body))
    .filter((b) => b.startsWith(mark))

/**
 * 첫 이벤트(스냅샷 · 다른 것)를 기다림
 * @param {Sse} s @param {number} [n]
 * @returns {Promise<import("../helpers/sse.mjs").SseEvent[]>}
 */
async function firstEvents(s, n = 1) {
  await until(() => s.events.length >= n, { what: "스트림 이벤트" })
  return s.events
}

/** 순번 @param {string} id */
const seqOf = (id) => Number(id.slice(id.lastIndexOf("-") + 1))

describe("스트림 — 처음 붙기 · 이어 받기", () => {
  it("T-13 세션 없이 인박스 스트림 → 401(스트림을 열지 않음)", async () => {
    const app = await startApp()
    const r = await app.get("/api/inbox/stream")
    assert.equal(r.status, 401)
    assert.doesNotMatch(r.headers.get("content-type") ?? "", /event-stream/)
  })

  it("T-60 처음 붙음 → snapshot + 기준 ID → 그 뒤 이벤트를 이어 받음(인박스 · 위젯)", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const v = await openVisitor(app, "T60 첫 글")
    const a = await agentStream(app, c)
    const w = await visitorStream(app, v.token)
    for (const s of [a, w]) {
      const [snap] = await firstEvents(s)
      assert.equal(snap.type, "snapshot")
      assert.equal(snap.data.generation, app.boot.generation)
      assert.equal(snap.id, `${app.boot.generation}-${seqOf(snap.id)}`)
    }
    assert.deepEqual(snapBodies(w.events[0].data, "T60"), ["T60 첫 글"])
    assert.ok(snapBodies(a.events[0].data, "T60").length === 1)
    const base = seqOf(a.events[0].id)
    await reply(app, c, v.conversationId, "T60 답")
    await until(() => bodies(a, "T60 답").length && bodies(w, "T60 답").length)
    const got = a.events.find((e) => e.data?.message?.body === "T60 답")
    assert.ok(seqOf(String(got?.id)) > base)
    // 방문자에게는 viaSuggestion 칸이 없음
    const wv = w.events.find((e) => e.data?.message?.body === "T60 답")
    assert.ok(wv)
    assert.equal("viaSuggestion" in wv.data.message, false)
    a.close()
    w.close()
  })

  it("T-61 Last-Event-ID로 다시 붙음 → 그 다음부터 · 빠짐 · 겹침 없음 · 스냅샷 없음", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const id = seedConversation(app, "a")
    const s1 = await agentStream(app, c)
    await firstEvents(s1)
    for (const n of [1, 2, 3]) await reply(app, c, id, `T61-${n}`)
    await until(() => bodies(s1, "T61-").length === 3)
    const lastId = /** @type {any} */ (s1.events.at(-1)).id
    s1.close()
    for (const n of [4, 5]) await reply(app, c, id, `T61-${n}`)
    const s2 = await agentStream(app, c, lastId)
    await until(() => bodies(s2, "T61-").length === 2)
    await reply(app, c, id, "T61-6")
    await until(() => bodies(s2, "T61-").length === 3)
    assert.deepEqual(bodies(s2, "T61-"), ["T61-4", "T61-5", "T61-6"])
    // 보낼 저장분이 없는 다시 붙기도 머리글이 바로 옴 — 본문을 처음 쓸 때까지 미루면 첫 핑까지 열리지 않음
    // (인박스는 retry 줄을 먼저 써서 가려지므로 첫 줄이 없는 위젯 스트림으로 잼)
    const v = await openVisitor(app, "T61 방문자")
    const w1 = await visitorStream(app, v.token)
    const tailId = (await firstEvents(w1))[0].id
    w1.close()
    const started = Date.now()
    const w2 = await visitorStream(app, v.token, tailId)
    assert.ok(Date.now() - started < PING_MS / 2, `${Date.now() - started}ms`)
    w2.close()
    assert.equal(
      s2.events.some((e) => e.type === "snapshot"),
      false,
    )
    s2.close()
  })

  it("연결 유지(README N33) — 인박스는 ID 없는 이름 붙은 이벤트(EventSource가 주석을 알리지 않음) · 위젯은 주석", async () => {
    const app = await startApp({ stream: { pingMs: 40 } })
    const c = await app.login("agent-a")
    const v = await openVisitor(app, "핑 첫 글")
    const a = await agentStream(app, c)
    const w = await visitorStream(app, v.token)
    await until(
      () =>
        a.raw().includes("\n\nevent: ping\ndata: {}\n\n") &&
        w.raw().includes("\n\n: ping\n\n"),
      { what: "핑 둘" },
    )
    // 인박스 핑은 ID가 없어 브라우저의 Last-Event-ID를 바꾸지 않음 · 주석 핑은 인박스에 없음
    assert.doesNotMatch(a.raw(), /id: [^\n]*\nevent: ping/)
    assert.doesNotMatch(a.raw(), /^: ping/m)
    assert.doesNotMatch(w.raw(), /event: ping/)
    a.close()
    w.close()
  })

  it("T-67 스냅샷을 받은 직후 새 이벤트 → 한 번", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const id = seedConversation(app, "a")
    const s = await agentStream(app, c)
    await firstEvents(s)
    await reply(app, c, id, "T67 바로")
    await until(() => bodies(s, "T67").length)
    await reply(app, c, id, "T67 표지 끝")
    await until(() => bodies(s, "T67 표지").length)
    assert.deepEqual(bodies(s, "T67 바로"), ["T67 바로"])
    s.close()
  })
})

describe("스트림 — 보는 사람 거름", () => {
  it("T-15 T-72 고객사 A 스트림에 B의 이벤트가 오지 않음 · B의 이벤트 ID를 넣어도", async () => {
    const app = await startApp()
    const ca = await app.login("agent-a")
    const cb = await app.login("agent-b")
    const ida = seedConversation(app, "a")
    const idb = seedConversation(app, "b", "status <> 'done'")
    const sa = await agentStream(app, ca)
    const sb = await agentStream(app, cb)
    await firstEvents(sa)
    await firstEvents(sb)
    await reply(app, cb, idb, "T15 B 글")
    const st = await app.post(
      `/api/inbox/conversations/${idb}/status`,
      { status: "done" },
      { cookie: cb },
    )
    assert.equal(st.status, 200)
    assert.equal((await st.json()).changed, true)
    await until(() => bodies(sb, "T15 B").length)
    await until(() =>
      sb.events.some(
        (e) =>
          e.type === "conversation.status" && e.data?.conversationId === idb,
      ),
    )
    const bEvent = /** @type {any} */ (
      sb.events.find((e) => e.data?.message?.body === "T15 B 글")
    )
    // B의 이벤트 ID로 A가 다시 붙음 — 확인은 기록 전체로 · 보내는 것은 A의 것만
    const sa2 = await agentStream(app, ca, bEvent.id)
    await reply(app, ca, ida, "T15 A 표지")
    await until(() => bodies(sa, "T15 A").length && bodies(sa2, "T15 A").length)
    for (const s of [sa, sa2])
      assert.equal(
        s.events.some((e) => e.data?.conversationId === idb),
        false,
      )
    assert.equal(
      sa2.events.some((e) => e.type === "snapshot"),
      false,
    )
    for (const s of [sa, sb, sa2]) s.close()
  })

  it("T-44 같은 고객사 다른 방문자의 이벤트 ID를 넣어 다시 붙어도 그 방문자의 이벤트가 오지 않음", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const v1 = await openVisitor(app, "T44 첫째")
    const v2 = await openVisitor(app, "T44 둘째")
    const w1 = await visitorStream(app, v1.token)
    await firstEvents(w1)
    await reply(app, c, v1.conversationId, "T44 첫째에게")
    await until(() => bodies(w1, "T44 첫째에게").length)
    const otherId = /** @type {any} */ (w1.events.at(-1)).id
    const w2 = await visitorStream(app, v2.token, otherId)
    await reply(app, c, v1.conversationId, "T44 첫째에게 또")
    await say(app, v2, "T44 둘째 표지")
    await until(() => bodies(w2, "T44 둘째 표지").length)
    assert.deepEqual(bodies(w2, "T44 첫째"), [])
    w1.close()
    w2.close()
  })
})

describe("스트림 — 스냅샷 다시 주는 조건(E40 – E44)", () => {
  it("T-63 보존 기간이 지난 ID · 지운 범위 아래 ID → 스냅샷 · 마지막 ID는 오래돼도 잇는다(T-73)", async () => {
    let t = Date.parse("2026-12-24T09:00:00Z")
    const app = await startApp({ now: () => t })
    const c = await app.login("agent-a")
    const id = seedConversation(app, "a")
    const s = await agentStream(app, c)
    await firstEvents(s)
    for (const n of [1, 2]) await reply(app, c, id, `T63-${n}`)
    await until(() => bodies(s, "T63-").length === 2)
    s.close()
    const [e1, e2] = s.events.filter((e) =>
      String(e.data?.message?.body).startsWith("T63-"),
    )
    t += 31 * 60_000
    // 보존 기간(30분)보다 오래됨 — 아직 지우지 않았어도(E41)
    const old = await agentStream(app, c, e1.id)
    assert.equal((await firstEvents(old))[0].type, "snapshot")
    old.close()
    // 그 뒤 이벤트가 없는 마지막 ID는 오래돼도 잇는다
    const tail = await agentStream(app, c, e2.id)
    await reply(app, c, id, "T63 뒤")
    await until(() => bodies(tail, "T63 뒤").length)
    assert.equal(
      tail.events.some((e) => e.type === "snapshot"),
      false,
    )
    tail.close()
    // 지운 범위 아래(E42)
    await pruneEvents(app.db(), new Date(t + 1).toISOString())
    const gone = await agentStream(app, c, e1.id)
    assert.equal((await firstEvents(gone))[0].type, "snapshot")
    gone.close()
  })

  it("T-64 서버가 다시 뜬 뒤 옛 세대 ID → 새 세대 스냅샷", async () => {
    const app1 = await startApp()
    const c1 = await app1.login("agent-a")
    const s1 = await agentStream(app1, c1)
    const oldId = (await firstEvents(s1))[0].id
    s1.close()
    const app2 = await startApp()
    const c2 = await app2.login("agent-a")
    const s2 = await agentStream(app2, c2, oldId)
    const [snap] = await firstEvents(s2)
    assert.equal(snap.type, "snapshot")
    assert.equal(snap.data.generation, app2.boot.generation)
    assert.notEqual(app2.boot.generation, app1.boot.generation)
    s2.close()
  })

  it("T-71 마지막보다 큰 ID · 꼴이 틀린 ID · 음수 · 지나치게 긴 ID → 스냅샷", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const g = app.boot.generation
    for (const bad of [
      `${g}-999999`,
      "not-an-event-id",
      `${g}-01`,
      `${g}--1`,
      `${g}-12345678901234567`,
      `${g}-${"1".repeat(30)}`,
      `${g}`,
      `${g.slice(1)}-1`,
      `${g}-1 `,
    ]) {
      const s = await agentStream(app, c, bad)
      assert.equal((await firstEvents(s))[0].type, "snapshot", bad)
      s.close()
    }
  })

  it("T-73 무효한 ID로 붙은 뒤 다시 끊김 → 새 기준 ID로 붙고 스냅샷을 또 받지 않음", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const id = seedConversation(app, "a")
    const s1 = await agentStream(app, c, "not-an-event-id")
    const [snap] = await firstEvents(s1)
    assert.equal(snap.type, "snapshot")
    s1.close()
    const s2 = await agentStream(app, c, snap.id)
    await reply(app, c, id, "T73 표지")
    await until(() => bodies(s2, "T73").length)
    assert.equal(
      s2.events.some((e) => e.type === "snapshot"),
      false,
    )
    s2.close()
  })
})

describe("스트림 — 엇갈림(늦음 · 끼워 넣기 주입)", () => {
  it("T-66 스냅샷을 읽는 도중 새 글(붙잡기) → 놓치지 않음 · 한 번", async () => {
    const hold = holdFile()
    const app = await startApp({ stream: { snapshotHold: hold } })
    const c = await app.login("agent-a")
    const id = seedConversation(app, "a")
    const s = await agentStream(app, c)
    // 붙잡힌 동안(읽기 트랜잭션이 열림) 쓰기 연결이 씀
    await reply(app, c, id, "T66 사이 글")
    writeFileSync(hold, "")
    await firstEvents(s)
    await reply(app, c, id, "T66 표지 끝")
    await until(() => bodies(s, "T66 표지").length)
    const snap = s.events[0]
    assert.equal(snap.type, "snapshot")
    const inSnap = snapBodies(snap.data, "T66 사이").length
    const asEvent = bodies(s, "T66 사이").length
    assert.equal(inSnap + asEvent, 1, `스냅샷 ${inSnap} · 이벤트 ${asEvent}`)
    s.close()
  })

  it("T-112 R-103 구독한 뒤 · 읽기 전에 쓴 글(파일이 있는 동안 붙잡기) → 스냅샷 · 저장분과 모아 둔 것 양쪽에 들어도 한 번", async () => {
    const gate = holdFile()
    const app = await startApp({ stream: { readGate: gate } })
    const c = await app.login("agent-a")
    const id = seedConversation(app, "a")
    // ① 처음 붙음 — 구독은 됐고 읽기 전에 붙잡힘 → 그사이 글은 모아 둔 것에도 스냅샷에도
    writeFileSync(gate, "")
    const s1 = await agentStream(app, c)
    await reply(app, c, id, "T112 스냅샷 사이")
    rmSync(gate)
    await firstEvents(s1)
    await reply(app, c, id, "T112 표지 하나")
    await until(() => bodies(s1, "T112 표지").length)
    const inSnap = snapBodies(s1.events[0].data, "T112 스냅샷 사이").length
    const asEvent = bodies(s1, "T112 스냅샷 사이").length
    assert.deepEqual([inSnap, asEvent], [1, 0], "스냅샷에 하나 · 이벤트 0")
    const lastId = /** @type {any} */ (s1.events.at(-1)).id
    s1.close()
    // ② Last-Event-ID로 다시 붙음 — 끊긴 동안 글 하나 · 붙잡힌 사이 글 하나(저장분과 모아 둔 것 양쪽)
    await reply(app, c, id, "T112 끊긴 동안")
    writeFileSync(gate, "")
    const s2 = await agentStream(app, c, lastId)
    await reply(app, c, id, "T112 저장분 사이")
    rmSync(gate)
    await until(() => bodies(s2, "T112 저장분").length)
    await reply(app, c, id, "T112 표지 둘")
    await until(() => bodies(s2, "T112 표지").length)
    assert.deepEqual(bodies(s2, "T112 "), [
      "T112 끊긴 동안",
      "T112 저장분 사이",
      "T112 표지 둘",
    ])
    s2.close()
  })

  it("T-68 저장분을 보내는 도중 새 이벤트(저장분 보내기 늦춤) → 빠짐 · 겹침 없음 · 차례대로", async () => {
    const app = await startApp({ stream: { replaySlowMs: 60 } })
    const c = await app.login("agent-a")
    const id = seedConversation(app, "a")
    const s1 = await agentStream(app, c)
    await firstEvents(s1)
    await reply(app, c, id, "T68-0")
    await until(() => bodies(s1, "T68-").length)
    const lastId = /** @type {any} */ (s1.events.at(-1)).id
    s1.close()
    for (const n of [1, 2, 3, 4, 5]) await reply(app, c, id, `T68-${n}`)
    const s2 = await agentStream(app, c, lastId)
    // 저장분이 늦게 나가는 동안 새 글
    await until(() => bodies(s2, "T68-").length >= 1)
    for (const n of [6, 7]) await reply(app, c, id, `T68-${n}`)
    await until(() => bodies(s2, "T68-").length >= 7, { timeoutMs: 15_000 })
    assert.deepEqual(
      bodies(s2, "T68-"),
      [1, 2, 3, 4, 5, 6, 7].map((n) => `T68-${n}`),
    )
    const seqs = s2.events.map((e) => seqOf(e.id))
    assert.deepEqual(
      seqs,
      [...seqs].sort((x, y) => x - y),
    )
    s2.close()
  })

  it("T-69 모아 두는 크기를 작게 잡고 넘치게 함 → 스냅샷으로 돌아옴 · 놓치지 않음", async () => {
    const hold = holdFile()
    const app = await startApp({ stream: { buffer: 2, snapshotHold: hold } })
    const c = await app.login("agent-a")
    const id = seedConversation(app, "a")
    const s = await agentStream(app, c)
    for (const n of [1, 2, 3, 4]) await reply(app, c, id, `T69-${n}`)
    // 둘째 스냅샷이 다시 붙잡히지 않게 파일을 둔 채로 — 첫 스냅샷부터 풀림
    writeFileSync(hold, "")
    await until(() => s.events.filter((e) => e.type === "snapshot").length >= 2)
    await reply(app, c, id, "T69 표지 끝")
    await until(() => bodies(s, "T69 표지").length)
    const snaps = s.events.filter((e) => e.type === "snapshot")
    const last = snaps[snaps.length - 1]
    assert.ok(snaps.length >= 2, "넘쳐서 스냅샷을 다시 줌")
    const seen = new Set([
      ...snapBodies(last.data, "T69-"),
      ...bodies(s, "T69-"),
    ])
    for (const n of [1, 2, 3, 4]) assert.ok(seen.has(`T69-${n}`), `T69-${n}`)
    s.close()
  })

  it("T-74 ID가 유효하다고 본 직후 보존 정리가 돎(끼워 넣음) → 틈 없이 잇거나 스냅샷", async () => {
    const app = await startApp({ stream: { pruneBetween: true } })
    const c = await app.login("agent-a")
    const id = seedConversation(app, "a")
    const s1 = await agentStream(app, c)
    await firstEvents(s1)
    await reply(app, c, id, "T74-0")
    await until(() => bodies(s1, "T74-").length)
    const lastId = /** @type {any} */ (s1.events.at(-1)).id
    s1.close()
    for (const n of [1, 2, 3]) await reply(app, c, id, `T74-${n}`)
    const s2 = await agentStream(app, c, lastId)
    await until(() => s2.events.length >= 1)
    if (s2.events[0].type === "snapshot")
      assert.deepEqual(snapBodies(s2.events[0].data, "T74-").slice(-3), [
        "T74-1",
        "T74-2",
        "T74-3",
      ])
    else {
      await until(() => bodies(s2, "T74-").length >= 3)
      assert.deepEqual(bodies(s2, "T74-"), ["T74-1", "T74-2", "T74-3"])
    }
    // 정리가 실제로 돌았음(끼워 넣기가 헛돌지 않음)
    assert.equal(count(app.db(), "event"), 0)
    s2.close()
  })

  it("T-79 스냅샷 이벤트를 보내는 도중 끊김 → 반쪽 덩이는 이벤트가 아님 · 연결이 끝남", async () => {
    const app = await startApp({ stream: { snapshotCut: true } })
    const c = await app.login("agent-a")
    const s = await agentStream(app, c)
    await until(() => s.ended(), { what: "끊김" })
    assert.ok(s.raw().includes("event: snapshot"))
    assert.equal(s.events.length, 0)
  })
})

describe("스트림 — 닫기 · 이벤트 기록 실패", () => {
  it("로그아웃 → 그 세션의 열린 스트림을 모두 닫음(다른 탭 포함) · 다른 세션은 그대로", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const other = await app.login("agent-a")
    const tabs = [await agentStream(app, c), await agentStream(app, c)]
    const keep = await agentStream(app, other)
    for (const s of [...tabs, keep]) await firstEvents(s)
    const r = await app.post("/api/session/logout", {}, { cookie: c })
    assert.equal(r.status, 204)
    await until(() => tabs.every((s) => s.ended()), { what: "두 탭 닫힘" })
    assert.equal(keep.ended(), false)
    keep.close()
  })

  it("T-206 다른 탭에서 다른 계정으로 다시 로그인 → 옛 세션의 열린 스트림을 모두 닫음 · 옛 상담원을 실은 스트림 409 · 같은 계정이면 이어짐", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const me = await (await app.get("/api/session", { cookie: c })).json()
    const aId = String(me.agent.id)
    assert.ok(aId)
    const q = `?agent=${encodeURIComponent(aId)}`
    const tabs = [
      await openSse(`${app.base}/api/inbox/stream${q}`, { cookie: c }),
      await openSse(`${app.base}/api/inbox/stream${q}`, { cookie: c }),
    ]
    for (const t of tabs) await firstEvents(t)
    // 같은 브라우저(같은 쿠키)로 다른 고객사 계정에 다시 로그인
    const r = await app.post(
      "/api/session",
      { account: "agent-b" },
      { cookie: c },
    )
    assert.equal(r.status, 200)
    const cb = cookieFrom(r)
    await until(() => tabs.every((t) => t.ended()), {
      what: "옛 세션 두 탭 닫힘",
    })
    // 열어 둔 탭이 새 쿠키로 다시 붙음 — 옛 상담원을 실었으니 열지 않음
    const again = await openSse(`${app.base}/api/inbox/stream${q}`, {
      cookie: cb,
    })
    assert.equal(again.res.status, 409)
    assert.equal((await again.res.json()).error, "session_changed")
    // 같은 계정으로 다시 로그인하면 이어짐(옛 스트림은 닫히고 새 쿠키 · 같은 상담원은 200)
    const c2 = await app.login("agent-a")
    const keep = await openSse(`${app.base}/api/inbox/stream${q}`, {
      cookie: c2,
    })
    await firstEvents(keep)
    const r2 = await app.post(
      "/api/session",
      { account: "agent-a" },
      { cookie: c2 },
    )
    const c3 = cookieFrom(r2)
    await until(() => keep.ended(), { what: "같은 계정 옛 스트림 닫힘" })
    const next = await openSse(`${app.base}/api/inbox/stream${q}`, {
      cookie: c3,
    })
    assert.equal(next.res.status, 200)
    await firstEvents(next)
    next.close()
  })

  it("끊기 손잡이 → 열린 스트림이 끊기고 같은 세대에서 Last-Event-ID로 이어 받음", async () => {
    const drop = holdFile()
    const app = await startApp({ stream: { dropFile: drop } })
    const c = await app.login("agent-a")
    const id = seedConversation(app, "a")
    const s1 = await agentStream(app, c)
    await firstEvents(s1)
    await reply(app, c, id, "T61b-1")
    await until(() => bodies(s1, "T61b-").length)
    writeFileSync(drop, "")
    await until(() => s1.ended(), { what: "끊김" })
    await until(() => openStreamCount() === 0, { what: "열린 스트림 0" })
    await reply(app, c, id, "T61b-2")
    const s2 = await agentStream(
      app,
      c,
      /** @type {any} */ (s1.events.at(-1)).id,
    )
    await until(() => bodies(s2, "T61b-").length)
    assert.deepEqual(bodies(s2, "T61b-"), ["T61b-2"])
    s2.close()
  })

  it("T-75 이벤트 기록에 실패를 주입 → 상태 변경도 남지 않음(새 대화 · 메시지 · 상태 · 읽음) · 롤백은 순번을 남기지 않음", async () => {
    const app = await startApp()
    const c = await app.login("agent-a")
    const d = app.db()
    // 「완료로 바꿈」이 실제 변경이어야 이벤트 기록 실패를 주입할 수 있음(이미 완료면 변경 없음 200)
    const id = seedConversation(app, "a", "status <> 'done'")
    const snapshot = () =>
      JSON.stringify({
        m: count(d, "message"),
        e: count(d, "event"),
        conv: d
          .prepare("SELECT id, status, unread FROM conversation ORDER BY id")
          .all(),
        v: count(d, "visitor"),
      })
    const lastSeq = () =>
      Number(
        /** @type {{ s: number }} */ (
          d
            .prepare(
              "SELECT seq AS s FROM sqlite_sequence WHERE name = 'event'",
            )
            .get()
        )?.s ?? 0,
      )
    const unreadId = String(conversationOf(d, "a", "unread > 0").id)
    const cases = /** @type {const} */ ([
      [
        "message.created",
        () =>
          app.post(
            `/api/inbox/conversations/${id}/messages`,
            { body: "T75 글", clientId: crypto.randomUUID() },
            { cookie: c },
          ),
      ],
      [
        "conversation.status",
        () =>
          app.post(
            `/api/inbox/conversations/${id}/status`,
            { status: "done" },
            { cookie: c },
          ),
      ],
      [
        "conversation.read",
        () => app.get(`/api/inbox/conversations/${unreadId}`, { cookie: c }),
      ],
      [
        "conversation.created",
        () =>
          app.post(`/api/w/${seedData.widgets.a}/conversations`, {
            body: "T75 새 대화",
            clientId: crypto.randomUUID(),
          }),
      ],
    ])
    try {
      for (const [type, act] of cases) {
        const before = snapshot()
        const seq = lastSeq()
        setEventInsertFault(type)
        const r = await act()
        assert.equal(r.status, 500, type)
        assert.equal(snapshot(), before, type)
        setEventInsertFault(null)
        assert.equal(lastSeq(), seq, `${type} — 롤백이 순번을 남김`)
      }
    } finally {
      setEventInsertFault(null)
    }
  })

  it("T-06 운영에서는 스트림 손잡이를 읽지 않음 · 운영이 아니면 틀린 값에 던짐", () => {
    const env = {
      SSE_BUFFER: "틀림",
      SCS_FAULT_SNAPSHOT_CUT: "1",
      SCS_FAULT_EVENT_INSERT: "message.created",
      SCS_WIDGET_OPEN_LIMIT: "1000",
    }
    const prod = tuningFromEnv({ ...env, NODE_ENV: "production" })
    assert.deepEqual(prod.stream, {})
    assert.equal(prod.eventInsertFault, null)
    // 위젯 새 대화 · 되찾기 한도도 운영은 늘 기본(결정 D-043)
    assert.equal(prod.widgetOpenLimit, undefined)
    assert.throws(() => tuningFromEnv(env), /SSE_BUFFER/)
    const dev = tuningFromEnv({
      SSE_BUFFER: "2",
      SCS_FAULT_REPLAY_SLOW: "30",
      SCS_FAULT_PRUNE_BETWEEN: "1",
      EVENT_RETENTION_MS: "1000",
      EVENT_PRUNE_MS: "500",
      SCS_FAULT_STREAM_DROP: "hold:/x",
      SCS_FAULT_SNAPSHOT_HOLD: "hold:/y",
      SCS_FAULT_READ_GATE: "gate:/z",
      SCS_FAULT_SNAPSHOT_GATE: "gate:/w",
      STREAM_RETRY_SCALE: "0.5",
    })
    assert.deepEqual(dev.stream, {
      retentionMs: 1000,
      buffer: 2,
      snapshotHold: "/y",
      readGate: "/z",
      snapshotGate: "/w",
      replaySlowMs: 30,
      pruneBetween: true,
      dropFile: "/x",
      retryScale: 0.5,
    })
    assert.equal(dev.pruneEveryMs, 500)
    assert.equal(dev.widgetOpenLimit, undefined)
    assert.equal(
      tuningFromEnv({ SCS_WIDGET_OPEN_LIMIT: "1000" }).widgetOpenLimit,
      1000,
    )
    assert.throws(
      () => tuningFromEnv({ SCS_WIDGET_OPEN_LIMIT: "0" }),
      /SCS_WIDGET_OPEN_LIMIT/,
    )
    assert.throws(
      () => tuningFromEnv({ STREAM_RETRY_SCALE: "2" }),
      /STREAM_RETRY_SCALE/,
    )
  })
})
