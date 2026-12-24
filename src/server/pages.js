// 상담 인박스 화면 — HTML 껍데기 · 정적 파일 · 보안 머리글(순서 B3 · 계획 3-D · 설계 결정 S2)
// 서버는 쪽 껍데기만 주고 쪽 스크립트(src/public/app)가 API로 그린다(빌드 없음 · 결정 D-001).
// 세션 없이 /inbox*를 열면 /login?next=<경로>로 — 돌아올 주소는 /inbox로 시작할 때만 쓴다(열린 이동 막음 · 쪽 스크립트도 다시 확인)
import express from "express"
import { fileURLToPath } from "node:url"
import { loadSession } from "./gate.js"

const PUBLIC = fileURLToPath(new URL("../public", import.meta.url))
const APP = fileURLToPath(new URL("../public/app", import.meta.url))
const COPY_FILE = fileURLToPath(new URL("../copy.js", import.meta.url))
/** Pretendard 가변 글꼴(패키지 pretendard · 결정 D-029) — 제품 화면 /font · 견본 /public/font */
export const FONT_DIR = fileURLToPath(
  new URL(
    "../../node_modules/pretendard/dist/web/variable/woff2",
    import.meta.url,
  ),
)

/** 화면 · API 응답에 거는 보안 머리글(장부 · 계획 3-D) — 스크립트 · 글꼴 · 요청은 자기 출처만 · 다른 쪽이 틀로 넣지 못함 */
export const SECURITY_HEADERS = {
  "Content-Security-Policy": [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; "),
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
}

/** 돌아올 주소 — 인박스 쪽만(다른 출처 · //로 시작하는 주소는 버림) @param {string} path */
export const safeNext = (path) =>
  /^\/inbox(\/c\/[A-Za-z0-9_-]+)?$/.test(path) ? path : "/inbox"

/**
 * @param {import("express").Express} app
 * @param {{ db: () => import("node:sqlite").DatabaseSync, now: () => number }} o
 */
export function mountPages(app, { db, now }) {
  const page =
    (/** @type {string} */ file) =>
    (
      /** @type {import("express").Request} */ _req,
      /** @type {import("express").Response} */ res,
    ) => {
      res.set("Cache-Control", "no-store")
      res.sendFile(file, { root: APP })
    }

  app.get("/", (_req, res) => res.redirect(302, "/inbox"))
  app.get("/login", page("login.html"))
  app.get(["/inbox", "/inbox/c/:id"], (req, res) => {
    const s = loadSession(db(), req.headers.cookie, now())
    if (s) return page("inbox.html")(req, res)
    res.set("Cache-Control", "no-store")
    res.redirect(302, `/login?next=${encodeURIComponent(safeNext(req.path))}`)
  })

  // 쪽 스크립트 · 부품 · 테마 · 화면 글 · 글꼴(견본과 같은 파일 — 결정 D-034)
  app.get("/copy.js", (_req, res) =>
    res.type("text/javascript").sendFile(COPY_FILE),
  )
  app.use("/font", express.static(FONT_DIR))
  app.use(express.static(PUBLIC, { index: false }))
}
