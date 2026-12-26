// 시험이 앱을 이 프로세스 안에 띄우는 곳 — 채운 DB · 실제 HTTP(listen(0)) · 서버 출처는 가짜 출처 하나(ORIGIN)
// 시각(now)과 시드를 시험이 바꿀 수 있다. 띄운 앱은 파일 끝(after)에 모두 닫는다
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after } from "node:test"
import { createApp } from "../../src/server/app.js"
import { createBoot } from "../../src/server/boot.js"
import { SESSION_COOKIE } from "../../src/server/gate.js"
import { TENANT_CONVERSATION_MAX } from "../../src/server/widget.js"

/** 시험의 서버 출처 — 상태를 바꾸는 요청은 이 Origin을 단다 */
export const ORIGIN = "http://app.test"

const TMP = mkdtempSync(join(tmpdir(), "scs-app-"))
/** @type {Set<() => Promise<void>>} */
const live = new Set()
after(async () => {
  for (const close of live) await close()
  rmSync(TMP, { recursive: true, force: true })
})
let n = 0

/**
 * 로그는 버린다 — log를 주면 그쪽으로(토큰이 로그에 없는지 보는 시험 — T-50)
 * ai — 답변 후보 모드(기본 모의 · 실제 모드 시험은 가짜 모델 서버 주소 — test/helpers/fake-anthropic.mjs)
 * webhook — 웹훅 비밀 · 시험 손잡이 · 발신기 주소(test/helpers/hook.mjs — 비밀은 실행마다 무작위)
 * @param {{ stream?: import("../../src/server/stream.js").StreamTuning, seed?: (db: import("node:sqlite").DatabaseSync) => Promise<void>, now?: () => number, log?: { info: (...a: any[]) => void, error: (...a: any[]) => void }, ai?: import("../../src/server/ai/config.js").AiConfig, webhook?: Parameters<typeof createApp>[0]["webhook"] }} [o]
 */
export async function startApp(o = {}) {
  const log = o.log ?? { info: () => {}, error: () => {} }
  const boot = createBoot({
    dbPath: join(TMP, `db-${++n}.sqlite`),
    log,
    ...(o.seed ? { seed: o.seed } : {}),
  })
  await boot.fill()
  boot.open()
  const server = createApp({
    boot,
    appOrigin: ORIGIN,
    log,
    ...(o.now ? { now: o.now } : {}),
    ...(o.stream ? { stream: o.stream } : {}),
    ...(o.ai ? { ai: o.ai } : {}),
    ...(o.webhook ? { webhook: o.webhook } : {}),
  }).listen(0, "127.0.0.1")
  await new Promise((r) => server.once("listening", r))
  // 놀던 연결을 시험 길이보다 오래 쥠(시험 위생 ⑯) — 앱이 시험과 같은 프로세스라, 시험이 이벤트 루프를 막는 동안(동기 SQLite 등)
  //   서버의 keep-alive 타이머(기본 5초 + 여유 1초)도 밀렸다가 루프가 풀리는 순간 다음 요청과 부딪혀 ECONNRESET이 난다
  //   (CI 692baa4 T-57 — 1,000줄을 줄마다 커밋해 6초 · 주입: 채우기 뒤 6.2초 막으면 옛 꼴 빨강). 닫을 때는 closeAllConnections로 끊음
  server.keepAliveTimeout = 30_000
  const addr = /** @type {import("node:net").AddressInfo} */ (server.address())
  const base = `http://127.0.0.1:${addr.port}`
  const close = () =>
    new Promise((r) => {
      live.delete(close)
      server.closeAllConnections()
      server.close(() => {
        boot.close()
        r(undefined)
      })
    })
  live.add(close)

  /**
   * @param {string} path
   * 넘겨주기(302)는 따라가지 않는다 — 시험이 Location을 본다
   * @param {{ cookie?: string, headers?: Record<string, string> }} [opt]
   */
  const get = (path, opt = {}) =>
    fetch(base + path, {
      redirect: "manual",
      headers: {
        ...(opt.cookie ? { cookie: opt.cookie } : {}),
        ...opt.headers,
      },
    })

  /**
   * 상태를 바꾸는 요청 — 기본은 서버 출처 · JSON. origin: null이면 Origin 머리글을 빼고, type으로 본문 꼴을 바꾼다
   * @param {string} path
   * @param {unknown} body
   * @param {{ cookie?: string, origin?: string | null, type?: string, raw?: string, headers?: Record<string, string> }} [opt]
   */
  const post = (path, body, opt = {}) => {
    /** @type {Record<string, string>} */
    const headers = {
      "content-type": opt.type ?? "application/json",
      ...(opt.cookie ? { cookie: opt.cookie } : {}),
      ...opt.headers,
    }
    const origin = opt.origin === undefined ? ORIGIN : opt.origin
    if (origin !== null) headers.origin = origin
    return fetch(base + path, {
      method: "POST",
      headers,
      body: opt.raw ?? JSON.stringify(body),
    })
  }

  /** 데모 계정으로 로그인 → 쿠키 글(`__Host-sid=<토큰>`) @param {string} account */
  const login = async (account) => {
    const r = await post("/api/session", { account })
    if (r.status !== 200) throw new Error(`로그인 실패 ${r.status}`)
    return cookieFrom(r)
  }

  return { base, boot, db: () => boot.db, get, post, login, close }
}

