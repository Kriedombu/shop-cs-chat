// 서버 로그 추적 칸(T-119 · 원문 9번 「데모 A와 같은 추적 칸」 · exceptions.md 「로그 추적 칸」 · README N63 · 결정 D-044 P5)
//   실제 서버 프로세스(포트 4347)의 stdout 전부를 모아 — 뜸 · 로그인 · 위젯 새 대화 · 글 · 모르는 토큰(401) · 되찾기 · 상태 바꾸기 ·
//   스트림(무효 ID → 스냅샷 · 닫힘) · 웹훅(반영 · 같은 이벤트 · 충돌 · 서명 틀림) · 답변 후보 실패를 지난 뒤
//   ① 모든 줄의 칸 목록이 같음(차례까지) ② 심어 둔 토큰 · 세션 · 되찾기 값 · 웹훅 비밀 · 서명 · 쿼리 문자열 · 키가 어느 줄에도 없음
import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { describe, it } from "node:test"
import { startServer } from "../helpers/server.mjs"
import { payload } from "../helpers/hook.mjs"
import { openSse } from "../helpers/sse.mjs"
import { until } from "../helpers/until.mjs"
import seedData from "../../src/server/seed-data.json" with { type: "json" }
import { LINE_FIELDS } from "../../src/server/log.js"
import { signatureHeader } from "../../src/server/webhook.js"

const PORT = 4347

/** Set-Cookie에서 이름=값 @param {Response} r @param {string} name */
function cookieOf(r, name) {
  const m = (r.headers.get("set-cookie") ?? "").match(
    new RegExp(`${name}=([^;]*)`),
  )
  assert.ok(m, `쿠키 ${name}`)
  return { header: `${name}=${m[1]}`, value: /** @type {string} */ (m[1]) }
}

