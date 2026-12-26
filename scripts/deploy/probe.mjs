// 배포 뒤 확인의 HTTP 몫(check:deploy after — T-120 D1 · D3 · D6 · 서명 없는 웹훅 · T-121 · T-56) — 결정 D-045
//   공개 주소(target.mjs)에도, 로컬 서버(test/server/deploy-probe.test.mjs — 판정 장치가 거짓 초록이 아닌지)에도 같은 함수를 돌린다
//   만든 자료: 글에 「[배포 확인]」을 붙이고 끝에 완료로 닫음 · 바꾼 것은 줄로 남김(A 꼴 27 · 61 — 운영 확인이 데이터를 바꾸고 안 되돌림)
import { randomUUID } from "node:crypto"
import seed from "../../src/server/seed-data.json" with { type: "json" }
import { headerProblems, shopProblems, statusProblems } from "./judge.mjs"

export const MARK = "[배포 확인]"
const TENANTS = /** @type {const} */ (["a", "b"])

/**
 * @typedef {{ server: string, shops: { a: string, b: string }, selfSigned?: boolean }} Base
 * @typedef {{ status: number, headers: Headers, json: any, text: string, setCookie: string[] }} Reply
 * @typedef {{ problems: string[], notes: string[], changed: string[] }} Report
 */

/**
 * node fetch는 `*.localhost`를 풀지 못함(Chrome은 스스로 루프백으로 — 로컬 쇼핑몰 출처 README N16) → 로컬 확인 때만 127.0.0.1로. 운영 주소는 그대로
 * @param {string} url
 */
export const loopback = (url) =>
  url.replace(/^(https?:\/\/)[^/:]+\.localhost(?=[:/]|$)/, "$1127.0.0.1")

/** 작은 쿠키 통(이름 → 값) — 운영은 __Host- 쿠키라 Secure지만 node fetch는 스스로 싣지 않으므로 직접 */
export function cookieJar() {
  /** @type {Map<string, string>} */
  const c = new Map()
  return {
    header: () => [...c].map(([k, v]) => `${k}=${v}`).join("; "),
    /** @param {string[]} setCookie */
    take(setCookie) {
      for (const sc of setCookie) {
        const kv = sc.split(";")[0]
        const i = kv.indexOf("=")
        const k = kv.slice(0, i).trim()
        const v = kv.slice(i + 1)
        if (!v || /max-age=0/i.test(sc)) c.delete(k)
        else c.set(k, v)
      }
    },
    has: (/** @type {string} */ k) => c.has(k),
  }
}

/**
 * 서버에 한 번 — 상태를 바꾸는 요청은 Origin을 서버 출처로(api.md 공통 규칙 1) · 한도 20초
 * @param {Base} base @param {string} path
 * @param {{ method?: string, body?: unknown, raw?: string, jar?: ReturnType<typeof cookieJar>, origin?: string | null, headers?: Record<string, string>, type?: string }} [o]
 * @returns {Promise<Reply>}
 */
export async function call(base, path, o = {}) {
  const method = o.method ?? "GET"
  /** @type {Record<string, string>} */
  const h = { ...o.headers }
  const ck = o.jar?.header()
  if (ck) h.cookie = ck
  const origin = o.origin === undefined ? base.server : o.origin
  if (method !== "GET" && origin) h.origin = origin
  const body =
    o.raw ?? (o.body === undefined ? undefined : JSON.stringify(o.body))
  if (body !== undefined) h["content-type"] = o.type ?? "application/json"
  const res = await fetch(base.server + path, {
    method,
    headers: h,
    body,
    redirect: "manual",
    signal: AbortSignal.timeout(20_000),
  })
  const setCookie = res.headers.getSetCookie()
  o.jar?.take(setCookie)
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    // 글 응답(404 · 화면)
  }
  return { status: res.status, headers: res.headers, json, text, setCookie }
}

/** 데모 계정으로 로그인 @param {Base} base @param {"a" | "b"} t */
export async function login(base, t) {
  const jar = cookieJar()
  const r = await call(base, "/api/session", {
    method: "POST",
    body: { account: seed.agents[t].account },
    jar,
  })
  return { jar, r }
}

