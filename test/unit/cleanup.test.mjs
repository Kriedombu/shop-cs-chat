// 정리 도우미(test/helpers/cleanup.mjs · 시험 위생 ⑮ · C-037 꼴 36) — 던짐 · 멈춤 · 정상 모두 다음 단계로 가고 던지지 않음
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { cleanup } from "../helpers/cleanup.mjs"

describe("cleanup — 단계마다 한도 · 실패는 한 줄 · 던지지 않음", () => {
  it("던짐 · 멈춤(끝나지 않는 약속) · 정상 — 셋 다 돌고 실패 둘만 한 줄씩", async () => {
    /** @type {string[]} */
    const notes = []
    /** @type {string[]} */
    const ran = []
    await cleanup(
      { note: (s) => notes.push(s) },
      [
        [
          "던짐",
          () => {
            ran.push("던짐")
            throw new Error("CDP 시간 초과\n둘째 줄")
          },
        ],
        [
          "멈춤",
          () => {
            ran.push("멈춤")
            return new Promise(() => {})
          },
        ],
        ["정상", () => void ran.push("정상")],
      ],
      200,
    )
    assert.deepEqual(ran, ["던짐", "멈춤", "정상"])
    assert.equal(notes.length, 2)
    assert.match(notes[0], /^정리: 던짐 — CDP 시간 초과\(/)
    assert.ok(!notes[0].includes("둘째 줄"), "첫 줄만")
    assert.match(notes[1], /^정리: 멈춤 — 0\.2초 안에 끝나지 않음/)
  })

  it("단계가 없으면 아무것도 남기지 않음", async () => {
    /** @type {string[]} */
    const notes = []
    await cleanup({ note: (s) => notes.push(s) }, [])
    assert.deepEqual(notes, [])
  })
})
