// 서버 진입점 — 뜰 때 순서(boot.js)를 돌린다. 인스턴스는 하나만 쓴다(원문 4장 1번 · README에 적을 것)
//   PORT(기본 4310 — 결정 D-010) · HOST(기본 0.0.0.0) · SCS_DB_PATH(기본 data/shop-cs-chat.sqlite)
//   APP_ORIGIN(서버 출처 — 상태를 바꾸는 요청의 Origin이 같아야 함. 로컬 기본 http://localhost:<PORT> · 운영은 없으면 뜨지 않음)
//   TRUST_PROXY(앞에 선 프록시 수 — 빈도 한도의 주소를 X-Forwarded-For에서. 기본 0)
//   SHOP_ORIGINS_A · SHOP_ORIGINS_B(위젯을 끼울 수 있는 쇼핑몰 출처 — 띄어 쓴 목록 · 로컬 기본은 origins.js · 운영은 없으면 뜨지 않음)
//   WEBHOOK_SECRET_<고객사>_<채널>(웹훅 비밀 — 예 WEBHOOK_SECRET_A_STORE · 32자 이상 · 없으면 뜰 때 난수 · README N14)
//   AI_MODE(없음 = 모의 · live = 실제 호출 — 키 ANTHROPIC_API_KEY · 운영에서 live면 뜨지 않음) · AI_TIMEOUT_MS(시험 손잡이) — ai/config.js
import { createApp } from "./app.js"
import { createBoot, faultFromEnv } from "./boot.js"
import { pruneEvents, setEventInsertFault } from "./events.js"
import { createLog } from "./log.js"
import { shopOriginsFromEnv } from "./origins.js"
import { seed, TENANTS } from "./seed.js"
import { tuningFromEnv } from "./stream.js"
import { aiFromEnv } from "./ai/config.js"
import { createSecrets } from "./webhook.js"

export const DEFAULT_PORT = 4310

/** 로그 줄마다 읽는 공통 값 — 세대는 뜰 때 정해짐(README N63) @type {{ generation?: string }} */
const logContext = {}
const log = createLog(undefined, logContext)
const port = Number(process.env.PORT ?? DEFAULT_PORT)
const host = process.env.HOST ?? "0.0.0.0"

/** @type {Record<"a" | "b", string[]>} */
let origins
/** @type {ReturnType<typeof tuningFromEnv>} */
let tuning
/** @type {import("./ai/config.js").AiConfig} */
let ai
/** @type {import("./webhook.js").Secrets} */
let secrets
try {
  origins = shopOriginsFromEnv(process.env)
  tuning = tuningFromEnv(process.env)
  ai = aiFromEnv(process.env)
  secrets = createSecrets(TENANTS, process.env)
} catch (e) {
  log.error(
    "boot.failed",
    "쇼핑몰 출처 · 스트림 조정 값 · AI 모드 · 웹훅 비밀이 틀림 — 뜨지 않고 끝냄",
    {
      error: e instanceof Error ? e.message : String(e),
    },
  )
  process.exit(1)
}

const boot = createBoot({
  dbPath: process.env.SCS_DB_PATH ?? "data/shop-cs-chat.sqlite",
  log,
  seed: (db) => seed(db, { origins }),
  beforeCommit: faultFromEnv(process.env),
})
logContext.generation = boot.generation
const appOrigin =
  process.env.APP_ORIGIN ??
  (process.env.NODE_ENV === "production" ? "" : `http://localhost:${port}`)
if (!appOrigin) {
  log.error(
    "boot.failed",
    "APP_ORIGIN 없음 — 운영에서는 서버 출처가 있어야 뜬다",
  )
  process.exit(1)
}
const server = createApp({
  boot,
  appOrigin,
  log,
  trustProxy: Number(process.env.TRUST_PROXY ?? 0),
  stream: tuning.stream,
  ai,
  webhook: { secrets, fault: tuning.webhookFault },
  // 도는 커밋 — Render 기본 환경 변수(공식 문서 「모든 런타임 · 실행 중에도」 · 로컬은 없음)
  commit: process.env.RENDER_GIT_COMMIT ?? null,
  ...(tuning.widgetOpenLimit
    ? { widgetOpenLimit: tuning.widgetOpenLimit }
    : {}),
}).listen(port, host)

setEventInsertFault(tuning.eventInsertFault)

/** 보존 정리 — 간격마다 쓰기 트랜잭션 하나(data-model.md 「보존 정리」) */
const prune = () => {
  if (!boot.ready) return
  pruneEvents(
    boot.db,
    new Date(Date.now() - tuning.retentionMs).toISOString(),
  ).catch((/** @type {unknown} */ e) =>
    log.error("events.prune_failed", "보존 정리 실패 — 다음 간격에 다시", {
      error: e instanceof Error ? e.message : String(e),
    }),
  )
}
setInterval(prune, tuning.pruneEveryMs).unref()

server.once("listening", async () => {
  log.info("boot.listen", "준비 문 열림(/healthz) — 나머지는 준비 중", {
    port,
    // 답변 후보 모드 — 키 값은 찍지 않고 있는지만(ai/config.js)
    aiMode: ai.mode,
    ...(ai.mode === "live" ? { aiKey: Boolean(ai.apiKey) } : {}),
  })
  try {
    await boot.fill()
    boot.open()
  } catch (e) {
    log.error("boot.failed", "채우기 실패 — API를 열지 않고 끝냄", {
      error: e instanceof Error ? e.message : String(e),
    })
    server.close()
    process.exit(1)
  }
})
server.once("error", (e) => {
  log.error("boot.failed", "준비 문을 열지 못함 — 끝냄", {
    error: e.message,
  })
  process.exit(1)
})

for (const sig of /** @type {const} */ (["SIGTERM", "SIGINT"]))
  process.once(sig, () => {
    server.close(() => {
      boot.close()
      process.exit(0)
    })
    server.closeAllConnections()
  })
