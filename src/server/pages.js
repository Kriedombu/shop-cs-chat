// 상담 인박스 화면 — HTML 껍데기 · 정적 파일 · 보안 머리글(순서 B3 · 계획 3-D · 설계 결정 S2)
// 서버는 쪽 껍데기만 주고 쪽 스크립트(src/public/app)가 API로 그린다(빌드 없음 · 결정 D-001).
// 세션 없이 /inbox*를 열면 /login?next=<경로>로 — 돌아올 주소는 /inbox로 시작할 때만 쓴다(열린 이동 막음 · 쪽 스크립트도 다시 확인)
//   세션 쿠키는 있는데 서버가 모르면(만료 · 로그아웃한 다른 탭 · 서버가 다시 뜸) `&ended=1` — 로그인 화면이 「세션이 끝났습니다」 띠(SC-1)
// 위젯(순서 B4): /embed.js(iframe을 끼우는 스크립트 한 줄) · /w/<공개 식별자>(iframe 문서 — 고객사 허용 출처로 frame-ancestors · no-store · T-38 · T-55)
import express from "express"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { COPY } from "../copy.js"
import { cookieOf, loadSession, SESSION_COOKIE } from "./gate.js"
import { originsOf, tenantOfWidget } from "./widget.js"

const PUBLIC = fileURLToPath(new URL("../public", import.meta.url))
const APP = fileURLToPath(new URL("../public/app", import.meta.url))
const WIDGET = fileURLToPath(new URL("../public/widget", import.meta.url))
/** 화면 글 파일이 놓인 폴더 — sendFile은 root와 함께(절대 경로만 주면 경로에 점 폴더가 있을 때 404 — send의 dotfiles 「무시」 · 재현 실행기 worktree에서 드러남) */
const SRC = fileURLToPath(new URL("..", import.meta.url))
/** Pretendard 가변 글꼴(패키지 pretendard · 결정 D-029) — 제품 화면 /font · 견본 /public/font */
export const FONT_DIR = fileURLToPath(
  new URL(
    "../../node_modules/pretendard/dist/web/variable/woff2",
    import.meta.url,
  ),
)

/**
 * 문서 틀의 자리 `{{이름}}`을 모두 채움 — 같은 자리가 여럿이어도 모두 · 모르는 자리는 던짐(채우지 않은 자리가 화면에 나가지 않게)
 * @param {string} template @param {Record<string, string>} values
 */
export function fill(template, values) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, k) => {
    if (!(k in values)) throw new Error(`문서 틀에 모르는 자리: ${k}`)
    return values[k]
  })
}

/** 자기 출처만 쓰는 CSP 지시어 — 틀로 넣는 쪽(frame-ancestors)만 화면마다 다르다 */
const CSP_BASE = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
]

/** 위젯 문서의 CSP — 그 고객사의 허용 출처만 틀로 넣을 수 있다(api.md 「위젯 문서」) @param {string[]} origins */
export const widgetCsp = (origins) =>
  [
    ...CSP_BASE,
    `frame-ancestors ${origins.length ? origins.join(" ") : "'none'"}`,
  ].join("; ")

/** HTML 속성 값 — 허용 출처 · 고객사 이름을 문서에 실을 때 @param {string} v */
const attr = (v) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** 자바스크립트 꺼짐 안내 — 문서 틀의 `{{noscript}}`(T-207) */
const NOSCRIPT = attr(COPY.server.noScript)

/** 화면 · API 응답에 거는 보안 머리글(장부 · 계획 3-D) — 스크립트 · 글꼴 · 요청은 자기 출처만 · 다른 쪽이 틀로 넣지 못함 */
export const SECURITY_HEADERS = {
  "Content-Security-Policy": [...CSP_BASE, "frame-ancestors 'none'"].join("; "),
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
}

