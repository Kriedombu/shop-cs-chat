// SQL 사례(원문 9번 · T-116 – T-118 · README N64 · 결정 D-044 P6) — 사람 실행기(scripts/sql-cases.mjs)와 서버 시험(test/server/sql-cases.test.mjs)이 함께 쓴다
//   runScenario: 실제 서버에 HTTP로 장면을 보냄(위젯 글 · 같은 clientId 다시 보내기 · 상담원 답장 · 웹훅 반영 · 같은 이벤트 · 같은 버전 다른 상태 ·
//     낮은 버전 · 전이 표 밖 · 같은 이벤트 둘을 함께) → 보낸 이벤트와 기대 판정 · 남겨 둔 충돌을 돌려줌
//   readQueries: docs/sql/*.sql을 「-- name:」마다 나눔 · runQueries: DB 파일을 읽기 전용으로 열어 그대로 돌림
//   judge: none은 0줄 · list는 장면이 보낸 것과 줄마다 같음(시드 줄은 장면 표지 sqlcase-로 거름)
import { randomBytes, randomUUID } from "node:crypto"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import seedData from "../../src/server/seed-data.json" with { type: "json" }
import { signatureHeader } from "../../src/server/webhook.js"

const ROOT = join(import.meta.dirname, "../..")
export const SQL_DIR = join(ROOT, "docs/sql")
/** 장면이 만든 문의 ID 앞머리 — list 쿼리에서 시드 줄과 가름 */
export const MARK = "sqlcase-"

/**
 * @typedef {{ tenant: "a", channel: "store" | "email", inquiryId: string, eventId: string, version: number, status: "waiting" | "in_progress" | "done", result: string }} SentEvent
 * @typedef {{ inquiryId: string, version: number, current: string, incoming: string, eventId: string }} OpenReview
 * @typedef {{ events: SentEvent[], openReviews: OpenReview[], widget: { conversationId: string, sends: number }, agent: { conversationId: string, sends: number } }} Scenario
 * @typedef {{ file: string, name: string, expect: "none" | "list", sql: string }} Query
 * @typedef {Query & { rows: Record<string, unknown>[] }} QueryResult
 */

/** 웹훅 비밀 둘(고객사 a × 채널) — 서버 환경 변수로도 넘긴다 */
export function scenarioSecrets() {
  return {
    store: randomBytes(32).toString("base64url"),
    email: randomBytes(32).toString("base64url"),
  }
}

/** 서버에 줄 환경 변수 @param {ReturnType<typeof scenarioSecrets>} s */
export const secretEnv = (s) => ({
  WEBHOOK_SECRET_A_STORE: s.store,
  WEBHOOK_SECRET_A_EMAIL: s.email,
})

/**
 * @param {string} url 서버 주소(APP_ORIGIN과 같음)
 * @param {ReturnType<typeof scenarioSecrets>} secrets
 * @returns {Promise<Scenario>}
 */