/**
 * 고객사 대화를 한도(TENANT_CONVERSATION_MAX)까지 채움 — 한 트랜잭션(시험 위생 ⑯: 줄마다 커밋하면 CI 디스크에서 fsync 1,000번에 몇 초 · CI 692baa4 6초)
 * @param {import("node:sqlite").DatabaseSync} db @param {string} tenant
 */
export function fillConversations(db, tenant) {
  const have = Number(
    /** @type {{ n: number }} */ (
      db
        .prepare("SELECT count(*) AS n FROM conversation WHERE tenant_id = ?")
        .get(tenant)
    ).n,
  )
  const insert = db.prepare(
    `INSERT INTO conversation (id, tenant_id, channel, status, customer_label, visitor_id, external_id, subject, state_version, unread, tag, tag_state, created_at, last_message_at)
     VALUES (?, ?, 'email', 'waiting', 'x', NULL, ?, NULL, 1, 0, 'other', 'done', ?, ?)`,
  )
  const at = new Date().toISOString()
  db.exec("BEGIN")
  try {
    for (let i = have; i < TENANT_CONVERSATION_MAX; i++)
      insert.run(`c_fill${tenant}${i}`, tenant, `mail-${tenant}-${i}`, at, at)
    db.exec("COMMIT")
  } catch (e) {
    db.exec("ROLLBACK")
    throw e
  }
}

/** 응답의 Set-Cookie에서 세션 쿠키 글만 @param {Response} r */
export function cookieFrom(r) {
  const set = r.headers.get("set-cookie") ?? ""
  const m = set.match(new RegExp(`${SESSION_COOKIE}=([^;]*)`))
  if (!m) throw new Error("세션 쿠키 없음")
  return `${SESSION_COOKIE}=${m[1]}`
}

/** 쿠키 글의 토큰 @param {string} cookie */
export const tokenOf = (cookie) => cookie.slice(cookie.indexOf("=") + 1)

/** 표의 줄 수 @param {import("node:sqlite").DatabaseSync} db @param {string} table */
export const count = (db, table) =>
  Number(
    /** @type {{ n: number }} */ (
      db.prepare(`SELECT count(*) AS n FROM ${table}`).get()
    ).n,
  )

/** 고객사의 대화 하나(조건) @param {import("node:sqlite").DatabaseSync} db @param {string} tenant @param {string} [where] */
export const conversationOf = (db, tenant, where = "1") =>
  /** @type {any} */ (
    db
      .prepare(
        `SELECT * FROM conversation WHERE tenant_id = ? AND ${where} ORDER BY last_message_at DESC LIMIT 1`,
      )
      .get(tenant)
  )
