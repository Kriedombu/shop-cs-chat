// 뜰 때 순서를 실제 Chrome으로 — 채우는 동안 연 쪽에 「준비 중」 글 · 「지원자 개인 데모」 표시, 준비 끝 뒤 다시 열면 준비 중이 아님
// 포트 4330(결정 D-010)
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, describe, it } from "node:test"
import { COPY } from "../../src/copy.js"
import { startServer } from "../helpers/server.mjs"
import { launch, openPage, visit } from "./browser.mjs"

const TMP = mkdtempSync(join(tmpdir(), "scs-e2e-boot-"))
after(() => rmSync(TMP, { recursive: true, force: true }))

describe("Chrome — 뜰 때 준비 중", () => {
  it("T-01 채우는 동안 「준비 중」 · 준비 끝 뒤에는 준비 중이 아님", async () => {
    const release = join(TMP, "release")
    const s = await startServer({
      port: 4330,
      env: { SCS_FAULT_FILL: `hold:${release}` },
    })
    const browser = await launch()
    try {
      await s.waitEvent("boot.db_init")
      const page = await openPage(browser)
      const first = await visit(page, `${s.url}/inbox`)
      assert.equal(first?.status(), 503)
      const text = await page.evaluate(() => document.body.innerText)
      assert.ok(text.includes(COPY.demo.badge), text)
      assert.ok(text.includes(COPY.server.notReady), text)

      writeFileSync(release, "")
      await s.waitEvent("boot.api_open")
      // 준비 끝 뒤 — 세션이 없으니 로그인 화면으로 넘어감(B3 · 그 전에는 404)
      const again = await page.reload()
      assert.equal(again?.status(), 200)
      assert.match(page.url(), /\/login\?next=/)
      const after = await page.evaluate(() => document.body.innerText)
      assert.equal(after.includes(COPY.server.notReady), false)
    } finally {
      await browser.close()
      await s.stop()
    }
  })
})
