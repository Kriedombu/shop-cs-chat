// 시험이 가상 쇼핑몰을 띄우는 곳 — 여기 하나(시험 위생 ①: 띄우기 전에 포트가 비었는지 · 계획 3-E 4)
// 빌드는 임시 폴더에 시험 서버 출처로(scripts/shop-build.mjs) · 쇼핑몰마다 다른 사이트(http://shop-<키>.localhost:<포트> — README N16)
// 「c」는 허용 목록 밖 쇼핑몰(시험 전용 · 화면 목록 밖 — T-37): A 쪽 파일을 그대로(A 공개 식별자) 다른 사이트에 띄움
// 띄운 것은 파일 끝(after)에 모두 닫는다
import { cpSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after } from "node:test"
import { assertPortFree } from "../../scripts/lib/port-free.mjs"
import { buildShops } from "../../scripts/shop-build.mjs"
import { serveShop } from "../../scripts/shop-serve.mjs"

/** @type {Set<() => Promise<void>>} */
const live = new Set()
after(async () => {
  for (const stop of live) await stop()
})

/** 쇼핑몰 출처 @param {"a" | "b" | "c"} key @param {number} port */
export const shopOrigin = (key, port) => `http://shop-${key}.localhost:${port}`

/**
 * @param {{ server: string, shops: { key: "a" | "b" | "c", port: number }[] }} o
 */
export async function startShops({ server, shops }) {
  const out = mkdtempSync(join(tmpdir(), "scs-shops-"))
  await buildShops({ server, out })
  cpSync(join(out, "a"), join(out, "c"), { recursive: true })
  /** @type {import("node:http").Server[]} */
  const servers = []
  const stop = async () => {
    live.delete(stop)
    for (const s of servers) {
      s.closeAllConnections()
      await new Promise((r) => s.close(() => r(undefined)))
    }
    rmSync(out, { recursive: true, force: true })
  }
  live.add(stop)
  /** @type {Record<string, string>} */
  const url = {}
  for (const { key, port } of shops) {
    await assertPortFree(port)
    servers.push(await serveShop({ dir: join(out, key), port, server }))
    url[key] = shopOrigin(key, port)
  }
  return { url, stop }
}
