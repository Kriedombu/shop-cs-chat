// 라우트 목록 시험 — 앱에 붙은 라우트를 Express 라우터에서 모두 뽑아 문지기를 지나는지 본다(데모 A D-011 D10 꼴 · plan B3 판정 A9)
//   뒤 순서가 더하는 라우트도 저절로 들어간다 — 목록을 손으로 적지 않는다. 세션 · 토큰 없이 되는 라우트만 아래 PUBLIC에 적는다
//   POST(상태 변경): 다른 출처 403 · Origin 없음 403 · 폼 본문 415 · 세션 · 방문자 토큰 없음 401(PUBLIC 뺌)
//   /api의 GET: 세션 · 방문자 토큰 없음 401(PUBLIC 뺌)
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { startApp } from "../helpers/app.mjs"

/**
 * 세션 · 토큰 없이 되는 라우트 — 늘리면 까닭을 api.md에
 *   로그인 · 위젯 새 대화(토큰을 받는 곳 — 「토큰 없이 되는 유일한 쓰기」) · 되찾기(쿠키 + 전용 머리글 — 결정 D-004)
 */
const PUBLIC = [
  "POST /api/session",
  "POST /api/w/:widgetId/conversations",
  "POST /api/w/:widgetId/recover",
]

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

/**
 * 앱 공통 처리(Origin · JSON · 세션)의 예외 — 바깥 채널이 보내는 웹훅(인증은 서명 · api.md 「공통 규칙」 · README N53)
 *   여기서는 모르는 채널 · 훅 키가 404인지만 · 서명 · 시각 · 칸 거절과 변경 0은 웹훅 시험(T-96 – T-98 · T-102)
 */
const HOOKS = ["POST /hooks/:channel/:key"]

/**
 * 라우트가 Origin 단계에서 더 보는 전용 머리글(되찾기 — api.md 「되찾기」) — 폼 · 인증 확인은 이 머리글을 실어 그다음 단계를 본다
 * @type {Record<string, Record<string, string>>}
 */
const EXTRA = { "POST /api/w/:widgetId/recover": { "x-scs-recover": "1" } }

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
    for (const p of [...PUBLIC, ...HOOKS]) assert.ok(all.includes(p), p)
    // 예외는 웹훅 하나뿐 — /api 밖 POST가 늘면 여기서 빨강(까닭을 api.md에)
    assert.deepEqual(
      posts
        .filter((r) => !r.path.startsWith("/api/"))
        .map((r) => `${r.method} ${r.path}`),
      HOOKS,
    )
    assert.ok(all.includes("POST /api/inbox/conversations/:id/status"))
    // 두 스트림도 아래 GET 훑기에 들어감(T-13의 SSE 몫 — plan B3 결정 S5)
    assert.ok(all.includes("GET /api/inbox/stream"))
    assert.ok(all.includes("GET /api/w/stream"))
  })

  it("T-17 T-18 T-19 T-13 T-40 모든 POST: 다른 출처 403 · Origin 없음 403 · 폼 415 · 세션 · 토큰 없음 401", async () => {
    for (const r of posts) {
      const path = fill(r.path)
      const name = `${r.method} ${r.path}`
      if (HOOKS.includes(name)) {
        const unknown = await app.post(path, {}, { origin: null })
        assert.equal(unknown.status, 404, `${name} 모르는 훅 키`)
        continue
      }
      const evil = await app.post(path, {}, { origin: "http://evil.test" })
      assert.equal(evil.status, 403, `${name} 다른 출처`)
      const none = await app.post(path, {}, { origin: null })
      assert.equal(none.status, 403, `${name} Origin 없음`)
      const form = await app.post(path, null, {
        type: "application/x-www-form-urlencoded",
        raw: "a=1",
        headers: EXTRA[name],
      })
      assert.equal(form.status, 415, `${name} 폼 본문`)
      if (!PUBLIC.includes(name)) {
        const anon = await app.post(path, {})
        assert.equal(anon.status, 401, `${name} 세션 없음`)
      }
    }
  })

  it("T-13 T-40 /api의 모든 GET: 세션 · 토큰 없음 401", async () => {
    assert.ok(gets.length >= 3, JSON.stringify(gets))
    for (const r of gets) {
      const name = `${r.method} ${r.path}`
      if (PUBLIC.includes(name)) continue
      const anon = await app.get(fill(r.path))
      assert.equal(anon.status, 401, name)
    }
  })
})