describe("서버 로그 추적 칸", () => {
  it("T-119 모든 줄에 같은 칸(차례까지) · 토큰 · 세션 · 되찾기 값 · 비밀 · 서명 · 쿼리 문자열 없음", async () => {
    const hookSecret = randomBytes(32).toString("base64url")
    const apiKey = `sk-trace-${randomBytes(12).toString("hex")}`
    const url = `http://127.0.0.1:${PORT}`
    const s = await startServer({
      port: PORT,
      env: {
        APP_ORIGIN: url,
        WEBHOOK_SECRET_A_STORE: hookSecret,
        // 실제 모드인데 닿지 않는 주소 — 답변 후보 실패 줄(suggest.failed)을 내고 키가 줄에 없는지 봄
        AI_MODE: "live",
        ANTHROPIC_API_KEY: apiKey,
        ANTHROPIC_BASE_URL: "http://127.0.0.1:9",
        AI_TIMEOUT_MS: "3000",
      },
    })
    try {
      await s.waitEvent("boot.api_open")
      /** 심은 값 — 어느 줄에도 없어야 함 */
      const planted = [hookSecret, apiKey]
      /** @param {string} path @param {unknown} body @param {Record<string, string>} [headers] */
      const post = (path, body, headers = {}) =>
        fetch(url + path, {
          method: "POST",
          headers: {
            origin: url,
            "content-type": "application/json",
            ...headers,
          },
          body: JSON.stringify(body),
        })

      // 로그인 → 세션 쿠키
      const login = await post("/api/session", {
        account: seedData.agents.a.account,
      })
      assert.equal(login.status, 200)
      const sid = cookieOf(login, "__Host-sid")
      planted.push(sid.value)

      // 위젯 새 대화(토큰 · 되찾기 쿠키) → 글(주소에 쿼리 문자열을 실음) → 모르는 토큰 401
      const opened = await post(`/api/w/${seedData.widgets.a}/conversations`, {
        body: "추적 칸 시험 첫 글입니다",
        clientId: crypto.randomUUID(),
      })
      assert.equal(opened.status, 201)
      const { conversationId, token } = await opened.json()
      const rv = cookieOf(opened, "__Host-scs_rv")
      planted.push(token, rv.value)
      const query = `leak${randomBytes(8).toString("hex")}`
      planted.push(query)
      const said = await post(
        `/api/w/conversations/${conversationId}/messages?q=${query}`,
        { body: "하나 더 묻겠습니다", clientId: crypto.randomUUID() },
        { authorization: `Bearer ${token}` },
      )
      assert.equal(said.status, 201)
      const unknown = randomBytes(24).toString("base64url")
      planted.push(unknown)
      const lost = await post(
        `/api/w/conversations/${conversationId}/messages`,
        { body: "모르는 토큰", clientId: crypto.randomUUID() },
        { authorization: `Bearer ${unknown}` },
      )
      assert.equal(lost.status, 401)

      // 되찾기 → 새 토큰
      const back = await post(
        `/api/w/${seedData.widgets.a}/recover`,
        {},
        { cookie: rv.header, "x-scs-recover": "1" },
      )
      assert.equal(back.status, 200)
      const again = await back.json()
      planted.push(again.token)

      // 상담원 상태 바꾸기 · 답변 후보(닿지 않아 실패)
      const st = await post(
        `/api/inbox/conversations/${conversationId}/status`,
        { status: "in_progress" },
        { cookie: sid.header },
      )
      assert.equal(st.status, 200)
      const sug = await post(
        `/api/inbox/conversations/${conversationId}/suggestions`,
        {},
        { cookie: sid.header },
      )
      assert.notEqual(sug.status, 200)

      // 스트림: 인박스는 무효 ID → 스냅샷 다시 줌 · 위젯은 새 토큰으로 → 둘 다 닫음
      const inbox = await openSse(`${url}/api/inbox/stream`, {
        cookie: sid.header,
        "last-event-id": "g0-1",
      })
      const visitor = await openSse(`${url}/api/w/stream`, {
        authorization: `Bearer ${again.token}`,
      })
      await until(() => inbox.events.length > 0 && visitor.events.length > 0, {
        what: "두 스트림의 첫 이벤트",
      })
      inbox.close()
      visitor.close()

      // 웹훅: 새 문의 반영 → 같은 이벤트 → 같은 버전 다른 상태(충돌) → 서명 틀림
      /** @param {unknown} body @param {string} [sig] */
      const hook = (body, sig) => {
        const raw = JSON.stringify(body)
        const header =
          sig ??
          signatureHeader(
            Buffer.from(hookSecret, "utf8"),
            Math.floor(Date.now() / 1000),
            raw,
          )
        planted.push(header)
        return fetch(`${url}/hooks/store/${seedData.hooks.a}`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-signature": header,
          },
          body: raw,
        })
      }
      const first = payload()
      assert.equal((await hook(first)).status, 200)
      assert.equal((await hook(first)).status, 200)
      const v2 = { inquiryId: first.inquiryId, version: 2 }
      await hook(payload({ ...v2, status: "in_progress", body: undefined }))
      const conflict = await hook(
        payload({ ...v2, status: "done", body: undefined }),
      )
      assert.equal(await conflict.text(), '{"result":"conflict"}')
      const forged = `t=${Math.floor(Date.now() / 1000)},v1=${"0".repeat(64)}`
      assert.equal((await hook(payload(), forged)).status, 400)

      const has = (/** @type {string} */ e) =>
        s.lines.some((l) => l.event === e)
      await until(
        () =>
          [
            "api.request",
            "stream.snapshot",
            "stream.closed",
            "webhook.received",
            "webhook.rejected",
            "suggest.failed",
          ].every(has) &&
          s.lines.filter((l) => l.event === "stream.closed").length >= 2,
        { what: "지나간 길의 로그 줄" },
      )

      // ① 모든 줄의 칸 목록(차례까지)
      for (const l of s.lines)
        assert.deepEqual(Object.keys(l), [...LINE_FIELDS], `칸: ${l.event}`)
      for (const l of s.lines) assert.ok(l.generation, `세대 없음: ${l.event}`)
      // 요청에서 난 줄은 요청 ID · 고객사 · (실패면) 오류 유형
      const unauth = s.lines.find(
        (l) => l.event === "api.request" && l.detail?.status === 401,
      )
      assert.equal(unauth?.errorType, "token_unknown")
      assert.ok(unauth?.requestId)
      const reject = s.lines.find((l) => l.event === "webhook.rejected")
      assert.equal(reject?.errorType, "signature_invalid")
      assert.equal(reject?.tenantId, "a")
      const replay = s.lines.filter(
        (l) => l.event === "webhook.received" && l.eventId === first.eventId,
      )
      assert.deepEqual(
        replay.map((l) => l.retry),
        [null, 1],
      )
      const snap = s.lines.find((l) => l.event === "stream.snapshot")
      assert.equal(snap?.tenantId, "a")
      assert.ok(snap?.recoveredAt)

      // ② 심은 값이 어느 줄에도 없음
      const text = s.lines.map((l) => JSON.stringify(l)).join("\n")
      for (const v of planted)
        assert.ok(!text.includes(v), `로그에 심은 값: ${v.slice(0, 6)}…`)
      assert.ok(!text.includes("?q="), "쿼리 문자열")
    } finally {
      await s.stop()
    }
  })

  it("요청 로그에 앞단이 붙인 X-Forwarded-For 항목 수만 남김 · 주소는 남기지 않음(배포 뒤 TRUST_PROXY 재기 — B10 결정 K3)", async () => {
    const url = `http://127.0.0.1:${PORT}`
    const s = await startServer({ port: PORT, env: { APP_ORIGIN: url } })
    try {
      await s.waitEvent("boot.api_open")
      const ask = (
        /** @type {string} */ id,
        /** @type {Record<string, string>} */ h = {},
      ) =>
        fetch(`${url}/api/session`, { headers: { "x-request-id": id, ...h } })
      await ask("xff-none-0001")
      await ask("xff-two-00002", {
        "x-forwarded-for": "203.0.113.9, 198.51.100.2",
      })
      await ask("xff-empty-003", { "x-forwarded-for": " , " })
      const line = (/** @type {string} */ id) =>
        s.lines.find((l) => l.event === "api.request" && l.requestId === id)
      await until(() => line("xff-empty-003"), { what: "요청 로그 셋" })
      assert.equal(line("xff-none-0001")?.detail?.xffCount, 0)
      assert.equal(line("xff-two-00002")?.detail?.xffCount, 2)
      assert.equal(line("xff-empty-003")?.detail?.xffCount, 0)
      const all = JSON.stringify(s.lines)
      for (const ip of ["203.0.113.9", "198.51.100.2"])
        assert.equal(all.includes(ip), false, `주소가 로그에: ${ip}`)
    } finally {
      await s.stop()
    }
  })
})