/** 돌아올 주소 — 인박스 쪽만(다른 출처 · //로 시작하는 주소는 버림) · 거르기 쿼리는 영숫자 · `_` · `-` · `=` · `&`만(README N37) @param {string} path */
export const safeNext = (path) =>
  /^\/inbox(\/c\/[A-Za-z0-9_-]+|\/mock-channel|\/returns(\/[A-Za-z0-9_-]+)?|\/deposits)?(\?[A-Za-z0-9_=&-]*)?$/.test(
    path,
  )
    ? path
    : "/inbox"

/**
 * @param {import("express").Express} app
 * @param {{ db: () => import("node:sqlite").DatabaseSync, now: () => number, retryScale?: number }} o
 *   retryScale — 위젯 · 인박스 다시 붙기 간격 배수(시험 손잡이 STREAM_RETRY_SCALE — 운영은 늘 1)
 */
export function mountPages(app, { db, now, retryScale = 1 }) {
  app.get("/", (_req, res) => res.redirect(302, "/inbox"))
  // 로그인 문서는 자바스크립트 꺼짐 안내만 채움(T-207)
  const loginHtml = fill(readFileSync(`${APP}/login.html`, "utf8"), {
    noscript: NOSCRIPT,
  })
  app.get("/login", (_req, res) => {
    res.set("Cache-Control", "no-store")
    res.type("html").send(loginHtml)
  })
  // 인박스 문서는 다시 붙기 간격 배수를 실음(위젯 문서와 같은 손잡이 — 운영은 1)
  const inboxHtml = fill(readFileSync(`${APP}/inbox.html`, "utf8"), {
    retry: attr(String(retryScale)),
    noscript: NOSCRIPT,
  })
  app.get(
    [
      "/inbox",
      "/inbox/c/:id",
      "/inbox/mock-channel",
      // 처리 건 · 입금 대조(B13 · 결정 D-050 R12)
      "/inbox/returns",
      "/inbox/returns/:id",
      "/inbox/deposits",
    ],
    (req, res) => {
      const s = loadSession(db(), req.headers.cookie, now())
      res.set("Cache-Control", "no-store")
      if (s) return res.type("html").send(inboxHtml)
      const ended = cookieOf(req.headers.cookie, SESSION_COOKIE)
        ? "&ended=1"
        : ""
      res.redirect(
        302,
        `/login?next=${encodeURIComponent(safeNext(req.originalUrl))}${ended}`,
      )
    },
  )

  // 위젯 — 스크립트 한 줄이 부르는 파일은 고객사마다 같아 잠깐 캐시해도 된다(api.md) · iframe 문서는 고객사마다 머리글이 달라 저장하지 않는다
  // iframe의 접근 이름은 화면 글 파일에서(쇼핑몰 페이지 쪽 파일에 한글 글을 두지 않음 — 문구 검사)
  const embedJs = readFileSync(`${WIDGET}/embed.js`, "utf8").replaceAll(
    '"{{title}}"',
    JSON.stringify(COPY.widget.frameTitle),
  )
  app.get("/embed.js", (_req, res) => {
    res.set("Cache-Control", "public, max-age=300")
    res.type("text/javascript").send(embedJs)
  })
  const widgetHtml = readFileSync(`${WIDGET}/widget.html`, "utf8")
  app.get("/w/:widgetId", (req, res) => {
    res.set("Cache-Control", "no-store")
    const tenant = tenantOfWidget(db(), String(req.params.widgetId))
    if (!tenant)
      return res
        .status(404)
        .type("text/plain; charset=utf-8")
        .send(COPY.server.notFound)
    const origins = originsOf(db(), tenant.id)
    res.set("Content-Security-Policy", widgetCsp(origins))
    res.type("html").send(
      fill(widgetHtml, {
        origins: attr(origins.join(" ")),
        tenant: attr(tenant.name),
        retry: attr(String(retryScale)),
        noscript: NOSCRIPT,
      }),
    )
  })

  // 쪽 스크립트 · 부품 · 테마 · 화면 글 · 글꼴(견본과 같은 파일 — 결정 D-034)
  app.get("/copy.js", (_req, res) =>
    res.type("text/javascript").sendFile("copy.js", { root: SRC }),
  )
  app.use("/font", express.static(FONT_DIR))
  app.use(express.static(PUBLIC, { index: false }))
}
