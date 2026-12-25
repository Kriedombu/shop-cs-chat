// T-120 T-121 T-56 배포 뒤 확인의 HTTP 몫(scripts/deploy/probe.mjs)을 로컬 서버에 — 판정 장치가 거짓 초록이 아닌지(결정 D-045 K5 · 계획 5번)
//   운영과 같은 함수를 돌려 지금 코드에서 문제 0 · 일부러 깬 서버(견본 열림 · 보안 머리글 빠짐 · 서버 출처 다름)에서 그 줄이 빨강
//   포트: listen(0)(시험 포트 4320-4349가 모두 쓰임 — 결정 D-040) · 쇼핑몰은 글 한 줄을 주는 작은 서버 둘
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, describe, it } from "node:test"
import { probe } from "../../scripts/deploy/probe.mjs"
import { createApp } from "../../src/server/app.js"
import { createBoot } from "../../src/server/boot.js"
import { seed } from "../../src/server/seed.js"

const TMP = mkdtempSync(join(tmpdir(), "scs-probe-"))
/** @type {(() => Promise<void>)[]} */
const closers = []
after(async () => {
  for (const c of closers) await c()
  rmSync(TMP, { recursive: true, force: true })
})

/** @param {import("node:http").RequestListener} [fn] */
async function listen(fn) {
  const srv = createServer(fn)
  srv.listen(0, "127.0.0.1")
  await new Promise((r) => srv.once("listening", r))
  srv.keepAliveTimeout = 30_000
  closers.push(
    () =>
      new Promise((r) => {
        srv.closeAllConnections()
        srv.close(() => r(undefined))
      }),
  )
  const port = /** @type {import("node:net").AddressInfo} */ (srv.address())
    .port
  return { srv, url: `http://127.0.0.1:${port}` }
}

let n = 0
/**
 * 앱 하나 — 서버 출처는 실제로 듣는 주소 · 쇼핑몰 출처는 작은 서버 둘
 * @param {{ preview?: boolean, appOrigin?: (base: string) => string, wrap?: (app: import("node:http").RequestListener) => import("node:http").RequestListener }} [o]
 */
async function start(o = {}) {
  const shopA = await listen((_q, s) => s.end("<!doctype html><p>A</p>"))
  const shopB = await listen((_q, s) => s.end("<!doctype html><p>B</p>"))
  const log = { info: () => {}, error: () => {} }
  const boot = createBoot({
    dbPath: join(TMP, `db-${++n}.sqlite`),
    log,
    seed: (db) => seed(db, { origins: { a: [shopA.url], b: [shopB.url] } }),
  })
  await boot.fill()
  boot.open()
  const server = await listen()
  closers.push(async () => boot.close())
  const app = /** @type {import("node:http").RequestListener} */ (
    /** @type {unknown} */ (
      createApp({
        boot,
        log,
        appOrigin: o.appOrigin?.(server.url) ?? server.url,
        preview: o.preview ?? false,
      })
    )
  )
  server.srv.on("request", o.wrap ? o.wrap(app) : app)
  return { server: server.url, shops: { a: shopA.url, b: shopB.url } }
}

describe("T-120 T-121 T-56 배포 뒤 확인 HTTP 몫(로컬에서 판정 장치 확인)", () => {
  it("지금 코드 — 문제 0 · 만든 대화는 모두 완료로 닫음", async () => {
    const base = await start()
    const rep = await probe(base, { secure: false })
    assert.deepEqual(rep.problems, [])
    assert.ok(rep.notes.some((x) => x.startsWith("D1 a: 대화 12개")))
    // 방문자 셋 + 모의 채널 하나 = 만든 대화 넷 · 넷 다 닫음
    assert.equal(rep.changed.filter((x) => x.startsWith("닫음")).length, 4)
  })

  it("위반 주입 — 견본이 열린 서버(LAYOUT_PREVIEW)는 T-121 견본 줄이 빨강", async () => {
    const rep = await probe(await start({ preview: true }), { secure: false })
    assert.ok(
      rep.problems.some((x) => x.startsWith("T-121 견본 /design/")),
      rep.problems.join("\n"),
    )
  })

  it("위반 주입 — 화면의 CSP를 떼면 T-56 /login 줄이 빨강", async () => {
    const base = await start({
      wrap: (app) => (req, res) => {
        const set = res.setHeader.bind(res)
        res.setHeader = (k, v) =>
          req.url === "/login" &&
          String(k).toLowerCase() === "content-security-policy"
            ? res
            : set(k, v)
        app(req, res)
      },
    })
    const rep = await probe(base, { secure: false })
    assert.ok(
      rep.problems.some((x) => x.startsWith("T-56 /login: CSP")),
      rep.problems.join("\n"),
    )
  })

  it("위반 주입 — 서버 출처가 다르면(Origin 거절) D1 로그인이 빨강 · 거짓 초록 없음", async () => {
    const rep = await probe(
      await start({ appOrigin: () => "https://elsewhere.test" }),
      { secure: false },
    )
    assert.ok(
      rep.problems.some((x) => x.startsWith("D1 로그인 a")),
      rep.problems.join("\n"),
    )
  })
})