/** 이 세션의 대화 전부(커서를 따라) @param {Base} base @param {ReturnType<typeof cookieJar>} jar */
async function allConversations(base, jar) {
  /** @type {any[]} */
  const items = []
  let cursor = ""
  for (let i = 0; i < 50; i++) {
    const r = await call(
      base,
      `/api/inbox/conversations${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
      { jar },
    )
    if (r.status !== 200) throw new Error(`대화 목록 ${r.status}`)
    items.push(...r.json.items)
    if (!r.json.nextCursor) return items
    cursor = r.json.nextCursor
  }
  throw new Error("대화 목록 쪽이 50을 넘음")
}

/** Set-Cookie 한 줄의 속성(배포 뒤 점검 — HTTPS · Secure 쿠키) @param {string} sc */
const cookieAttrs = (sc) =>
  new Set(
    sc
      .split(";")
      .slice(1)
      .map((x) => x.trim().split("=")[0].toLowerCase()),
  )

/**
 * HTTP 몫 전부 — 문제 · 남길 줄 · 바꾼 자료
 * @param {Base} base @param {{ secure: boolean }} o secure: 운영(https)이면 쿠키 Secure · 혼합 콘텐츠까지 봄
 * @returns {Promise<Report>}
 */
export async function probe(base, o) {
  /** @type {Report} */
  const rep = { problems: [], notes: [], changed: [] }
  const P = (/** @type {string[]} */ ps) => rep.problems.push(...ps)
  /** @type {Record<string, { jar: ReturnType<typeof cookieJar>, convs: any[] }>} */
  const S = {}

  // D1 — 고객사마다 로그인 · 목록 · 대화 하나 · 시드 손님이 모두 있음
  for (const t of TENANTS) {
    const { jar, r } = await login(base, t)
    P(statusProblems(`D1 로그인 ${t}`, r.status, r.json, 200))
    if (r.status !== 200) continue
    const sid = r.setCookie.find((x) => x.startsWith("__Host-sid="))
    if (!sid) P([`D1 로그인 ${t}: 세션 쿠키 없음`])
    else if (o.secure) {
      const a = cookieAttrs(sid)
      for (const want of ["secure", "httponly", "samesite", "path"])
        if (!a.has(want)) P([`D1 세션 쿠키에 ${want} 없음`])
    }
    const convs = await allConversations(base, jar)
    S[t] = { jar, convs }
    const names = new Set(convs.map((c) => c.customer))
    const missing = seed.conversations[t]
      .map((c) => c.customer)
      .filter((n) => !names.has(n))
    if (missing.length) P([`D1 ${t}: 시드 손님 없음 ${missing.join(", ")}`])
    const one = await call(base, `/api/inbox/conversations/${convs[0].id}`, {
      jar,
    })
    P(statusProblems(`D1 대화 하나 ${t}`, one.status, one.json, 200))
    rep.notes.push(
      `D1 ${t}: 대화 ${convs.length}개(시드 ${seed.conversations[t].length}) · 첫 대화 메시지 ${one.json?.messages?.length ?? "?"}개`,
    )
  }

  // D3 — 정상과 예외 응답
  const noSession = await call(base, "/api/inbox/conversations")
  P(statusProblems("D3 세션 없음", noSession.status, noSession.json, 401))
  const nope = await call(base, `/no-such-${randomUUID().slice(0, 8)}`)
  P(statusProblems("D3 없는 주소", nope.status, null, 404))
  const noOrigin = await call(base, "/api/session", {
    method: "POST",
    body: { account: "agent-a" },
    origin: null,
  })
  P(
    statusProblems(
      "D3 Origin 없는 로그인",
      noOrigin.status,
      noOrigin.json,
      403,
      "origin_rejected",
    ),
  )
  const notJson = await call(base, "/api/session", {
    method: "POST",
    raw: "account=agent-a",
    type: "application/x-www-form-urlencoded",
  })
  P(
    statusProblems(
      "D3 JSON 아님",
      notJson.status,
      notJson.json,
      415,
      "json_only",
    ),
  )
  const bad = await call(base, "/api/session", {
    method: "POST",
    body: { account: "agent-z" },
  })
  P(statusProblems("D3 없는 계정", bad.status, bad.json, 400, "invalid"))
  // 견본은 LAYOUT_PREVIEW=1일 때만 열림(app.js · C-025) — 운영은 모두 404
  for (const path of [
    "/design/",
    "/design/wire/",
    "/design/sian/",
    "/public/ui/parts.js",
  ]) {
    const d = await call(base, path)
    P(statusProblems(`T-121 견본 ${path}`, d.status, null, 404))
  }

  // T-56 — 보안 머리글(화면 · API · 위젯 문서는 그 고객사 쇼핑몰 출처만)
  const loginPage = await call(base, "/login")
  P(headerProblems(loginPage.headers, { kind: "page" }, "T-56 /login"))
  P(headerProblems(noSession.headers, { kind: "api" }, "T-56 API"))
  for (const t of TENANTS) {
    const w = await call(base, `/w/${seed.widgets[t]}`)
    P(statusProblems(`T-121 위젯 문서 ${t}`, w.status, null, 200))
    P(
      headerProblems(
        w.headers,
        { kind: "widget", origins: [base.shops[t]] },
        `T-56 위젯 문서 ${t}`,
      ),
    )
  }

  // 쇼핑몰 둘 — 200 · 운영 서버의 위젯 스크립트 · 그 고객사 위젯 · http 섞이지 않음
  for (const t of TENANTS) {
    const res = await fetch(`${loopback(base.shops[t])}/`, {
      signal: AbortSignal.timeout(20_000),
    })
    const html = await res.text()
    P(
      shopProblems(
        res.status,
        o.secure ? html : "",
        base.server,
        seed.widgets[t],
        `쇼핑몰 ${t}`,
      ).filter((x) => o.secure || !/위젯|http:/.test(x)),
    )
  }

  // D6 — 다른 고객사 세션 · 방문자 사이 차단
  if (S.a && S.b) {
    const bConv = S.b.convs[0].id
    const cross = await call(base, `/api/inbox/conversations/${bConv}`, {
      jar: S.a.jar,
    })
    P(statusProblems("D6 A 세션으로 B 대화", cross.status, cross.json, 404))
    const crossWrite = await call(
      base,
      `/api/inbox/conversations/${bConv}/messages`,
      {
        method: "POST",
        body: { body: `${MARK} 다른 고객사`, clientId: randomUUID() },
        jar: S.a.jar,
      },
    )
    P(
      statusProblems(
        "D6 A 세션으로 B 대화에 쓰기",
        crossWrite.status,
        crossWrite.json,
        404,
      ),
    )
  }
  /** @type {{ t: "a" | "b", id: string, token: string }[]} */
  const visitors = []
  for (const t of /** @type {const} */ (["a", "a", "b"])) {
    const r = await call(base, `/api/w/${seed.widgets[t]}/conversations`, {
      method: "POST",
      body: {
        body: `${MARK} 방문자 ${visitors.length + 1}`,
        clientId: randomUUID(),
      },
    })
    P(statusProblems(`D6 방문자 새 대화 ${t}`, r.status, r.json, 201))
    if (r.status === 201) {
      visitors.push({ t, id: r.json.conversationId, token: r.json.token })
      rep.changed.push(`위젯 새 대화 ${t} ${r.json.conversationId}`)
    }
  }
  if (visitors.length === 3) {
    const [v1, v2, vb] = visitors
    const other = await call(base, `/api/w/conversations/${v2.id}/messages`, {
      method: "POST",
      body: { body: `${MARK} 남의 대화`, clientId: randomUUID() },
      headers: { authorization: `Bearer ${v1.token}` },
    })
    P(
      statusProblems(
        "D6 방문자 1 토큰으로 방문자 2 대화",
        other.status,
        other.json,
        404,
      ),
    )
    const crossTenant = await call(
      base,
      `/api/w/${seed.widgets.a}/conversations`,
      {
        method: "POST",
        body: { body: `${MARK} 다른 고객사 토큰`, clientId: randomUUID() },
        headers: { authorization: `Bearer ${vb.token}` },
      },
    )
    P(
      statusProblems(
        "D6 B 방문자 토큰으로 A 위젯",
        crossTenant.status,
        crossTenant.json,
        404,
      ),
    )
  }

  // 서명 없는 웹훅 — 400 signature_invalid · 아무것도 바뀌지 않음(대화 수 그대로)
  if (S.a) {
    const before = S.a.convs.length + visitors.filter((v) => v.t === "a").length
    for (const [what, headers] of /** @type {const} */ ([
      ["서명 없음", {}],
      ["틀린 서명", { "x-signature": `t=1,v1=${"0".repeat(64)}` }],
    ])) {
      const h = await call(base, `/hooks/store/${seed.hooks.a}`, {
        method: "POST",
        raw: JSON.stringify({ eventId: randomUUID(), inquiryId: "x" }),
        origin: null,
        headers: { ...headers },
      })
      P(
        statusProblems(
          `웹훅 ${what}`,
          h.status,
          h.json,
          400,
          "signature_invalid",
        ),
      )
    }
    const after = (await allConversations(base, S.a.jar)).length
    if (after !== before)
      P([`웹훅 거절 뒤 대화 수가 바뀜 ${before} → ${after}`])
  }

  // 모의 채널 — 새 문의 → 다시 보내기는 duplicate(R-105 웹훅 중복의 운영 몫)
  if (S.a) {
    const sent = await call(base, "/api/inbox/mock-channel/send", {
      method: "POST",
      body: { channel: "store", scenario: "new" },
      jar: S.a.jar,
    })
    P(statusProblems("모의 채널 새 문의", sent.status, sent.json, 200))
    if (sent.status === 200) {
      rep.changed.push(`모의 채널 새 문의 ${sent.json.conversationId}`)
      if (sent.json.result !== "applied")
        P([`모의 채널 새 문의 결과 ${sent.json.result} ≠ applied`])
      const replay = await call(base, "/api/inbox/mock-channel/send", {
        method: "POST",
        body: {
          channel: "store",
          scenario: "replay",
          inquiryId: sent.json.inquiryId,
        },
        jar: S.a.jar,
      })
      P(
        statusProblems(
          "모의 채널 다시 보내기",
          replay.status,
          replay.json,
          200,
        ),
      )
      if (replay.json?.result !== "duplicate")
        P([`모의 채널 다시 보내기 결과 ${replay.json?.result} ≠ duplicate`])
      visitors.push({ t: "a", id: sent.json.conversationId, token: "" })
    }
  }

  // 만든 대화는 완료로 닫음 — 다른 사람이 볼 인박스에 남기지 않음
  for (const v of visitors) {
    const s = S[v.t]
    if (!s) continue
    const r = await call(base, `/api/inbox/conversations/${v.id}/status`, {
      method: "POST",
      body: { status: "done" },
      jar: s.jar,
    })
    if (r.status === 200) rep.changed.push(`닫음(완료) ${v.id}`)
    else P([`만든 대화 닫기 ${v.id}: ${r.status}`])
  }
  return rep
}
