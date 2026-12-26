// 브라우저 점검 도구의 로그인 빈도(scripts/browser-check/kit.mjs) — 점검이 서버 로그인 빈도 한도(같은 IP 1분 20번)에 걸리지 않게
//   까닭(2026-12-26 로컬 점검 2차): 점검마다 새로 로그인해 Chromium 끝과 Firefox 앞 점검의 로그인이 1분 창에서 20번을 넘어 Firefox 10이 429로 멈춤
//   (Chromium → Firefox 차례로 재현 · 멈춘 순간 로그인 응답 429 Retry-After). 고침: 엔진마다 한 번 로그인한 상태를 다시 씀 · 1분 창 수가 예산을 넘으면 결함
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { LOGIN_BUDGET, loginBurst } from "../../scripts/browser-check/kit.mjs"
import { LOGIN_LIMIT } from "../../src/server/auth.js"

const at = (/** @type {number[]} */ ...s) => s.map((x) => x * 1000)

describe("브라우저 점검 도구 로그인 빈도", () => {
  it("예산은 서버 한도의 절반 이하", () => {
    assert.ok(
      LOGIN_BUDGET * 2 <= LOGIN_LIMIT,
      `${LOGIN_BUDGET} · ${LOGIN_LIMIT}`,
    )
  })

  it("1분 창 최대 수 — 창 끝(60초 차이)은 다른 창", () => {
    assert.equal(loginBurst([]), 0)
    assert.equal(loginBurst(at(0)), 1)
    assert.equal(loginBurst(at(0, 30, 59)), 3)
    assert.equal(loginBurst(at(0, 60, 120)), 1)
    assert.equal(loginBurst(at(50, 0, 10, 100, 61)), 3)
  })

  it("위반 주입 — 옛 꼴(점검마다 로그인: 2.5초마다 한 번 · 100초)은 예산을 넘고 새 꼴(엔진마다 한 번 + 로그인이 대상인 점검 넷)은 안 넘음", () => {
    const old = Array.from({ length: 40 }, (_, i) => i * 2500)
    assert.ok(loginBurst(old) > LOGIN_BUDGET, String(loginBurst(old)))
    assert.ok(loginBurst(old) > LOGIN_LIMIT, "옛 꼴은 서버 한도도 넘음")
    const now = at(0, 40, 70, 95, 110)
    assert.ok(loginBurst(now) <= LOGIN_BUDGET, String(loginBurst(now)))
  })
})
