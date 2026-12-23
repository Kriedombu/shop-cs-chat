// 「색 · 크기 숫자 직접 쓰기 금지」 린트(결정 D-015) — 이 레포 ESLint 설정으로 견본 글을 린트해 위반이 걸리는지(빨강)와
// 토큰 · 테마 변수만 쓴 글은 지나가는지(초록)를 본다
import assert from "node:assert/strict"
import { join } from "node:path"
import { describe, it } from "node:test"
import { ESLint } from "eslint"
import { rawKind } from "../../eslint-rules/index.mjs"

const ROOT = join(import.meta.dirname, "../..")
const eslint = new ESLint({ cwd: ROOT })

/** @param {string} code @param {string} filePath */
async function ruleHits(code, filePath) {
  const [r] = await eslint.lintText(code, { filePath: join(ROOT, filePath) })
  return r.messages
    .filter((m) => m.ruleId?.startsWith("local/"))
    .map((m) => m.line)
}

describe("색 · 크기 숫자 직접 쓰기 금지", () => {
  it("JS(src/): 색 · 길이 · 단위만 쓴 글은 빨강 · 토큰 변수는 초록", async () => {
    const code = [
      'el.style.color = "#f4a91e"',
      'el.style.background = "rgb(1 2 3)"',
      'el.style.padding = "12px"',
      "el.style.width = `${n}px`",
      'el.style.width = n + "px"',
      'el.style.gap = "var(--kui-space-3)"',
      'el.style.color = "var(--accent)"',
      'const host = "0.0.0.0"',
      'res.set("Retry-After", "2")',
    ].join("\n")
    assert.deepEqual(
      await ruleHits(code, "src/widget/sample.js"),
      [1, 2, 3, 4, 5],
    )
  })

  it("JS 규칙은 src/ 밖(스크립트 · 시험)에는 걸지 않음", async () => {
    assert.deepEqual(
      await ruleHits('const SEED = "#f4a91e"', "scripts/sample.mjs"),
      [],
    )
  })

  it("CSS: 길이 · hex · 색 함수 · 이름 색은 빨강 · 변수 · 0 · 미디어 조건 폭 · 격자 비율(fr) · 화면 비율(dvh · svh)은 초록", async () => {
    const code = [
      ".a { padding: 12px; }",
      ".b { color: #fff; }",
      ".c { background: rgb(0 0 0); }",
      ".d { border-color: red; }",
      ".e { padding: var(--kui-space-3); margin: 0; color: var(--accent); }",
      "@media (min-width: 768px) { .f { gap: var(--kui-c-g); } }",
      ".g { line-height: 1.5; width: 100%; }",
      ".h { grid-template-columns: minmax(0, 2fr) 1fr; }",
      ".i { min-block-size: min(100%, 100dvh); max-block-size: 100svh; }",
    ].join("\n")
    assert.deepEqual(await ruleHits(code, "src/inbox/sample.css"), [1, 2, 3, 4])
  })

  it("만든 테마 · 토큰 CSS는 린트에서 뺌", async () => {
    assert.equal(
      await eslint.isPathIgnored(join(ROOT, "src/public/theme.css")),
      true,
    )
    assert.equal(
      await eslint.isPathIgnored(join(ROOT, "src/public/tokens.css")),
      true,
    )
  })

  it("걸린 종류 견본", () => {
    assert.equal(rawKind("#abc"), "색")
    assert.equal(rawKind("oklch(0.7 0.1 80)"), "색")
    assert.equal(rawKind("1.5rem"), "크기")
    assert.equal(rawKind("px"), "크기")
    assert.equal(rawKind("v1-2px"), null)
    assert.equal(rawKind("/healthz"), null)
  })
})
