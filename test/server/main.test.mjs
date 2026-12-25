// 뜰 때 순서 — 실제 서버 프로세스(src/server/main.js)로: 로그 차례 · 채우는 중 503 · 채우기 실패면 종료 1 · 운영에서는 손잡이 꺼짐
// 포트 4320-4323(결정 D-010)
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, describe, it } from "node:test"
import { startServer } from "../helpers/server.mjs"

const TMP = mkdtempSync(join(tmpdir(), "scs-main-"))
after(() => rmSync(TMP, { recursive: true, force: true }))

describe("서버 프로세스 — 뜰 때 순서", () => {
  it("T-02 정상: 로그 차례대로 · 준비 문이 준비 끝과 세대를 답함", async () => {
    // 배포처 기본 환경 변수의 커밋을 /healthz에 실음(B10 결정 K4)
    const commit = "0123456789abcdef0123456789abcdef01234567"
    const s = await startServer({
      port: 4320,
      env: { RENDER_GIT_COMMIT: commit },
    })
    try {
      await s.waitEvent("boot.api_open")
      assert.deepEqual(s.events(), [
        "boot.generation",
        "boot.listen",
        "boot.db_init",
        "boot.seeded",
        "boot.api_open",
      ])
      const r = await fetch(`${s.url}/healthz`)
      assert.equal(r.status, 200)
      const body = await r.json()
      assert.equal(body.state, "ready")
      assert.equal(body.generation, s.lines[0].generation)
      assert.equal(body.commit, commit)
    } finally {
      await s.stop()
    }
  })

  it("T-01 채우는 중 요청은 503 + Retry-After · 놓으면 열림", async () => {
    const release = join(TMP, "release")
    const s = await startServer({
      port: 4321,
      env: { SCS_FAULT_FILL: `hold:${release}` },
    })
    try {
      await s.waitEvent("boot.db_init")
      const r = await fetch(`${s.url}/api/events`)
      assert.equal(r.status, 503)
      assert.equal(r.headers.get("retry-after"), "2")
      assert.equal(s.events().includes("boot.api_open"), false)
      writeFileSync(release, "")
      await s.waitEvent("boot.api_open")
      assert.equal((await fetch(`${s.url}/api/events`)).status, 404)
    } finally {
      await s.stop()
    }
  })

  it("T-04 채우기 실패면 API를 열지 않고 종료 코드 1", async () => {
    const s = await startServer({
      port: 4322,
      env: { SCS_FAULT_FILL: "fail" },
    })
    try {
      assert.equal(await s.waitExit(), 1)
      const ev = s.events()
      assert.equal(ev.includes("boot.api_open"), false)
      assert.equal(ev.includes("boot.seeded"), false)
      assert.equal(ev.at(-1), "boot.failed")
    } finally {
      await s.stop()
    }
  })

  it("T-06 운영(NODE_ENV=production)에서는 시험 손잡이를 읽지 않음", async () => {
    const s = await startServer({
      port: 4323,
      env: {
        NODE_ENV: "production",
        SCS_FAULT_FILL: "fail",
        APP_ORIGIN: "http://127.0.0.1:4323",
        SHOP_ORIGINS_A: "http://shop-a.localhost:4311",
        SHOP_ORIGINS_B: "http://shop-b.localhost:4312",
      },
    })
    try {
      await s.waitEvent("boot.api_open")
      assert.equal((await fetch(`${s.url}/healthz`)).status, 200)
    } finally {
      await s.stop()
    }
  })

  it("T-06 운영(NODE_ENV=production)에서 서버 출처(APP_ORIGIN)가 없으면 열지 않고 종료 코드 1", async () => {
    const s = await startServer({
      port: 4327,
      env: { NODE_ENV: "production", APP_ORIGIN: "" },
    })
    try {
      assert.equal(await s.waitExit(), 1)
      assert.ok(s.events().includes("boot.failed"))
      assert.equal(s.events().includes("boot.api_open"), false)
    } finally {
      await s.stop()
    }
  })

  it("T-06 운영(NODE_ENV=production)에서 쇼핑몰 허용 출처(SHOP_ORIGINS_A · B)가 없거나 틀리면 열지 않고 종료 코드 1", async () => {
    for (const shops of [
      {},
      { SHOP_ORIGINS_A: "http://shop-a.localhost:4311" },
      {
        SHOP_ORIGINS_A: "http://shop-a.localhost:4311/path",
        SHOP_ORIGINS_B: "http://shop-b.localhost:4312",
      },
    ]) {
      const s = await startServer({
        port: 4328,
        env: {
          NODE_ENV: "production",
          APP_ORIGIN: "http://127.0.0.1:4328",
          SHOP_ORIGINS_A: "",
          SHOP_ORIGINS_B: "",
          ...shops,
        },
      })
      try {
        assert.equal(await s.waitExit(), 1, JSON.stringify(shops))
        assert.ok(s.events().includes("boot.failed"))
        assert.equal(s.events().includes("boot.listen"), false)
      } finally {
        await s.stop()
      }
    }
  })
})
