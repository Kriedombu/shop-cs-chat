// 이벤트 ID 풀기 · 견주기(src/public/ui/event-id.js — 서버 · 인박스 · 위젯이 함께 부름 · data-model.md 「이벤트 기록」)
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  compareSeq,
  isNewer,
  parseEventId,
} from "../../src/public/ui/event-id.js"

const G = "Ab-d_fGh1-3x" // 세대 안에 `-`가 둘

describe("이벤트 ID", () => {
  it("T-76 (세대, 순번)으로 풀어 순번을 수로 견줌(…-9 < …-10) · 세대 안의 `-`를 잘못 가르지 않음", () => {
    assert.deepEqual(parseEventId(`${G}-9`), { generation: G, seq: "9" })
    assert.deepEqual(parseEventId(`${G}-10`), { generation: G, seq: "10" })
    assert.ok(compareSeq("9", "10") < 0)
    assert.ok(compareSeq("10", "9") > 0)
    assert.equal(compareSeq("42", "42"), 0)
    assert.ok(compareSeq("9999999999999999", "10000000000000000".slice(1)) > 0)
    const nine = parseEventId(`${G}-9`)
    const ten = parseEventId(`${G}-10`)
    assert.equal(isNewer(nine, ten), true)
    assert.equal(isNewer(ten, nine), false)
    assert.equal(isNewer(ten, ten), false)
  })

  it("T-76 세대가 다르면 견주지 않음(새것으로 치지 않음)", () => {
    const other = parseEventId("Zz-d_fGh1-3x-100")
    assert.equal(isNewer(parseEventId(`${G}-1`), other), false)
    assert.equal(isNewer(null, parseEventId(`${G}-1`)), false)
  })

  it("T-71 꼴이 틀린 ID → null(길이 · 글자 · 음수 · 앞자리 0 · 17자리 · `-` 없음 · 세대 길이)", () => {
    for (const bad of [
      "",
      G,
      `${G}-`,
      `${G}--1`,
      `${G}-01`,
      `${G}-1.5`,
      `${G}-1 `,
      `${G}-${"1".repeat(17)}`,
      `${G}-${"1".repeat(30)}`,
      `${G.slice(1)}-1`,
      `${G}x-1`,
      `Ab-d_fGh1-3!-1`,
      "x".repeat(41),
      /** @type {any} */ (12),
      /** @type {any} */ (null),
    ])
      assert.equal(parseEventId(bad), null, String(bad))
    assert.deepEqual(parseEventId(`${G}-${"9".repeat(16)}`), {
      generation: G,
      seq: "9".repeat(16),
    })
    assert.deepEqual(parseEventId(`${G}-0`), { generation: G, seq: "0" })
  })
})
