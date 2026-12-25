// 뜰 때 순서(원문 4장 1번 · 결정 D-003 · D-008) — 앱을 이 프로세스 안에 띄워 실제 HTTP로 본다
// 채우는 중을 보려고 commit 앞 손잡이(beforeCommit)를 시험이 쥐고 있다가 놓는다 — 고정 시간 기다림 없음
import assert from "node:assert/strict"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, afterEach, describe, it } from "node:test"
import { COPY } from "../../src/copy.js"
import { RETRY_AFTER_SECONDS, createApp } from "../../src/server/app.js"
import { createBoot } from "../../src/server/boot.js"
import { SCHEMA } from "../../src/server/schema.js"
import { seed as realSeed } from "../../src/server/seed.js"
import { until } from "../helpers/until.mjs"

const TMP = mkdtempSync(join(tmpdir(), "scs-boot-"))
after(() => rmSync(TMP, { recursive: true, force: true }))
let n = 0
// 시험이 실패해도(단언이 던져도) 쥔 손잡이를 놓고 서버를 닫는다 — 안 닫으면 시험 프로세스가 끝나지 않음(위반 주입 때 드러남)
/** @type {(() => unknown)[]} */
let cleanups = []
afterEach(async () => {
  for (const c of cleanups.reverse()) await c()
  cleanups = []
})

/** @param {Partial<import("../../src/server/boot.js").BootOptions>} [o] */
function setup(o = {}) {
  /** @type {{ event: string }[]} */
  const logs = []
  const log = {
    info: (/** @type {string} */ event) => logs.push({ event }),
    error: (/** @type {string} */ event) => logs.push({ event }),
  }
  const dbPath = join(TMP, `db-${++n}.sqlite`)
  const boot = createBoot({ dbPath, log, ...o })
  const server = createApp({ boot }).listen(0, "127.0.0.1")
  const ready = new Promise((r) => server.once("listening", r))
  const base = async () => {
    await ready
    const addr = /** @type {import("node:net").AddressInfo} */ (
      server.address()
    )
    return `http://127.0.0.1:${addr.port}`
  }
  /** @param {string} path */
  const get = async (path) => fetch((await base()) + path)
  let closed = false
  const close = () =>
    closed
      ? Promise.resolve()
      : new Promise((r) => {
          closed = true
          server.closeAllConnections()
          server.close(() => {
            boot.close()
            r(undefined)
          })
        })
  cleanups.push(close)
  return { boot, logs, dbPath, get, close }
}

/** 손에 쥔 약속 — 시험이 놓을 때까지 채우기가 commit 앞에서 머묾 */
function hold() {
  /** @type {() => void} */
  let release = () => {}
  const p = new Promise((r) => (release = () => r(undefined)))
  cleanups.push(() => release())
  return { wait: () => p, release }
}

