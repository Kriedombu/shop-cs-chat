// API 문지기(docs/spec/api.md 「공통 규칙」 · 결정 D-009)
//   상태를 바꾸는 요청(POST)은 차례대로: ① Origin 있고 서버 출처와 같음(403 origin_rejected) ② JSON 본문(415 json_only)
//   ③ 세션(401 unauthenticated) ④ 빈도 한도(429 rate_limited + Retry-After) ⑤ 입력 검사(400 invalid + fields)
//   거절은 아무것도 바꾸지 않는다 — 처리 함수는 이 다섯을 모두 지난 뒤에만 돈다
//   고객사는 세션 행의 tenant_id만 — 본문 · 주소 · 머리글의 고객사 값은 읽지 않는다(T-16)
import { randomUUID } from "node:crypto"
import express from "express"
import { COPY } from "../copy.js"
import { sha256 } from "./ids.js"

export const SESSION_COOKIE = "__Host-sid"
/** 세션 수명(초) — 로그인부터 12시간 · 늘리지 않음(README 정한 값) */
export const SESSION_MAX_AGE = 43_200

/**
 * @typedef {keyof typeof COPY.errors} ErrorType
 * @typedef {{ tokenHash: string, agentId: string, agentName: string, tenantId: string, tenantName: string }} Session
 * @typedef {import("express").Request & { requestId: string, session?: Session, input?: any }} Req
 */

/**
 * 오류 응답 — 본문 { error, message } (+ fields · retryAfter)
 * @param {import("express").Response} res
 * @param {number} status
 * @param {ErrorType} error
 * @param {Record<string, unknown>} [extra]
 */
export function fail(res, status, error, extra = {}) {
  res.status(status).json({ error, message: COPY.errors[error], ...extra })
}

/** 요청 ID — 꼴이 맞는 x-request-id는 그대로, 아니면 서버가 만든다. 응답 머리글에도 단다 */
const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/
/** 요청에 붙이는 값(요청 ID · 세션 · 검사한 입력) @param {import("express").Request} req @param {Partial<Req>} v */
export const attach = (req, v) => Object.assign(req, v)

/** @param {import("express").Request} req @param {import("express").Response} res @param {import("express").NextFunction} next */
export function requestId(req, res, next) {
  const got = req.get("x-request-id")
  const id = got && REQUEST_ID.test(got) ? got : randomUUID()
  attach(req, { requestId: id })
  res.set("x-request-id", id)
  next()
}

/** @param {string | undefined} header @param {string} name */
export function cookieOf(header, name) {
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=")
    if (i > 0 && part.slice(0, i).trim() === name)
      return part.slice(i + 1).trim()
  }
  return undefined
}

/** @param {string} token */
export const sessionCookie = (token) =>
  `${SESSION_COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_MAX_AGE}`
export const clearedSessionCookie = () =>
  `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`

/**
 * 쿠키의 세션 — 해시로 찾고 만료는 읽을 때 판정(data-model.md 「상담원」)
 * @param {import("node:sqlite").DatabaseSync} db
 * @param {string | undefined} cookieHeader
 * @param {number} now
 * @returns {Session | null}
 */
export function loadSession(db, cookieHeader, now) {
  const token = cookieOf(cookieHeader, SESSION_COOKIE)
  if (!token) return null
  const row = /** @type {any} */ (
    db
      .prepare(
        `SELECT s.token_hash, s.agent_id, s.tenant_id, a.name AS agent_name, t.name AS tenant_name
         FROM agent_session s JOIN agent a ON a.id = s.agent_id JOIN tenant t ON t.id = s.tenant_id
         WHERE s.token_hash = ? AND s.expires_at > ?`,
      )
      .get(sha256(token), new Date(now).toISOString())
  )
  if (!row) return null
  return {
    tokenHash: row.token_hash,
    agentId: row.agent_id,
    agentName: row.agent_name,
    tenantId: row.tenant_id,
    tenantName: row.tenant_name,
  }
}

/**
 * 빈도 한도 — 열쇠마다 고정 1분 창(README 정한 값). 메모리에만 둔다(인스턴스 하나 — 원문 4장 1번)
 * @param {{ max: number, windowMs?: number, now: () => number }} o
 */
export function createLimiter({ max, windowMs = 60_000, now }) {
  /** @type {Map<string, { count: number, resetAt: number }>} */
  const seen = new Map()
  return {
    /** @param {string} key @returns {number} 0이면 지나감 · 아니면 다시 시도까지 초 */
    hit(key) {
      const t = now()
      if (seen.size > 10_000)
        for (const [k, v] of seen) if (v.resetAt <= t) seen.delete(k)
      let w = seen.get(key)
      if (!w || w.resetAt <= t) {
        w = { count: 0, resetAt: t + windowMs }
        seen.set(key, w)
      }
      w.count++
      return w.count > max ? Math.max(1, Math.ceil((w.resetAt - t) / 1000)) : 0
    },
  }
}

