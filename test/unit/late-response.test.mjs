// 늦게 온 응답 검사(결정 D-043 · screens.md 공통 기준 「늦게 온 응답」) — 요청을 보낸 뒤 바뀐 상태를 늦게 온 응답이 덮는 꼴이 다시 생기지 않게
//   ① 인박스: 대화의 상태 · 라벨 칸(이벤트도 쓰는 칸)에 쓰는 줄은 이벤트 · 스냅샷 처리(onEvent · onSnapshot) 밖이면 차례 번호(isTurn)를 거친다 — 같은 줄이나 바로 앞 줄
//   ② 위젯: tokenLost에는 401을 받은 요청이 쓴 토큰을 넘긴다(빈 괄호면 그때의 토큰을 잃은 토큰으로 삼아 되찾은 새 토큰을 잃음)
// 화면 시험 T-59 · T-88 · T-89 · T-105가 늦음을 주입해 동작을 보고, 이 검사는 같은 꼴의 새 줄을 막는다
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { describe, it } from "node:test"

const INBOX = "src/public/app/inbox.js"
const WIDGET = "src/public/widget/widget.js"
/** 서버가 보낸 이벤트 · 스냅샷을 상태에 옮기는 곳 — 차례 번호를 올리거나 지우는 쪽이라 거치지 않음 */
const EVENT_APPLY = new Set(["onEvent", "onSnapshot"])

/**
 * 인박스 원본에서 차례 번호를 거치지 않은 상태 · 라벨 쓰기
 * @param {string} src @returns {string[]} 「줄: 글」
 */
export function inboxViolations(src) {
  const lines = src.split("\n")
  /** @type {string[]} */
  const out = []
  let fn = ""
  lines.forEach((line, i) => {
    const m = line.match(/^(?:async )?function (\w+)/)
    if (m) fn = m[1]
    if (!/\b[a-z]\w*\.(status|labels)\s*=(?!=)/.test(line)) return
    if (/^\s*(\/\/|\*)/.test(line)) return
    if (EVENT_APPLY.has(fn)) return
    const prev = lines
      .slice(0, i)
      .reverse()
      .find((x) => x.trim() !== "")
    if (line.includes("isTurn(") || prev?.includes("isTurn(")) return
    out.push(`${i + 1}: ${line.trim()}`)
  })
  return out
}

/**
 * 위젯 원본에서 토큰 없이 부른 tokenLost
 * @param {string} src @returns {string[]}
 */
export function widgetViolations(src) {
  /** @type {string[]} */
  const out = []
  src.split("\n").forEach((line, i) => {
    if (/\btokenLost\(\s*\)/.test(line)) out.push(`${i + 1}: ${line.trim()}`)
  })
  return out
}

describe("T-59 T-88 T-89 T-105 늦게 온 응답 검사(결정 D-043)", () => {
  it("레포 파일에 위반이 없음", () => {
    assert.deepEqual(inboxViolations(readFileSync(INBOX, "utf8")), [])
    assert.deepEqual(widgetViolations(readFileSync(WIDGET, "utf8")), [])
  })

  it("견본 — 막을 꼴은 잡고 허용 꼴은 지나감", () => {
    const bad = [
      "async function changeStatus(id, to) {",
      "  const r = await api(url)",
      "  c.status = to",
      "}",
    ].join("\n")
    assert.equal(inboxViolations(bad).length, 1)
    const settle = [
      "const settle = (r) => {",
      "  c.labels = r.data.labels",
      "}",
    ]
    assert.equal(inboxViolations(settle.join("\n")).length, 1)
    const guarded = [
      "function replied(id, job, r) {",
      '  if (c.status === "waiting" && isTurn(key, job.statusTurn))',
      '    c.status = "in_progress"',
      "  if (isTurn(key, r.turn)) c.labels = r.data.labels",
      "}",
    ].join("\n")
    assert.deepEqual(inboxViolations(guarded), [])
    const event = [
      "function onEvent(type, e) {",
      "  c.status = d.status",
      "  c.labels = next",
      "}",
    ].join("\n")
    assert.deepEqual(inboxViolations(event), [])
    // 견줌(===)과 주석은 쓰기가 아님
    assert.deepEqual(
      inboxViolations(
        'function f() {\n  if (c.status === "done") return\n  // c.status = x\n}',
      ),
      [],
    )
    assert.equal(widgetViolations("  if (await tokenLost()) return").length, 1)
    assert.deepEqual(
      widgetViolations("  if (await tokenLost(auth)) return"),
      [],
    )
  })

  it("위반 주입 — 실제 파일에서 차례 번호 · 쓴 토큰을 빼면 빨강", () => {
    const inbox = readFileSync(INBOX, "utf8")
    const noTurn = inbox.replace(
      "if (isTurn(`status:${id}`, turn)) c.status = to",
      "c.status = to",
    )
    assert.notEqual(noTurn, inbox, "주입할 줄이 있음")
    assert.equal(inboxViolations(noTurn).length, 1)
    const widget = readFileSync(WIDGET, "utf8")
    const noAuth = widget.replace(
      "if (await tokenLost(auth))",
      "if (await tokenLost())",
    )
    assert.notEqual(noAuth, widget, "주입할 줄이 있음")
    assert.equal(widgetViolations(noAuth).length, 1)
  })
})