export async function runScenario(url, secrets) {
  const tag = randomBytes(4).toString("hex")
  /** @param {string} path @param {unknown} body @param {Record<string, string>} [headers] */
  const post = async (path, body, headers = {}) => {
    const r = await fetch(url + path, {
      method: "POST",
      headers: { origin: url, "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    })
    return { status: r.status, body: await r.json().catch(() => null), r }
  }
  /** @param {boolean} ok @param {string} what */
  const must = (ok, what) => {
    if (!ok) throw new Error(`장면 실패: ${what}`)
  }

  // 위젯 — 새 대화 · 글을 같은 clientId로 두 번(서버가 하나로)
  const opened = await post(`/api/w/${seedData.widgets.a}/conversations`, {
    body: "SQL 사례 — 주문한 상품이 아직 안 왔습니다",
    clientId: randomUUID(),
  })
  must(opened.status === 201, `위젯 새 대화 ${opened.status}`)
  const { conversationId, token } = opened.body
  const again = {
    body: "SQL 사례 — 송장 번호를 알 수 있을까요",
    clientId: randomUUID(),
  }
  for (let i = 0; i < 2; i++) {
    const r = await post(
      `/api/w/conversations/${conversationId}/messages`,
      again,
      {
        authorization: `Bearer ${token}`,
      },
    )
    must(r.status === 200 || r.status === 201, `위젯 글 ${r.status}`)
  }

  // 상담원 — 로그인 · 답장을 같은 clientId로 두 번
  const login = await post("/api/session", {
    account: seedData.agents.a.account,
  })
  must(login.status === 200, `로그인 ${login.status}`)
  const sid = (login.r.headers.get("set-cookie") ?? "").match(
    /__Host-sid=[^;]*/,
  )?.[0]
  must(Boolean(sid), "세션 쿠키")
  const reply = {
    body: "SQL 사례 — 오늘 출고되었습니다",
    clientId: randomUUID(),
  }
  for (let i = 0; i < 2; i++) {
    const r = await post(
      `/api/inbox/conversations/${conversationId}/messages`,
      reply,
      {
        cookie: /** @type {string} */ (sid),
      },
    )
    must(r.status === 200 || r.status === 201, `답장 ${r.status}`)
  }

  // 웹훅
  /** @type {SentEvent[]} */
  const events = []
  let n = 0
  /**
   * @param {"store" | "email"} channel @param {string} inquiryId @param {number} version @param {SentEvent["status"]} status
   * @param {string} result 기대 판정(같은 이벤트 다시면 "replay" — 기록 줄이 늘지 않음)
   * @param {{ body?: string, eventId?: string }} [o]
   */
  const hook = async (channel, inquiryId, version, status, result, o = {}) => {
    const eventId = o.eventId ?? `${MARK}${tag}-e${++n}`
    const raw = JSON.stringify({
      eventId,
      inquiryId,
      version,
      status,
      sentAt: new Date().toISOString(),
      customer: { name: "SQL 사례 손님" },
      subject: "SQL 사례 문의",
      ...(o.body ? { body: o.body } : {}),
    })
    const r = await fetch(`${url}/hooks/${channel}/${seedData.hooks.a}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-signature": signatureHeader(
          Buffer.from(secrets[channel], "utf8"),
          Math.floor(Date.now() / 1000),
          raw,
        ),
      },
      body: raw,
    })
    const text = await r.text()
    must(
      r.status === 200,
      `웹훅 ${channel} ${inquiryId} v${version} ${r.status} ${text}`,
    )
    if (result !== "replay") {
      must(text === `{"result":"${result}"}`, `웹훅 판정 ${text} ≠ ${result}`)
      events.push({
        tenant: "a",
        channel,
        inquiryId,
        eventId,
        version,
        status,
        result,
      })
    } else must(r.headers.get("x-webhook-replay") === "1", "재전송 머리글")
    return eventId
  }
  const q = (/** @type {string} */ k) => `${MARK}${tag}-${k}`

  // q1 스토어: 새 문의 → 같은 이벤트 → 처리 중 → 같은 버전 완료(충돌) → 낮은 버전(기록만) → 더 높은 버전 손님 글(반영 · 충돌 풀림)
  const first = await hook("store", q("q1"), 1, "waiting", "applied", {
    body: "웹훅 첫 글입니다",
  })
  await hook("store", q("q1"), 1, "waiting", "replay", {
    eventId: first,
    body: "웹훅 첫 글입니다",
  })
  await hook("store", q("q1"), 2, "in_progress", "applied")
  await hook("store", q("q1"), 2, "done", "conflict")
  await hook("store", q("q1"), 1, "waiting", "stale")
  await hook("store", q("q1"), 3, "waiting", "applied", {
    body: "아직 답을 못 받았습니다",
  })
  // q2 이메일: 새 문의 → 완료 → 전이 표 밖(완료 → 처리 중) → 같은 버전 같은 상태
  await hook("email", q("q2"), 1, "waiting", "applied", {
    body: "이메일 첫 글입니다",
  })
  await hook("email", q("q2"), 2, "done", "applied")
  await hook("email", q("q2"), 3, "in_progress", "not_allowed")
  await hook("email", q("q2"), 2, "done", "same")
  // q3 스토어: 같은 이벤트 둘을 함께 — 하나만 기록 · 글 하나
  const twin = `${MARK}${tag}-twin`
  const twinRaw = JSON.stringify({
    eventId: twin,
    inquiryId: q("q3"),
    version: 1,
    status: "waiting",
    sentAt: new Date().toISOString(),
    customer: { name: "SQL 사례 손님" },
    subject: "SQL 사례 문의",
    body: "함께 온 첫 글입니다",
  })
  const sig = signatureHeader(
    Buffer.from(secrets.store, "utf8"),
    Math.floor(Date.now() / 1000),
    twinRaw,
  )
  const both = await Promise.all(
    [0, 1].map(() =>
      fetch(`${url}/hooks/store/${seedData.hooks.a}`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-signature": sig },
        body: twinRaw,
      }).then(async (r) => ({ status: r.status, text: await r.text() })),
    ),
  )
  must(
    both.every((b) => b.status === 200 && b.text === '{"result":"applied"}'),
    "같은 이벤트 둘",
  )
  events.push({
    tenant: "a",
    channel: "store",
    inquiryId: q("q3"),
    eventId: twin,
    version: 1,
    status: "waiting",
    result: "applied",
  })
  // q4 스토어: 충돌을 풀지 않고 남김
  await hook("store", q("q4"), 1, "waiting", "applied", {
    body: "남겨 둘 충돌의 첫 글",
  })
  await hook("store", q("q4"), 2, "in_progress", "applied")
  const open = await hook("store", q("q4"), 2, "done", "conflict")

  return {
    events,
    openReviews: [
      {
        inquiryId: q("q4"),
        version: 2,
        current: "in_progress",
        incoming: "done",
        eventId: open,
      },
    ],
    widget: { conversationId, sends: 2 },
    agent: { conversationId, sends: 2 },
  }
}

/** docs/sql/*.sql → 쿼리 목록(파일 이름 차례) @returns {Query[]} */
export function readQueries(dir = SQL_DIR) {
  /** @type {Query[]} */
  const out = []
  for (const f of readdirSync(dir)
    .filter((x) => x.endsWith(".sql"))
    .sort()) {
    const text = readFileSync(join(dir, f), "utf8")
    for (const part of text.split(/^-- name: /m).slice(1)) {
      const name = part.slice(0, part.indexOf("\n")).trim()
      const expect = part.match(/^-- expect: (none|list)\s*$/m)?.[1]
      if (!expect)
        throw new Error(`${f} ${name}: 「-- expect: none | list」 없음`)
      out.push({
        file: f,
        name,
        expect: /** @type {"none" | "list"} */ (expect),
        sql: part.slice(part.indexOf("\n") + 1).trim(),
      })
    }
  }
  return out
}

/**
 * 쿼리를 그대로 돌림 — DB 파일이면 읽기 전용으로 열고 닫음 · 연결이면 그 연결에서(시험이 주입한 줄을 트랜잭션 안에서 보려고)
 * @param {string | DatabaseSync} target @param {Query[]} [queries] @returns {QueryResult[]}
 */
export function runQueries(target, queries = readQueries()) {
  const db =
    typeof target === "string"
      ? new DatabaseSync(target, { readOnly: true })
      : target
  try {
    return queries.map((q) => ({
      ...q,
      rows: /** @type {Record<string, unknown>[]} */ (db.prepare(q.sql).all()),
    }))
  } finally {
    if (typeof target === "string") db.close()
  }
}

/**
 * 판정 — none은 0줄 · list는 장면이 보낸 것과 같음
 * @param {QueryResult[]} results @param {Scenario} sc
 * @returns {{ name: string, file: string, ok: boolean, why: string }[]}
 */
export function judge(results, sc) {
  const mine = (/** @type {Record<string, unknown>} */ r) =>
    String(r.inquiry_id ?? "").startsWith(MARK)
  return results.map((r) => {
    if (r.expect === "none")
      return {
        name: r.name,
        file: r.file,
        ok: r.rows.length === 0,
        why: `${r.rows.length}줄(기대 0줄)`,
      }
    if (r.name === "events-by-inquiry") {
      const got = r.rows
        .filter(mine)
        .map(
          (x) =>
            `${x.channel} ${x.inquiry_id} ${x.event_id} v${x.version} ${x.status} ${x.result}`,
        )
      const want = sc.events.map(
        (e) =>
          `${e.channel} ${e.inquiryId} ${e.eventId} v${e.version} ${e.status} ${e.result}`,
      )
      const same =
        JSON.stringify([...got].sort()) === JSON.stringify([...want].sort())
      return {
        name: r.name,
        file: r.file,
        ok: same,
        why: `장면 줄 ${got.length} · 보낸 이벤트(같은 이벤트 다시 뺌) ${want.length}${same ? " · 줄마다 같음" : " · 다름"}`,
      }
    }
    if (r.name === "open-reviews") {
      const got = r.rows
        .filter(mine)
        .map(
          (x) =>
            `${x.inquiry_id} v${x.version} ${x.current_status}→${x.incoming_status} ${x.event_id}`,
        )
      const want = sc.openReviews.map(
        (o) =>
          `${o.inquiryId} v${o.version} ${o.current}→${o.incoming} ${o.eventId}`,
      )
      const same = JSON.stringify(got) === JSON.stringify(want)
      return {
        name: r.name,
        file: r.file,
        ok: same,
        why: `장면 충돌 ${got.length} · 남긴 충돌 ${want.length}${same ? " · 같음" : " · 다름"}`,
      }
    }
    return {
      name: r.name,
      file: r.file,
      ok: false,
      why: "list 쿼리인데 견줄 장면 값이 없음 — judge에 더할 것",
    }
  })
}