/**
 * 입력 검사기 — 본문 칸마다 검사 함수(값 → 맞으면 true). 모르는 칸 · 빠진 칸 · 틀린 꼴은 그 칸 이름을 fields에
 * @typedef {Record<string, (v: unknown) => boolean>} Shape
 * @param {unknown} body
 * @param {Shape} shape
 * @returns {string[]} 틀린 칸 이름(빈 배열이면 통과)
 */
export function invalidFields(body, shape) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return ["body"]
  const b = /** @type {Record<string, unknown>} */ (body)
  const bad = Object.keys(b).filter((k) => !(k in shape))
  for (const [k, ok] of Object.entries(shape)) if (!ok(b[k])) bad.push(k)
  return [...new Set(bad)]
}

/**
 * 상태를 바꾸는 라우트의 문지기 — POST 라우트는 모두 이것을 처리 함수 앞에 둔다(시험: test/server/routes.test.mjs)
 * @param {{
 *   appOrigin: string,
 *   db: () => import("node:sqlite").DatabaseSync,
 *   now: () => number,
 *   session: boolean,
 *   limit?: { limiter: ReturnType<typeof createLimiter>, key: (req: Req) => string },
 *   shape: Shape,
 * }} o
 * @returns {import("express").RequestHandler[]}
 */
export function guard({ appOrigin, db, now, session, limit, shape }) {
  const json = express.json({ type: () => true, limit: "64kb", strict: true })
  return [
    (req, res, next) => {
      // ① 출처 — 없거나 다르면 거절(브라우저 밖 프로그램은 꾸밀 수 있으므로 인증이 아님 — 아래 단계가 따로 막음)
      if (req.get("origin") !== appOrigin)
        return fail(res, 403, "origin_rejected")
      // ② JSON 본문만 — 폼 · text/plain은 브라우저가 사전 요청 없이 보낼 수 있는 꼴이라 막는다
      if (!req.is("application/json")) return fail(res, 415, "json_only")
      next()
    },
    (req, res, next) => {
      // ③ 세션 — 본문을 읽기 전에(세션 없는 요청의 본문은 열지 않음)
      if (session) {
        const s = loadSession(db(), req.get("cookie"), now())
        if (!s) return fail(res, 401, "unauthenticated")
        attach(req, { session: s })
      }
      // ④ 빈도 한도
      if (limit) {
        const wait = limit.limiter.hit(limit.key(/** @type {Req} */ (req)))
        if (wait) {
          res.set("Retry-After", String(wait))
          return fail(res, 429, "rate_limited", { retryAfter: wait })
        }
      }
      next()
    },
    json,
    (req, res, next) => {
      // ⑤ 입력 검사 — 모르는 칸 · 빠진 칸 · 틀린 꼴 · 길이
      const fields = invalidFields(req.body, shape)
      if (fields.length) return fail(res, 400, "invalid", { fields })
      attach(req, { input: req.body })
      next()
    },
  ]
}

/**
 * 읽기 라우트의 세션 확인(GET) — 없으면 401
 * @param {{ db: () => import("node:sqlite").DatabaseSync, now: () => number }} o
 * @returns {import("express").RequestHandler}
 */
export function requireSession({ db, now }) {
  return (req, res, next) => {
    const s = loadSession(db(), req.get("cookie"), now())
    if (!s) return fail(res, 401, "unauthenticated")
    attach(req, { session: s })
    next()
  }
}

/**
 * JSON 본문을 읽지 못함(꼴 틀림 · 64KB 넘음) → 400 invalid · 그 밖 오류 → 500 internal(로그에 요청 ID)
 * @param {import("./log.js").Log} log
 * @returns {import("express").ErrorRequestHandler}
 */
export function errorHandler(log) {
  return (err, req, res, next) => {
    const type = /** @type {{ type?: string }} */ (err)?.type
    if (type === "entity.parse.failed" || type === "entity.too.large")
      return fail(res, 400, "invalid", { fields: ["body"] })
    log.error("api.internal", "처리 중 오류", {
      requestId: /** @type {Req} */ (req).requestId,
      tenantId: /** @type {Req} */ (req).session?.tenantId ?? null,
      errorType: "internal",
      error: err instanceof Error ? err.message : String(err),
    })
    if (res.headersSent) return next(err)
    fail(res, 500, "internal")
  }
}
