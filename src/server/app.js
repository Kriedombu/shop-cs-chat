// Express 앱 — 준비 끝 전에는 준비 문(/healthz)만 답하고 나머지(API · SSE · 문서)는 503 「준비 중」 + Retry-After(결정 D-008)
// 출처 지도(결정 D-002): 위젯 문서 · API · SSE · 인박스가 이 서버 하나(같은 출처) — 라우트는 기능 순서마다 여기에 붙는다
import express from "express"
import { fileURLToPath } from "node:url"
import { COPY, notReadyText } from "../copy.js"
import { LOGIN_LIMIT, mountAuth } from "./auth.js"
import { createLimiter, errorHandler, requestId } from "./gate.js"
import { MESSAGE_LIMIT, mountInbox } from "./inbox.js"
import { LABEL_LIMIT, mountLabels } from "./labels.js"
import { FONT_DIR, mountPages, SECURITY_HEADERS } from "./pages.js"
import {
  mountWidget,
  OPEN_LIMIT,
  RECOVER_LIMIT,
  VISITOR_MESSAGE_LIMIT,
} from "./widget.js"
import { mountStreams } from "./stream.js"
import { MOCK } from "./ai/config.js"
import { createSuggester } from "./ai/suggest.js"
import { createTagger } from "./ai/tag.js"
import { startTagging } from "./tags.js"
import { mountReturns, RETURN_LIMIT } from "./returns.js"
import { mountSuggestions, SUGGEST_LIMIT } from "./suggestions.js"
import { MOCK_SEND_LIMIT, mountMockChannel } from "./mock-channel.js"
import { mountOrders } from "./orders.js"
import { TENANTS } from "./seed.js"
import { createSecrets, mountWebhooks } from "./webhook.js"

/** 준비 중 응답의 다시 시도 간격(초) */
export const RETRY_AFTER_SECONDS = 2

/** 서버 출처의 로컬 기본값 — 운영은 APP_ORIGIN을 꼭 준다(main.js) */
export const DEFAULT_APP_ORIGIN = "http://localhost:4310"

/** X-Forwarded-For 항목 수(빈 칸은 세지 않음 · 없으면 0) @param {string | undefined} v */
export const forwardedCount = (v) =>
  v ? v.split(",").filter((x) => x.trim() !== "").length : 0

/**
 * @param {{
 *   boot: import("./boot.js").Boot,
 *   preview?: boolean,
 *   appOrigin?: string,
 *   now?: () => number,
 *   log?: import("./log.js").Log,
 *   trustProxy?: number,
 *   stream?: import("./stream.js").StreamTuning,
 *   ai?: import("./ai/config.js").AiConfig,
 *   widgetOpenLimit?: number,
 *   commit?: string | null,
 *   webhook?: { secrets?: import("./webhook.js").Secrets, fault?: import("./webhook.js").WebhookFault, selfUrl?: (req: import("express").Request) => string, timeoutMs?: number },
 * }} o
 *   preview — 디자인 견본을 열지(기본: 환경 변수 LAYOUT_PREVIEW가 "1"일 때만)
 *   appOrigin — 상태를 바꾸는 요청의 Origin이 같아야 하는 서버 출처(api.md 「공통 규칙」 1)
 *   now — 시각(시험이 고정할 때만) · log — 요청 · 오류 로그 · trustProxy — 앞에 선 프록시 수(빈도 한도의 주소를 X-Forwarded-For에서)
 *   stream — 스트림 조정 값 · 시험 손잡이(main.js가 운영이 아닐 때만 환경 변수에서 · 시험은 직접)
 *   widgetOpenLimit — 위젯 새 대화 · 되찾기 빈도 한도(기본 OPEN_LIMIT · RECOVER_LIMIT — 시험 손잡이 SCS_WIDGET_OPEN_LIMIT · main.js가 운영이 아닐 때만)
 *   ai — 답변 후보 모드(기본 모의 — main.js가 환경 변수에서 · 운영 + live는 main.js가 뜨지 않게 막음 · README N38)
 *   commit — 도는 커밋(/healthz — main.js가 Render 기본 환경 변수 RENDER_GIT_COMMIT에서 · 로컬 null · 배포 뒤 확인이 HEAD와 견줌 — B10 결정 K4)
 *   webhook — 웹훅 비밀(기본: 고객사 × 채널마다 난수 — main.js가 환경 변수에서 · README N14) · 시험 손잡이(T-99 · T-100) · 발신기가 부를 자기 주소 · 시간 한도(시험)
 */
