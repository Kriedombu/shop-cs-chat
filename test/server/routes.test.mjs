// 라우트 목록 시험 — 앱에 붙은 라우트를 Express 라우터에서 모두 뽑아 문지기를 지나는지 본다(데모 A D-011 D10 꼴 · plan B3 판정 A9)
//   뒤 순서가 더하는 라우트도 저절로 들어간다 — 목록을 손으로 적지 않는다. 세션 없이 되는 라우트만 아래 PUBLIC에 적는다
//   POST(상태 변경): 다른 출처 403 · Origin 없음 403 · 폼 본문 415 · 세션 없음 401(PUBLIC 뺌)
//   /api의 GET: 세션 없음 401(PUBLIC 뺌)
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { startApp } from "../helpers/app.mjs"

/** 세션 없이 되는 라우트 — 늘리면 까닭을 api.md에 */
const PUBLIC = ["POST /api/session"]

/**
 * 라우터를 따라 내려가며 (메서드, 전체 경로)를 모은다 — 걸친 경로는 layer.rawPath(Express 5 · router 2)
 * @param {any} router
 * @param {string} [prefix]
 * @returns {{ method: string, path: string }[]}
 */
function routesOf(router, prefix = "") {
  return router.stack.flatMap((/** @type {any} */ layer) => {
    if (layer.route)
      return Object.keys(layer.route.methods).map((m) => ({
        method: m.toUpperCase(),
        path: prefix + layer.route.path,
      }))
    if (layer.handle?.stack) {
      const mount = layer.rawPath && layer.rawPath !== "/" ? layer.rawPath : ""
      return routesOf(layer.handle, prefix + mount)
    }
    return []
  })
}

/** 경로 인자를 아무 값으로 @param {string} path */
const fill = (path) => path.replace(/:\w+/g, "c_xxxxxxxxxx")

describe("라우트 목록 — 문지기", async () => {
  const app = await startApp()
  const { createApp } = await import("../../src/server/app.js")
  const routes = routesOf(createApp({ boot: app.boot }).router)
  const posts = routes.filter((r) => r.method === "POST")
  const gets = routes.filter(
    (r) => r.method === "GET" && r.path.startsWith("/api/"),
  )

  it("T-17 라우트 목록이 비지 않고 · PUBLIC에 적은 라우트가 실제로 있음", () => {
    assert.ok(posts.length >= 4, JSON.stringify(posts))
    const all = routes.map((r) => `${r.method} ${r.path}`)
    for (const p of PUBLIC) assert.ok(all.includes(p), p)
    assert.ok(all.includes("POST /api/inbox/conversations/:id/status"))
  })

  it("T-17 T-18 T-19 T-13 모든 POST: 다른 출처 403 · Origin 없음 403 · 폼 415 · 세션 없음 401", async () => {
    for (const r of posts) {
      const path = fill(r.path)
      const name = `${r.method} ${r.path}`
      const evil = await app.post(path, {}, { origin: "http://evil.test" })
      assert.equal(evil.status, 403, `${name} 다른 출처`)
      const none = await app.post(path, {}, { origin: null })
      assert.equal(none.status, 403, `${name} Origin 없음`)
      const form = await app.post(path, null, {
        type: "application/x-www-form-urlencoded",
        raw: "a=1",
      })
      assert.equal(form.status, 415, `${name} 폼 본문`)
      if (!PUBLIC.includes(name)) {
        const anon = await app.post(path, {})
        assert.equal(anon.status, 401, `${name} 세션 없음`)
      }
    }
  })

  it("T-13 /api의 모든 GET: 세션 없음 401", async () => {
    assert.ok(gets.length >= 3, JSON.stringify(gets))
    for (const r of gets) {
      const name = `${r.method} ${r.path}`
      if (PUBLIC.includes(name)) continue
      const anon = await app.get(fill(r.path))
      assert.equal(anon.status, 401, name)
    }
  })
})
