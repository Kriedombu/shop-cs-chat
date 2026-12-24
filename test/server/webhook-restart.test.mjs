// 서버가 다시 뜬 뒤 같은 웹훅(T-104 · E57 · 원문 8번 「뜰 때마다 새 파일」 쪽 · README 정한 값 「웹훅과 다시 뜸」)
//   실제 서버 프로세스를 끄고 같은 포트 · 같은 비밀(환경 변수 — 실행마다 무작위)로 다시 띄운다 · 포트 4342 · 4344(결정 D-040)
//   운영 손잡이(T-06): 운영이면 웹훅 손잡이 둘을 읽지 않음 · 웹훅 비밀이 짧으면 뜨지 않음
import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { describe, it } from "node:test"
import { startServer } from "../helpers/server.mjs"
import { payload } from "../helpers/hook.mjs"
import { SEED } from "../../src/server/seed.js"
import { signatureHeader } from "../../src/server/webhook.js"
import { tuningFromEnv } from "../../src/server/stream.js"

const PORT = 4342
const SHORT_PORT = 4344

/** @param {string} url @param {string} secret @param {string} raw */
const send = (url, secret, raw) =>
  fetch(`${url}/hooks/store/${SEED.hooks.a}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-signature": signatureHeader(
        Buffer.from(secret, "utf8"),
        Math.floor(Date.now() / 1000),
        raw,
      ),
    },
    body: raw,
  })

describe("웹훅 — 서버가 다시 뜸", () => {
  it("T-104 E57 같은 이벤트: 다시 뜨기 전에는 버림 · 다시 뜬 뒤에는 새 요청으로 반영", async () => {
    const secret = randomBytes(32).toString("base64url")
    const env = { WEBHOOK_SECRET_A_STORE: secret }
    const raw = JSON.stringify(payload())
    const first = await startServer({ port: PORT, env })
    try {
      await first.waitEvent("boot.api_open")
      const a = await send(first.url, secret, raw)
      assert.equal(await a.text(), '{"result":"applied"}')
      const dup = await send(first.url, secret, raw)
      assert.equal(dup.headers.get("x-webhook-replay"), "1")
    } finally {
      await first.stop()
    }
    const second = await startServer({ port: PORT, env })
    try {
      await second.waitEvent("boot.api_open")
      const again = await send(second.url, secret, raw)
      assert.equal(again.status, 200)
      assert.equal(await again.text(), '{"result":"applied"}')
      // 새 세대 · 새 파일 — 재전송 표시 없음(새 요청)
      assert.equal(again.headers.get("x-webhook-replay"), null)
      // 비밀 · 서명은 서버 로그에 없음
      const log = JSON.stringify(second.lines)
      assert.ok(!log.includes(secret))
      assert.ok(!/v1=[0-9a-f]{64}/.test(log))
      assert.ok(second.events().includes("webhook.received"))
    } finally {
      await second.stop()
    }
  })

  it("T-06 웹훅 비밀 환경 변수가 32자보다 짧으면 열지 않고 종료 코드 1", async () => {
    const s = await startServer({
      port: SHORT_PORT,
      env: { WEBHOOK_SECRET_B_EMAIL: "short" },
    })
    try {
      assert.equal(await s.waitExit(), 1)
      assert.ok(s.events().includes("boot.failed"))
      assert.ok(!JSON.stringify(s.lines).includes("short"))
    } finally {
      await s.stop()
    }
  })

  it("T-06 운영에서는 웹훅 손잡이를 읽지 않음 · 운영이 아니면 틀린 값에 던짐", () => {
    const env = { SCS_FAULT_WEBHOOK_MID: "1", SCS_FAULT_WEBHOOK_DROP: "1" }
    assert.deepEqual(
      tuningFromEnv({ ...env, NODE_ENV: "production" }).webhookFault,
      {},
    )
    assert.deepEqual(tuningFromEnv(env).webhookFault, { mid: true, drop: true })
    assert.throws(
      () => tuningFromEnv({ SCS_FAULT_WEBHOOK_MID: "yes" }),
      /SCS_FAULT_WEBHOOK_MID/,
    )
  })
})