export function createApp({
  boot,
  preview = process.env.LAYOUT_PREVIEW === "1",
  appOrigin = DEFAULT_APP_ORIGIN,
  now = Date.now,
  log,
  trustProxy = 0,
  stream = {},
  ai = MOCK,
  webhook = {},
  widgetOpenLimit,
  commit = null,
}) {
  const secrets = webhook.secrets ?? createSecrets(TENANTS)
  const app = express()
  app.disable("x-powered-by")
  app.set("trust proxy", trustProxy)
  app.use(requestId)
  // 보안 머리글 — 화면 · API 모두(견본 /design · /public은 LAYOUT_PREVIEW 전용이라 빼고 · 계획 3-D)
  app.use((req, res, next) => {
    if (!(preview && /^\/(design|public)\//.test(req.path)))
      res.set(SECURITY_HEADERS)
    next()
  })

  // 준비 문 — Render 상태 확인이 본다. 준비 끝 전에는 503이라 다시 배포할 때 새 인스턴스로 넘어가지 않는다
  app.get("/healthz", (_req, res) => {
    res.set("Cache-Control", "no-store")
    if (!boot.ready)
      res.status(503).set("Retry-After", String(RETRY_AFTER_SECONDS))
    res.json({ state: boot.state, generation: boot.generation, commit })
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
    const pub = express.static(
      fileURLToPath(new URL("../public", import.meta.url)),
    )
    app.use("/design/_theme", pub)
    // 제품 화면과 같은 부품 코드 · 모양(src/public/ui — 결정 D-034) — 견본이 디스크와 같은 상대 경로(../../public/ui/…)로 부르게
    app.use("/public", (req, res, next) => {
      res.set("Cache-Control", "no-store")
      pub(req, res, next)
    })
    // 글꼴 — 데모 A와 같은 Pretendard 가변 글꼴(결정 D-029 · 패키지 pretendard) · parts.css가 ../font/로 부름
    app.use("/public/font", express.static(FONT_DIR))
    app.use("/design", (req, res, next) => {
      res.set("Cache-Control", "no-store")
      design(req, res, next)
    })
  }

  // 모의 채널 웹훅(B8) — 앱 공통 처리(JSON 해석 · Origin · 세션) 앞에 따로 · 원문 바이트로 받음(README N53)
  mountWebhooks(app, {
    db: () => boot.db,
    now,
    secrets,
    ...(webhook.fault ? { fault: webhook.fault } : {}),
    ...(log ? { log } : {}),
  })

  // API · SSE — 기능 순서(B3 – B15)에서 라우트를 붙인다. 상태를 바꾸는 라우트(POST)는 모두 gate.js guard()를 앞에 둔다
  const api = express.Router()
  app.use("/api", api)
  if (log)
    api.use((req, res, next) => {
      const started = now()
      res.on("finish", () =>
        log.info("api.request", "API 요청", {
          requestId: /** @type {import("./gate.js").Req} */ (req).requestId,
          tenantId:
            /** @type {import("./gate.js").Req} */ (req).session?.tenantId ??
            /** @type {import("./gate.js").Req} */ (req).visitor?.tenantId ??
            null,
          errorType: res.locals.errorType ?? null,
          method: req.method,
          // 주소는 경로만 — 쿼리 문자열은 남기지 않는다(exceptions.md 「로그 추적 칸」)
          path: req.originalUrl.split("?")[0],
          status: res.statusCode,
          ms: now() - started,
          // 앞단이 붙인 X-Forwarded-For 항목 수 — 주소는 남기지 않음. 배포 뒤 확인이 맞는 TRUST_PROXY를 잼(B10 결정 K3)
          xffCount: forwardedCount(req.get("x-forwarded-for")),
        }),
      )
      next()
    })
  const db = () => boot.db
  mountAuth(api, {
    appOrigin,
    db,
    now,
    limiter: createLimiter({ max: LOGIN_LIMIT, now }),
  })
  mountInbox(api, {
    appOrigin,
    db,
    now,
    limiter: createLimiter({ max: MESSAGE_LIMIT, now }),
  })
  mountLabels(api, {
    appOrigin,
    db,
    now,
    limiter: createLimiter({ max: LABEL_LIMIT, now }),
  })
  mountOrders(api, { appOrigin, db, now })
  // 처리 건 · 입금 대조(B13 · 결정 D-050)
  mountReturns(api, {
    appOrigin,
    db,
    now,
    limiter: createLimiter({ max: RETURN_LIMIT, now }),
  })
  mountSuggestions(api, {
    appOrigin,
    db,
    now,
    limiter: createLimiter({ max: SUGGEST_LIMIT, now }),
    suggester: createSuggester(ai),
    mode: ai.mode,
    ...(log ? { log } : {}),
  })
  // 자동 분류(B12 · 결정 D-049 P3) — 커밋된 새 문의를 받아 트랜잭션 밖에서 분류 · 둘째 트랜잭션에 결과 + 이벤트
  app.locals.tagging = startTagging({
    db,
    tagger: createTagger(ai),
    now,
    ...(log ? { log } : {}),
  })
  mountMockChannel(api, {
    appOrigin,
    db,
    now,
    limiter: createLimiter({ max: MOCK_SEND_LIMIT, now }),
    secrets,
    hookKey: (tenantId) =>
      /** @type {{ hook_key: string }} */ (
        boot.db
          .prepare("SELECT hook_key FROM tenant WHERE id = ?")
          .get(tenantId)
      ).hook_key,
    ...(webhook.selfUrl ? { selfUrl: webhook.selfUrl } : {}),
    ...(webhook.timeoutMs ? { timeoutMs: webhook.timeoutMs } : {}),
  })
  // 스트림(인박스 · 위젯) — /w/:widgetId 꼴 라우트보다 먼저(같은 GET 경로가 아니지만 차례를 분명히)
  mountStreams(api, {
    db,
    openReader: () => boot.openReader(),
    now,
    generation: boot.generation,
    aiMode: ai.mode,
    tuning: stream,
    ...(log ? { log } : {}),
  })
  mountWidget(api, {
    appOrigin,
    db,
    now,
    limiters: {
      open: createLimiter({ max: widgetOpenLimit ?? OPEN_LIMIT, now }),
      recover: createLimiter({ max: widgetOpenLimit ?? RECOVER_LIMIT, now }),
      message: createLimiter({ max: VISITOR_MESSAGE_LIMIT, now }),
    },
  })
  api.use((_req, res) => {
    res.status(404).json({ error: "not_found", message: COPY.server.notFound })
  })
  api.use(
    errorHandler(
      log ?? { info: () => {}, error: (e, m, f) => console.error(e, m, f) },
    ),
  )

  mountPages(app, {
    db,
    now,
    ...(stream.retryScale ? { retryScale: stream.retryScale } : {}),
  })

  app.use((_req, res) => {
    res.status(404).type("text/plain; charset=utf-8").send(COPY.server.notFound)
  })
  return app
}
