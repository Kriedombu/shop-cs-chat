// SDK 경계(README N38 · 결정 D-038 A5) — 공개 배포(모의)에서 실제 호출이 일어날 길을 꼴로 막는다
//   ① @anthropic-ai/sdk는 src/server/ai/live.js에서만 부른다
//   ② live.js도 맨 위 import로 부르지 않고 처음 부를 때 동적으로(import("…")) — 모의 모드에서는 모듈이 올라오지도 않음
//   ③ 화면 쪽(src/public)에는 키 · SDK · 모델 주소가 없다(키는 서버 환경 변수만 — 원문 2장 5번)
import assert from "node:assert/strict"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, it } from "node:test"
import { stripComments } from "../../scripts/copy-check.mjs"

const ROOT = join(import.meta.dirname, "../..")
export const LIVE = "src/server/ai/live.js"

/** @param {string} dir @returns {string[]} */
const walk = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? walk(p) : /\.m?js$/.test(f) ? [p] : []
  })

/** @param {{ file: string, src: string }[]} files */
export function boundaryViolations(files) {
  /** @type {string[]} */
  const bad = []
  for (const { file, src } of files) {
    const code = stripComments(src)
    const uses = /["']@anthropic-ai\/sdk/.test(code)
    if (uses && file !== LIVE) bad.push(`${file}: SDK를 live.js 밖에서 부름`)
    if (/^\s*import\s[^;]*["']@anthropic-ai\/sdk/m.test(code))
      bad.push(`${file}: SDK를 맨 위 import로 부름(동적으로)`)
    if (
      file.startsWith("src/public/") &&
      /ANTHROPIC_API_KEY|api\.anthropic\.com|sk-ant-/.test(code)
    )
      bad.push(`${file}: 화면 쪽에 키 · 모델 주소`)
  }
  return bad
}

describe("SDK 경계", () => {
  const files = walk(join(ROOT, "src")).map((p) => ({
    file: relative(ROOT, p),
    src: readFileSync(p, "utf8"),
  }))

  it("T-83 N38 SDK는 live.js에서만 · 동적으로 · 화면 쪽에 키 없음", () => {
    const live = files.find((f) => f.file === LIVE)
    assert.ok(live && /import\(\s*"@anthropic-ai\/sdk"\s*\)/.test(live.src))
    assert.deepEqual(boundaryViolations(files), [])
  })

  it("검사가 위반을 잡음(견본)", () => {
    assert.deepEqual(
      boundaryViolations([
        { file: LIVE, src: 'const sdk = () => import("@anthropic-ai/sdk")' },
        {
          file: "src/server/x.js",
          src: 'const a = await import("@anthropic-ai/sdk")',
        },
        { file: LIVE, src: 'import Anthropic from "@anthropic-ai/sdk"' },
        {
          file: "src/public/app/y.js",
          src: 'fetch("https://api.anthropic.com/v1/messages")',
        },
        { file: "src/server/z.js", src: '// "@anthropic-ai/sdk" 주석은 됨' },
      ]),
      [
        "src/server/x.js: SDK를 live.js 밖에서 부름",
        `${LIVE}: SDK를 맨 위 import로 부름(동적으로)`,
        "src/public/app/y.js: 화면 쪽에 키 · 모델 주소",
      ],
    )
  })
})
