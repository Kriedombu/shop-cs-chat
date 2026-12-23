// 디자인 견본(와이어프레임 · 시안 — src/design)은 LAYOUT_PREVIEW=1일 때만 열린다 · 아니면 404(장부 C-025 · 결정 D-027)
// T-121의 로컬 몫(공개 주소에서 다시 보는 줄은 배포 순서 B10). 포트 4324-4325(결정 D-010)
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { startServer } from "../helpers/server.mjs"

const PAGES = [
  "/design/wire/wire.html",
  "/design/wire/screens.json",
  "/design/_theme/theme.css",
]

describe("디자인 견본 경로", () => {
  it("T-121 견본 · 시안 페이지: LAYOUT_PREVIEW가 없으면 404", async () => {
    const s = await startServer({ port: 4324, env: { LAYOUT_PREVIEW: "" } })
    try {
      await s.waitEvent("boot.api_open")
      for (const p of PAGES)
        assert.equal((await fetch(`${s.url}${p}`)).status, 404, p)
    } finally {
      await s.stop()
    }
  })

  it("T-121 견본 · 시안 페이지: LAYOUT_PREVIEW=1이면 열리고 저장하지 않게 함", async () => {
    const s = await startServer({ port: 4325, env: { LAYOUT_PREVIEW: "1" } })
    try {
      await s.waitEvent("boot.api_open")
      const r = await fetch(`${s.url}/design/wire/wire.html`)
      assert.equal(r.status, 200)
      assert.equal(r.headers.get("cache-control"), "no-store")
      assert.equal(
        (await fetch(`${s.url}/design/wire/screens.json`)).status,
        200,
      )
    } finally {
      await s.stop()
    }
  })
})
