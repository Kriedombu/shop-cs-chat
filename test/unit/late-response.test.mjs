// 늦게 온 응답 검사(결정 D-043 · screens.md 공통 기준 「늦게 온 응답」) — 요청을 보낸 뒤 바뀐 상태를 늦게 온 응답이 덮는 꼴이 다시 생기지 않게
//   ① 인박스: 대화의 상태 · 라벨 칸(이벤트도 쓰는 칸)에 쓰는 줄은 이벤트 · 스냅샷 처리(onEvent · onSnapshot) 밖이면 차례 번호(isTurn)를 거친다 — 같은 줄이나 바로 앞 줄
//   ② 위젯: tokenLost에는 401을 받은 요청이 쓴 토큰을 넘긴다(빈 괄호면 그때의 토큰을 잃은 토큰으로 삼아 되찾은 새 토큰을 잃음)
//   ③ 화면 전체: 같은 함수 안에서 await 뒤에 부른 `.focus()`는 focusIfStill(lib.js)로 — 기다리는 동안 사용자가 옮긴 초점을 늦은 응답이 빼앗지 않게(T-142 · D-046).
//      사용자가 방금 한 일(복사 · 확인 창 답)에 바로 따르는 초점은 바로 앞 줄 주석에 「사용자」를 적어 지나감
// 화면 시험 T-59 · T-88 · T-89 · T-105가 늦음을 주입해 동작을 보고, 이 검사는 같은 꼴의 새 줄을 막는다
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { describe, it } from "node:test"

const INBOX = "src/public/app/inbox.js"
const WIDGET = "src/public/widget/widget.js"
/** ③을 보는 화면 코드 */
const SCREENS = [
  INBOX,
  WIDGET,
  "src/public/app/login.js",
  "src/public/app/returns.js",
  "src/public/shop/shop.js",
  "src/public/widget/embed.js",
]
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
    // DOM 표지(b.dataset.status — 시험이 알약을 고르는 이름)는 상태가 아님
    if (!/\b(?!dataset\b)[a-z]\w*\.(status|labels)\s*=(?!=)/.test(line)) return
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

const indentOf = (/** @type {string} */ l) => l.length - l.trimStart().length
const isComment = (/** @type {string} */ l) => /^\s*(\/\/|\*)/.test(l)
/** 함수가 열리는 줄(function · 끝이 `=> {`) */
const FN_START = /(\bfunction\b|=>\s*\{\s*$)/

/**
 * 감싼 함수 안에서 await 뒤에 부른 `.focus()`
 * 위로 올라가며 들여쓰기가 더 얕은 함수 시작 줄을 만날 때까지 await를 찾는다
 * @param {string} src @returns {string[]}
 */
export function focusViolations(src) {
  const lines = src.split("\n")
  /** @type {string[]} */
  const out = []
  lines.forEach((line, i) => {
    if (!/\.focus\(/.test(line) || isComment(line)) return
    const me = indentOf(line)
    let awaited = false
    for (let j = i - 1; j >= 0; j--) {
      const l = lines[j]
      if (l.trim() === "") continue
      if (/\bawait\b/.test(l) && !isComment(l)) awaited = true
      if (indentOf(l) < me && FN_START.test(l)) break
    }
    if (!awaited) return
    const prev = lines
      .slice(0, i)
      .reverse()
      .find((x) => x.trim() !== "")
    if (prev && /^\s*\/\/.*사용자/.test(prev)) return
    out.push(`${i + 1}: ${line.trim()}`)
  })
  return out
}

describe("T-59 T-88 T-89 T-105 T-142 늦게 온 응답 검사(결정 D-043 · D-046)", () => {
  it("레포 파일에 위반이 없음", () => {
    assert.deepEqual(inboxViolations(readFileSync(INBOX, "utf8")), [])
    assert.deepEqual(widgetViolations(readFileSync(WIDGET, "utf8")), [])
    for (const f of SCREENS)
      assert.deepEqual(focusViolations(readFileSync(f, "utf8")), [], f)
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
    // DOM 표지는 상태 쓰기가 아님 · 같은 줄 꼴의 상태 쓰기는 그대로 잡음
    assert.deepEqual(
      inboxViolations("function statusBadge(s) {\n  b.dataset.status = s\n}"),
      [],
    )
    assert.equal(
      inboxViolations("function f(s) {\n  b.status = s\n}").length,
      1,
    )
    assert.equal(widgetViolations("  if (await tokenLost()) return").length, 1)
    assert.deepEqual(
      widgetViolations("  if (await tokenLost(auth)) return"),
      [],
    )
    const late = [
      "const send = async () => {",
      "  const r = await job.done",
      "  if (mine) ta.focus()",
      "}",
    ]
    assert.equal(focusViolations(late.join("\n")).length, 1)
    assert.deepEqual(
      focusViolations(
        late.join("\n").replace("ta.focus()", "focusIfStill(box, ta)"),
      ),
      [],
    )
    // 기다림이 없는 함수 · 바깥 함수의 await는 세지 않음 · 「사용자」 주석은 지나감
    const near = [
      "async function main() {",
      "  await boot()",
      "  const onKey = (e) => {",
      "    ta.focus()",
      "  }",
      "}",
    ]
    assert.deepEqual(focusViolations(near.join("\n")), [])
    const said = [
      "const copy = async () => {",
      "  try { await write() } catch {",
      "    // 사용자가 누른 복사의 대신",
      "    ta.focus()",
      "  }",
      "}",
    ]
    assert.deepEqual(focusViolations(said.join("\n")), [])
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
    for (const [now, old] of [
      ["if (mine) focusIfStill(box, ta)", "if (mine) ta.focus()"],
      ["focusIfStill($.head, btns[back])", "btns[back].focus()"],
      [
        'focusIfStill(input.closest(".w-win") ?? field, rows.get(made.id)?.box)',
        "rows.get(made.id)?.box.focus()",
      ],
    ]) {
      const back = inbox.replace(now, old)
      assert.notEqual(back, inbox, `주입할 줄이 있음: ${now}`)
      assert.equal(focusViolations(back).length, 1, old)
    }
  })
})
