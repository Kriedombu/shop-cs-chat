// 웹훅 판정 단위 시험(T-101 · docs/spec/data-model.md 「웹훅 상태 전이 표와 충돌 규칙」 · README N2 · N55)
//   ① 코드의 전이 표(webhook-judge.js TRANSITIONS)가 명세 표와 칸마다 같음 — 명세를 고치고 코드를 잊으면 빨강
//   ② 지금 4(없음 · 대기 · 처리 중 · 완료) × 들어온 3 × 버전(낮음 · 같음 · 높음) × 같은 이벤트 있음/없음 — 모든 칸의 규칙을 명세 차례대로 다시 계산해 견줌
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, it } from "node:test"
import {
  judge,
  RESULT_OF,
  STATUSES,
  TRANSITIONS,
} from "../../src/server/webhook-judge.js"

const SPEC = readFileSync(
  join(import.meta.dirname, "../../docs/spec/data-model.md"),
  "utf8",
)
const ROW = {
  없음: "none",
  대기: "waiting",
  "처리 중": "in_progress",
  완료: "done",
}

/** 명세 「전이 표」 절의 표 → { 지금: { 들어온 것: 칸 } } */
function specTable() {
  const from = SPEC.indexOf("### 전이 표")
  const to = SPEC.indexOf("### 판정 규칙")
  const lines = SPEC.slice(from, to)
    .split("\n")
    .filter((l) => l.startsWith("|"))
  const head = lines[0]
    .split("|")
    .slice(2, -1)
    .map((c) => /** @type {keyof typeof ROW} */ (c.trim()))
  /** @type {Record<string, Record<string, string>>} */
  const out = {}
  for (const l of lines.slice(2)) {
    const cells = l
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim())
    const row = ROW[/** @type {keyof typeof ROW} */ (cells[0])]
    out[row] = {}
    head.forEach((h, i) => {
      const c = cells[i + 1]
      out[row][ROW[h]] = c.startsWith("받음")
        ? "accept"
        : c === "같은 상태"
          ? "same"
          : c === "전이 표에 없음"
            ? "missing"
            : `모르는 칸: ${c}`
    })
  }
  return out
}

describe("웹훅 판정(T-101)", () => {
  it("T-101 코드의 전이 표가 명세 표와 칸마다 같음(4 × 3)", () => {
    const spec = specTable()
    assert.deepEqual(Object.keys(spec), ["none", ...STATUSES])
    assert.deepEqual(spec, TRANSITIONS)
  })

  it("T-101 판정 규칙 W01 – W06의 차례 — 모든 칸 · 버전 · 같은 이벤트", () => {
    /** @type {Record<string, number>} */
    const seenRules = {}
    for (const cur of [null, ...STATUSES])
      for (const inc of STATUSES)
        for (const dv of [-1, 0, 1])
          for (const seen of [true, false]) {
            const current = cur ? { status: cur, version: 5 } : null
            const incoming = { status: inc, version: 5 + dv }
            const got = judge({ seen, current, incoming })
            // 명세 차례 그대로 다시 계산(data-model.md 「판정 규칙」 · 「없음」 줄)
            const want = seen
              ? "W01"
              : !current
                ? inc === "waiting"
                  ? "W06"
                  : "W05"
                : dv < 0
                  ? "W02"
                  : dv === 0
                    ? inc === cur
                      ? "W03"
                      : "W04"
                    : TRANSITIONS[
                          /** @type {keyof typeof TRANSITIONS} */ (cur)
                        ][inc] === "missing"
                      ? "W05"
                      : "W06"
            const name = `지금 ${cur} · 들어온 ${inc} · 버전 ${dv} · 같은 이벤트 ${seen}`
            assert.equal(got.rule, want, name)
            assert.equal(got.result, RESULT_OF[want], name)
            seenRules[want] = (seenRules[want] ?? 0) + 1
          }
    // 여섯 규칙이 모두 나옴(빈 통과 막기)
    assert.deepEqual(Object.keys(seenRules).sort(), [
      "W01",
      "W02",
      "W03",
      "W04",
      "W05",
      "W06",
    ])
  })

  it("T-101 「없음」 문의 — 버전과 상관없이 대기는 반영 · 처리 중 · 완료는 기록만(README N55)", () => {
    for (const version of [1, 7]) {
      assert.equal(
        judge({
          seen: false,
          current: null,
          incoming: { status: "waiting", version },
        }).result,
        "applied",
      )
      for (const status of /** @type {const} */ (["in_progress", "done"]))
        assert.equal(
          judge({ seen: false, current: null, incoming: { status, version } })
            .result,
          "not_allowed",
        )
    }
  })

  it("T-101 상담원이 바꾼 상태 기준(README N2) — 같은 버전 · 같은 상태면 same · 완료 → 처리 중은 not_allowed", () => {
    // 웹훅은 버전 3 · 대기로 알렸는데 상담원이 처리 중으로 바꿈 → 지금 { 처리 중, 3 }
    assert.equal(
      judge({
        seen: false,
        current: { status: "in_progress", version: 3 },
        incoming: { status: "in_progress", version: 3 },
      }).result,
      "same",
    )
    // 상담원이 완료로 바꾼 문의에 더 높은 버전 · 처리 중 → 전이 표 밖
    assert.equal(
      judge({
        seen: false,
        current: { status: "done", version: 3 },
        incoming: { status: "in_progress", version: 4 },
      }).result,
      "not_allowed",
    )
  })
})
