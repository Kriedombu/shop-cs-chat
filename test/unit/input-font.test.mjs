// T-208 터치 기기 입력 칸 글자 16px 이상(화면 공통 기준 「입력 칸 글자」 · 원문 점검 목록 16)
//   아이폰 사파리는 초점을 받은 입력 칸 글자가 16px 미만이면 쪽을 확대한다. compact 밀도의 입력 글자(--kui-i-fs)는 14px라
//   입력 · 여러 줄 · 고르기 칸에 글자 크기를 주는 규칙마다 `@media (pointer: coarse)` 안에 16px 이상으로 바꾸는 짝이 있어야 한다
//   실제 브라우저 값은 브라우저 점검 16(`pnpm check:deploy local`)이 잰다 — 여기는 CSS 규칙과 토큰 값으로 빠르게 막는 몫
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, it } from "node:test"
import { render } from "../../scripts/theme.mjs"

const PUBLIC = join(import.meta.dirname, "../../src/public")
const CSS_FILES = [
  "ui/parts.css",
  "ui/frame.css",
  "app/app.css",
  "widget/widget.css",
]
const FIELD = /(^|[\s>+~(,])(input|textarea|select)\b/

/**
 * 규칙 목록 — 미디어 질의 안이면 media에 그 조건(중첩 한 겹 · @layer는 건너뜀)
 * @param {string} css @returns {{ selectors: string[], body: string, media: string }[]}
 */
export function rules(css) {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, "")
  /** @type {{ selectors: string[], body: string, media: string }[]} */
  const out = []
  /** @type {string[]} */
  const stack = []
  let head = ""
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (c === "{") {
      const h = head.trim()
      head = ""
      if (h.startsWith("@")) {
        stack.push(h)
        continue
      }
      const end = src.indexOf("}", i)
      const media = stack.filter((s) => s.startsWith("@media")).join(" ")
      out.push({
        selectors: h.split(",").map((s) => s.trim().replace(/\s+/g, " ")),
        body: src.slice(i + 1, end),
        media,
      })
      i = end
    } else if (c === "}") {
      stack.pop()
      head = ""
    } else if (c === ";" && !stack.length) {
      head = ""
    } else head += c
  }
  return out
}

/** 밀도 블록 하나의 토큰 값(px) @param {string} tokens @param {string} density */
export function densityTokens(tokens, density) {
  const block = rules(tokens).find((r) =>
    r.selectors.includes(`[data-density="${density}"]`),
  )
  /** @type {Record<string, number>} */
  const out = {}
  for (const m of (block?.body ?? "").matchAll(/(--kui-[\w-]+):\s*([\d.]+)px/g))
    out[m[1]] = Number(m[2])
  return out
}

/** 글자 크기 값(px) — var(--kui-…)이면 그 밀도의 토큰 @param {string} body @param {Record<string, number>} t */
const fontPx = (body, t) => {
  const m = /(?:^|;)\s*font-size:\s*([^;]+)/.exec(body)
  if (!m) return null
  const v = m[1].trim()
  const ref = /^var\((--kui-[\w-]+)\)$/.exec(v)
  if (ref) return t[ref[1]] ?? NaN
  const px = /^([\d.]+)px$/.exec(v)
  return px ? Number(px[1]) : NaN
}

/**
 * 위반 — 입력 칸에 16px 미만 글자를 주는 규칙인데 터치 기기 짝(같은 선택자 앞에 compact · 16px 이상)이 없음
 * @param {Record<string, string>} files 파일 이름 → CSS @param {Record<string, number>} compact compact 토큰
 */
export function problems(files, compact) {
  const all = Object.entries(files).flatMap(([file, css]) =>
    rules(css).map((r) => ({ ...r, file })),
  )
  const coarse = new Map()
  for (const r of all)
    if (/pointer:\s*coarse/.test(r.media))
      for (const s of r.selectors) coarse.set(s, fontPx(r.body, compact))
  /** @type {string[]} */
  const bad = []
  for (const r of all) {
    if (r.media) continue
    const px = fontPx(r.body, compact)
    if (px === null || px >= 16) continue
    for (const s of r.selectors) {
      if (!FIELD.test(s) || /::?placeholder/.test(s)) continue
      const pair = coarse.get(`[data-density="compact"] ${s}`)
      if (!(pair >= 16))
        bad.push(`${r.file} 「${s}」 ${px}px — 터치 기기 짝 ${pair ?? "없음"}`)
    }
  }
  return bad
}

const read = () =>
  Object.fromEntries(
    CSS_FILES.map((f) => [f, readFileSync(join(PUBLIC, f), "utf8")]),
  )
// tokens.css는 빌드가 만드는 git 밖 파일(결정 D-012) — CI 게이트는 빌드 전에 단위 시험을 돌리므로 같은 원본에서 메모리로 만듦(시험 위생 ⑲)
const compact = async () =>
  densityTokens((await render()).tokensFile, "compact")

describe("T-208 터치 기기 입력 칸 글자", () => {
  it("T-208 compact 토큰 — 입력 글자는 16px 미만이라 짝이 필요하고 짝이 쓰는 --kui-s는 16px 이상", async () => {
    const t = await compact()
    assert.ok(t["--kui-i-fs"] < 16, `--kui-i-fs ${t["--kui-i-fs"]}`)
    assert.ok(t["--kui-s"] >= 16, `--kui-s ${t["--kui-s"]}`)
  })

  it("T-208 입력 · 여러 줄 · 고르기 칸 규칙마다 터치 기기 짝이 16px 이상", async () => {
    const files = read()
    // 검사가 낡지 않았는지 — 지금 입력 칸 규칙을 실제로 봄
    const seen = Object.values(files)
      .flatMap((css) => rules(css))
      .filter((r) => !r.media && r.selectors.some((s) => FIELD.test(s)))
    assert.ok(seen.length >= 2, "입력 칸 규칙을 찾지 못함 — 검사가 낡음")
    assert.deepEqual(problems(files, await compact()), [])
  })

  it("T-208 위반 주입 — 터치 기기 짝을 지우면 · 짝이 14px면 · 새 입력 칸 규칙에 짝이 없으면 빨강", async () => {
    const files = read()
    const t = await compact()
    const strip = (/** @type {string} */ css) =>
      css.replace(/@media \(pointer: coarse\) \{[\s\S]*?\n\}\n/g, "")
    const noPair = Object.fromEntries(
      Object.entries(files).map(([f, css]) => [f, strip(css)]),
    )
    assert.ok(problems(noPair, t).length >= 3, "짝을 지웠는데 통과")
    const weak = Object.fromEntries(
      Object.entries(files).map(([f, css]) => [
        f,
        css.replace(
          /(@media \(pointer: coarse\) \{[\s\S]*?)var\(--kui-s\)/g,
          "$1var(--kui-i-fs)",
        ),
      ]),
    )
    assert.ok(problems(weak, t).length >= 1, "짝이 14px인데 통과")
    const extra = {
      ...files,
      "extra.css": ".s-search input { font-size: var(--kui-i-fs); }",
    }
    assert.deepEqual(problems(extra, t), [
      "extra.css 「.s-search input」 14px — 터치 기기 짝 없음",
    ])
  })
})
