// 서버 진입점 — 뜰 때 순서(boot.js)를 돌린다. 인스턴스는 하나만 쓴다(원문 4장 1번 · README에 적을 것)
//   PORT(기본 4310 — 결정 D-010) · HOST(기본 0.0.0.0) · SCS_DB_PATH(기본 data/shop-cs-chat.sqlite)
import { createApp } from "./app.js"
import { createBoot, faultFromEnv } from "./boot.js"
import { createLog } from "./log.js"

export const DEFAULT_PORT = 4310

const log = createLog()
const port = Number(process.env.PORT ?? DEFAULT_PORT)
const host = process.env.HOST ?? "0.0.0.0"

const boot = createBoot({
  dbPath: process.env.SCS_DB_PATH ?? "data/shop-cs-chat.sqlite",
  log,
  beforeCommit: faultFromEnv(process.env),
})
const server = createApp({ boot }).listen(port, host)

server.once("listening", async () => {
  log.info("boot.listen", "준비 문 열림(/healthz) — 나머지는 준비 중", { port })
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