describe("뜰 때 순서", () => {
  it("T-01 채우는 중: 준비 문만 상태를 답하고 API · SSE · 문서는 503 「준비 중」 + Retry-After", async () => {
    const h = hold()
    const s = setup({ beforeCommit: h.wait })
    const filled = s.boot.fill()
    await until(() => s.logs.some((l) => l.event === "boot.db_init"), {
      what: "DB 초기화 로그",
    })
    for (const path of ["/api/conversations", "/api/events"]) {
      const r = await s.get(path)
      assert.equal(r.status, 503, path)
      assert.equal(r.headers.get("retry-after"), String(RETRY_AFTER_SECONDS))
      assert.deepEqual(await r.json(), {
        error: "not_ready",
        message: COPY.server.notReady,
      })
    }
    const page = await s.get("/inbox")
    assert.equal(page.status, 503)
    assert.match(await page.text(), new RegExp(COPY.demo.badge))
    const health = await s.get("/healthz")
    assert.equal(health.status, 503)
    assert.equal((await health.json()).state, "filling")
    assert.equal(s.boot.ready, false)

    h.release()
    await filled
    s.boot.open()
    const ok = await s.get("/healthz")
    assert.equal(ok.status, 200)
    assert.deepEqual(await ok.json(), {
      state: "ready",
      generation: s.boot.generation,
      // 도는 커밋 — 로컬(옵션 없음)은 null(B10 결정 K4)
      commit: null,
    })
    // 열린 뒤: 준비 중이 아니라 API 라우터가 답함(라우트는 기능 순서에서 붙음)
    const api = await s.get("/api/conversations")
    assert.equal(api.status, 404)
    assert.equal(api.headers.get("retry-after"), null)
    await s.close()
  })

  it("T-02 로그가 세대 만들기 → DB 초기화 → 시드 끝 → API 열림 차례", async () => {
    const s = setup()
    await s.boot.fill()
    s.boot.open()
    assert.deepEqual(
      s.logs.map((l) => l.event),
      ["boot.generation", "boot.db_init", "boot.seeded", "boot.api_open"],
    )
    await s.close()
  })

  it("T-03 채우기 두 번 막힘: 두 번 불러도 같은 약속 · 시드 한 번 · DB에도 세대 줄 하나뿐", async () => {
    let calls = 0
    const s = setup({
      seed: async (db) => {
        calls++
        await realSeed(db)
      },
    })
    const a = s.boot.fill()
    const b = s.boot.fill()
    assert.equal(a, b)
    await a
    assert.equal(s.boot.fill(), a)
    await s.boot.fill()
    assert.equal(calls, 1)
    s.boot.open()
    const db = s.boot.db
    assert.equal(
      /** @type {{ n: number }} */ (
        db.prepare("SELECT count(*) AS n FROM boot").get()
      ).n,
      1,
    )
    assert.equal(
      /** @type {{ n: number }} */ (
        db.prepare("SELECT count(*) AS n FROM tenant").get()
      ).n,
      2,
    )
    // 다른 길로 두 번째 채우기를 해도 DB가 막는다(id = 1 하나뿐)
    // 실패해야 하는 쓰기(제약이 막음) — 커밋 없음
    for (const id of [1, 2])
      assert.throws(() =>
        db
          .prepare(
            "INSERT INTO boot (id, generation, filled_at) VALUES (?, 'x', 'x')",
          )
          .run(id),
      )
    await s.close()
  })

  it("T-04 채우기 실패면 열리지 않고 일부만 채운 것도 남지 않음", async () => {
    const s = setup({
      beforeCommit: async () => {
        throw new Error("시험 주입 실패")
      },
    })
    await assert.rejects(s.boot.fill(), /시험 주입 실패/)
    assert.equal(s.boot.state, "failed")
    assert.throws(() => s.boot.open())
    assert.throws(() => s.boot.db)
    const r = await s.get("/api/conversations")
    assert.equal(r.status, 503)
    // 시드는 넣었지만 commit 전에 실패 → 표도 줄도 없음(스키마까지 한 트랜잭션)
    const db = new DatabaseSync(s.dbPath, { readOnly: true })
    assert.deepEqual(db.prepare("SELECT name FROM sqlite_master").all(), [])
    db.close()
    await s.close()
  })

  it("T-05 옛 파일을 지우고 새로 채움(남은 표 · WAL이 이어지지 않음)", async () => {
    const dbPath = join(TMP, "old.sqlite")
    const old = new DatabaseSync(dbPath)
    old.exec(
      "CREATE TABLE old_stuff (x INTEGER); INSERT INTO old_stuff VALUES (1);",
    )
    old.close()
    writeFileSync(`${dbPath}-wal`, "낡은 WAL")
    const logs = /** @type {string[]} */ ([])
    const boot = createBoot({
      dbPath,
      log: { info: (e) => logs.push(e), error: (e) => logs.push(e) },
    })
    cleanups.push(() => boot.close())
    await boot.fill()
    boot.open()
    const names = boot.db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
      )
      .all()
      .map((r) => r.name)
    // 옛 표는 없고 지금 스키마의 표만(AUTOINCREMENT가 만드는 sqlite_sequence 포함)
    const want = [...SCHEMA.matchAll(/CREATE TABLE (\w+)/g)].map((m) => m[1])
    assert.equal(names.includes("old_stuff"), false)
    assert.deepEqual(
      names.filter((n) => n !== "sqlite_sequence"),
      [...want].sort(),
    )
    boot.close()
    assert.equal(existsSync(dbPath), true)
  })

  it("T-05 세대는 뜰 때마다 다름", () => {
    const log = { info() {}, error() {} }
    const a = createBoot({ dbPath: join(TMP, "g1.sqlite"), log })
    const b = createBoot({ dbPath: join(TMP, "g2.sqlite"), log })
    assert.notEqual(a.generation, b.generation)
    assert.match(a.generation, /^[A-Za-z0-9_-]{12}$/)
  })
})
