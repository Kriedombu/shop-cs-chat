// Express 앱 — 준비 끝 전에는 준비 문(/healthz)만 답하고 나머지(API · SSE · 문서)는 503 「준비 중」 + Retry-After(결정 D-008)
// 출처 지도(결정 D-002): 위젯 문서 · API · SSE · 인박스가 이 서버 하나(같은 출처) — 라우트는 기능 순서마다 여기에 붙는다
import express from "express"
import { fileURLToPath } from "node:url"
import { COPY, notReadyText } from "../copy.js"

/** 준비 중 응답의 다시 시도 간격(초) */
export const RETRY_AFTER_SECONDS = 2

/**
 * @param {{ boot: import("./boot.js").Boot, preview?: boolean }} o
 *   preview — 디자인 견본을 열지(기본: 환경 변수 LAYOUT_PREVIEW가 "1"일 때만)
 */
export function createApp({
  boot,
  preview = process.env.LAYOUT_PREVIEW === "1",
}) {
  const app = express()
  app.disable("x-powered-by")

  // 준비 문 — Render 상태 확인이 본다. 준비 끝 전에는 503이라 다시 배포할 때 새 인스턴스로 넘어가지 않는다
  app.get("/healthz", (_req, res) => {
    res.set("Cache-Control", "no-store")
    if (!boot.ready)
      res.status(503).set("Retry-After", String(RETRY_AFTER_SECONDS))
    res.json({ state: boot.state, generation: boot.generation })
  })

  // 준비 끝 전: 나머지는 모두 503 — 채우기가 일부만 된 채로 열리지 않는다
  app.use((req, res, next) => {
    if (boot.ready) return next()
    res.status(503).set({
      "Retry-After": String(RETRY_AFTER_SECONDS),
      "Cache-Control": "no-store",
    })
    if (req.path.startsWith("/api/"))
      res.json({ error: "not_ready", message: COPY.server.notReady })
    else res.type("text/plain; charset=utf-8").send(notReadyText())
  })

  // 디자인 견본(와이어프레임 · 시안) — LAYOUT_PREVIEW=1일 때만. 아니면 아래 404로 떨어진다(장부 C-025 · 공개 배포에서 열리지 않음)
  if (preview) {
    const design = express.static(
      fileURLToPath(new URL("../design", import.meta.url)),
    )
    app.use(
      "/design/_theme",
      express.static(fileURLToPath(new URL("../public", import.meta.url))),
    )
    // 글꼴 — 데모 A와 같은 Pretendard 가변 글꼴(결정 D-029 · 패키지 pretendard)
    app.use(
      "/design/_font",
      express.static(
        fileURLToPath(
          new URL(
            "../../node_modules/pretendard/dist/web/variable/woff2",
            import.meta.url,
          ),
        ),
      ),
    )
    app.use("/design", (req, res, next) => {
      res.set("Cache-Control", "no-store")
      design(req, res, next)
    })
  }

  // API · SSE — 기능 순서(B3 – B15)에서 라우트를 붙인다
  const api = express.Router()
  app.use("/api", api)
  api.use((_req, res) => {
    res.status(404).json({ error: "not_found", message: COPY.server.notFound })
  })

  app.use((_req, res) => {
    res.status(404).type("text/plain; charset=utf-8").send(COPY.server.notFound)
  })
  return app
}
