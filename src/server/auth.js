// 상담원 로그인 · 로그아웃 · 지금 세션(docs/spec/api.md 「상담원 로그인」 · REQ-02 · 결정 D-009)
//   토큰 = 암호용 난수 32바이트 · DB에는 SHA-256만 · 로그인마다 새 토큰(들고 온 쿠키를 이어 쓰지 않음 — T-11)
//   들고 온 쿠키가 살아 있는 세션이면 그 행은 지운다(같은 브라우저가 다른 고객사로 다시 로그인 — REQ-51) · 다른 세션은 그대로(T-12)
//   서버가 다시 뜨면 DB가 새로 채워져 세션이 모두 사라진다 → 401 → 화면은 로그인으로(T-20 · README)
import { endSessionStreams } from "./stream.js"
import { transaction } from "./db.js"
import {
  SESSION_COOKIE,
  SESSION_MAX_AGE,
  clearedSessionCookie,
  cookieOf,
  fail,
  guard,
  requireSession,
  sessionCookie,
} from "./gate.js"
import { newToken, sha256 } from "./ids.js"

/** 로그인 빈도 한도 — 주소(IP)마다 1분 20번(README 정한 값) */
export const LOGIN_LIMIT = 20

/** @typedef {import("./gate.js").Req} Req */

/** @param {import("./gate.js").Session} s */
const sessionBody = (s) => ({
  // id — 화면이 본 상담원을 스트림에 실어 보냄(다른 탭에서 다른 계정으로 다시 로그인 — E17 · T-206)
  agent: { id: s.agentId, name: s.agentName },
  tenant: { name: s.tenantName },
})

/**
 * @param {import("express").Router} api
 * @param {{ appOrigin: string, db: () => import("node:sqlite").DatabaseSync, now: () => number, limiter: ReturnType<typeof import("./gate.js").createLimiter> }} o
 */
export function mountAuth(api, { appOrigin, db, now, limiter }) {
  const base = { appOrigin, db, now }

  api.post(
    "/session",
    ...guard({
      ...base,
      auth: "none",
      limit: { limiter, key: (req) => `login:${req.ip}` },
      shape: { account: (v) => typeof v === "string" && v.length <= 64 },
    }),
    async (req, res) => {
      const { account } = /** @type {Req} */ (req).input
      const d = db()
      const agent = /** @type {any} */ (
        d
          .prepare(
            "SELECT a.id, a.tenant_id, a.name, t.name AS tenant_name FROM agent a JOIN tenant t ON t.id = a.tenant_id WHERE a.account = ?",
          )
          .get(account)
      )
      if (!agent) return fail(res, 400, "invalid", { fields: ["account"] })
      const token = newToken()
      const t = now()
      const old = cookieOf(req.get("cookie"), SESSION_COOKIE)
      await transaction(d, () => {
        if (old)
          d.prepare("DELETE FROM agent_session WHERE token_hash = ?").run(
            sha256(old),
          )
        d.prepare(
          "INSERT INTO agent_session (token_hash, agent_id, tenant_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
        ).run(
          sha256(token),
          agent.id,
          agent.tenant_id,
          new Date(t).toISOString(),
          new Date(t + SESSION_MAX_AGE * 1000).toISOString(),
        )
      })
      // 지운 옛 세션의 열린 스트림을 모두 닫음(다른 탭 포함 — 로그아웃과 같음 · E17 · T-206)
      // 까닭(결함 원인 점검 C-037 꼴 30 · 데모 A R-337): 닫지 않으면 다른 탭의 스트림이 지운 세션으로 옛 고객사 이벤트를 계속 받음
      if (old) endSessionStreams(sha256(old))
      res.set("Set-Cookie", sessionCookie(token))
      res.set("Cache-Control", "no-store")
      res.json({
        agent: { name: agent.name },
        tenant: { name: agent.tenant_name },
      })
    },
  )

  api.post(
    "/session/logout",
    ...guard({ ...base, auth: "session", shape: {} }),
    async (req, res) => {
      const s = /** @type {import("./gate.js").Session} */ (
        /** @type {Req} */ (req).session
      )
      const d = db()
      await transaction(d, () => {
        d.prepare("DELETE FROM agent_session WHERE token_hash = ?").run(
          s.tokenHash,
        )
      })
      // 그 세션의 열린 스트림을 모두 닫음(다른 탭 포함 · api.md 「인박스 스트림」)
      endSessionStreams(s.tokenHash)
      res.set("Set-Cookie", clearedSessionCookie())
      res.status(204).end()
    },
  )

  api.get("/session", requireSession({ db, now }), (req, res) => {
    res.set("Cache-Control", "no-store")
    res.json(
      sessionBody(
        /** @type {import("./gate.js").Session} */ (
          /** @type {Req} */ (req).session
        ),
      ),
    )
  })
}
