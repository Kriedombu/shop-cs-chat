// 문구 검사(장부 C-039 · 결정 D-020) — 지금 레포는 통과 · 견본 위반은 걸림
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  check,
  outsideCopy,
  stripComments,
  styleViolations,
} from "../../scripts/copy-check.mjs"

describe("T-144 문구 검사", () => {
  it("지금 레포: 화면 글은 src/copy.js 한 곳 · 합니다체", () => {
    assert.deepEqual(check(), [])
  })

  it("copy 밖 한글 화면 글을 잡음 · 로그 · 오류 · 주석은 됨(견본)", () => {
    const src = [
      '// 주석의 한글은 됨 "따옴표 안이어도"',
      'res.send("준비 중입니다")',
      'log.info("boot.x", "세대 만들기", { g })',
      "log.error(",
      '  "boot.failed",',
      '  "채우기 실패",',
      ")",
      'throw new Error("시험 주입 실패")',
      "const t = `안녕 ${name}`",
      "/* 여러 줄\n 주석 \"한글\" */ const ok = 'abc'",
    ].join("\n")
    assert.deepEqual(outsideCopy([{ file: "src/server/x.js", src }]), [
      "src/server/x.js:2 · copy 밖 한글 화면 글",
      "src/server/x.js:9 · copy 밖 한글 화면 글",
    ])
    assert.deepEqual(
      outsideCopy([{ file: "src/copy.js", src: 'export const a = "준비 중"' }]),
      [],
    )
  })

  it("해요체 · 반말 끝맺음을 잡고 합니다체 · 명사 끝은 됨(견본)", () => {
    const src = [
      'a: "준비하고 있어요.",',
      'b: "잠시 뒤 다시 해 주세요",',
      'c: "서버를 준비한다.",',
      'd: "서버를 준비하고 있습니다.",',
      'e: "확인 필요",',
      'f: "대화가 복구되지 않았습니다 — 새 대화로 보낼 수 있습니다.",',
      'g: "연결이 끊겼죠?",',
    ].join("\n")
    assert.deepEqual(styleViolations(src), [
      "src/copy.js:1 · 해요체",
      "src/copy.js:2 · 해요체",
      "src/copy.js:3 · 반말 끝맺음",
      "src/copy.js:7 · 해요체",
    ])
  })

  it("주석 지우기는 줄 수를 지키고 문자열 안 // 는 남김", () => {
    const src = 'const u = "http://x" // 끝\n/* a\nb */ x'
    const out = stripComments(src)
    assert.equal(out.split("\n").length, 3)
    assert.ok(out.includes('"http://x"'))
    assert.equal(out.includes("끝"), false)
  })
})
