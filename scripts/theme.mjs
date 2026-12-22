// 테마 · 토큰 CSS를 만든다 — 데모 A와 같은 테마(원문 2장 7번 · 결정 D-012).
// 색: kriedombu-ui 테마 모듈(createTheme · themeToCss)에 데모 A와 같은 입력(시드 · 덮는 값 셋)을 넣어 만든다.
//   패키지 `theme/*.css`에는 A 테마가 없어(darren 둘뿐) 파일을 그대로 가져올 수 없다 — b-kickoff Q-2
// 크기 · 간격 · 모션: kriedombu-ui `tokens.json`(DTCG)을 CSS 변수(--kui-*)로 옮긴다. 선택자는 패키지 tokens.css와 같은 꼴
//
// `pnpm theme:build`(= `pnpm build`) 만들기 — src/public/theme.css · src/public/tokens.css(만든 파일 · git에 넣지 않음)
// `pnpm theme:check` 만들지 않고 검사만 — ① 대비 문제 0 ② 토큰 CSS의 값이 패키지 자신의 tokens.css와 같음
//   ③ 만든 파일이 있으면 지금 원본으로 만든 것과 같음(낡은 파일이 남지 않게)
import { existsSync } from "node:fs"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { pathToFileURL } from "node:url"
import { createTheme, themeToCss } from "kriedombu-ui/theme"

const ROOT = join(import.meta.dirname, "..")
export const OUT_DIR = join(ROOT, "src/public")
export const THEME_FILE = join(OUT_DIR, "theme.css")
export const TOKENS_FILE = join(OUT_DIR, "tokens.css")

// 데모 A `scripts/theme.mjs`와 같은 입력(A 결정 D-005 시드 · 밝은 주 버튼 / D-018 미색 바탕 / D-023 본문 흰색)
export const SEED = "#f4a91e"
export const ACTION_LIGHT = "#2b1f04"
export const BACKGROUND_LIGHT = "#f9f8f4"
export const PAGE_LIGHT = "#ffffff"

export function appTheme() {
  return createTheme({
    seed: SEED,
    overrides: {
      action: { light: ACTION_LIGHT },
      background: { light: BACKGROUND_LIGHT },
      page: { light: PAGE_LIGHT },
    },
  })
}

const require = createRequire(import.meta.url)
const PKG_DIR = dirname(require.resolve("kriedombu-ui/package.json"))

/** @typedef {{ $type: string, $value: unknown }} Token */

/** @returns {Promise<Record<string, any>>} */
async function readTokens() {
  return JSON.parse(
    await readFile(join(PKG_DIR, "dist/tokens/tokens.json"), "utf8"),
  )
}

/** DTCG 값 하나를 CSS 값으로 @param {Token} t */
export function tokenValue(t) {
  const v = /** @type {any} */ (t.$value)
  if (t.$type === "number") return String(v)
  if (t.$type === "dimension" || t.$type === "duration")
    return `${v.value}${v.unit}`
  if (t.$type === "cubicBezier") return `cubic-bezier(${v.join(", ")})`
  throw new Error(`모르는 토큰 꼴: ${t.$type}`)
}

/** @param {Record<string, Token>} group */
const decls = (group) =>
  Object.entries(group)
    .filter(([k]) => !k.startsWith("$"))
    .map(([k, t]) => `    --kui-${k}: ${tokenValue(t)};`)

const DENSITIES = /** @type {const} */ (["compact", "regular", "roomy"])

/** 패키지 tokens.css와 같은 선택자(밀도 기본은 compact · 모서리 기본은 base) */
const SEL = {
  density: (/** @type {string} */ d) =>
    d === "compact"
      ? [":root", `[data-density="${d}"]`]
      : [`[data-density="${d}"]`],
  up: (/** @type {string} */ d) => [
    ...(d === "compact" ? ['[data-radius="up"]'] : []),
    `[data-density="${d}"][data-radius="up"]`,
    `[data-density="${d}"] [data-radius="up"]`,
    `[data-radius="up"] [data-density="${d}"]`,
  ],
  base: (/** @type {string} */ d) => [
    `[data-density="${d}"][data-radius="base"]`,
    `[data-density="${d}"] [data-radius="base"]`,
    `[data-radius="up"] [data-density="${d}"][data-radius="base"]`,
  ],
}

/** @param {string[]} sel @param {string[]} body */
const block = (sel, body) => `  ${sel.join(",\n  ")} {\n${body.join("\n")}\n  }`

/** @param {Record<string, any>} tokens */
export function tokensCss(tokens) {
  const blocks = [
    block(
      [":root"],
      ["fixed", "space", "display", "motion"].flatMap((g) => decls(tokens[g])),
    ),
  ]
  for (const d of DENSITIES)
    blocks.push(
      block(SEL.density(d), [
        ...decls(tokens.density[d]),
        ...decls(tokens.radius.base[d]),
      ]),
    )
  for (const d of DENSITIES)
    blocks.push(block(SEL.up(d), decls(tokens.radius.up[d])))
  for (const d of DENSITIES)
    blocks.push(block(SEL.base(d), decls(tokens.radius.base[d])))
  return `@layer kriedombu.tokens {\n${blocks.join("\n")}\n}\n`
}

/**
 * CSS 덩이 안 「선택자 → { 변수: 값 }」(같은 선택자가 여럿이면 합침)
 * @param {string} css
 */
export function varsBySelector(css) {
  /** @type {Map<string, Map<string, string>>} */
  const out = new Map()
  const body = css.replace(/\/\*[\s\S]*?\*\//g, "")
  for (const m of body.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = m[1].trim().replace(/\s+/g, " ")
    const map = out.get(sel) ?? new Map()
    for (const d of m[2].matchAll(/(--kui-[\w-]+)\s*:\s*([^;]+);/g))
      map.set(d[1], d[2].trim())
    out.set(sel, map)
  }
  return out
}

/** 패키지 tokens.css에만 있고 tokens.json에 없는 배치 변수(머리 높이 · 화면 높이 등) — 견주지 않는다 */
const LAYOUT_ONLY = new Set([
  "--kui-header-h",
  "--kui-float-h",
  "--kui-top-h",
  "--kui-bottom-h",
  "--kui-toast-h",
  "--kui-screen-h",
])

/**
 * 우리 토큰 CSS가 패키지 tokens.css와 값이 같은지 — 다른 곳 목록(빈 배열이면 같음)
 * @param {string} ours @param {string} pkg
 */
export function tokenDiff(ours, pkg) {
  const a = varsBySelector(ours)
  const b = varsBySelector(pkg)
  /** @type {string[]} */
  const bad = []
  for (const [sel, vars] of a) {
    const theirs = b.get(sel)
    if (!theirs) {
      bad.push(`패키지에 없는 선택자: ${sel}`)
      continue
    }
    for (const [k, v] of vars)
      if (theirs.get(k) !== v)
        bad.push(`${sel} ${k}: 우리 ${v} · 패키지 ${theirs.get(k) ?? "없음"}`)
    for (const k of theirs.keys())
      if (!vars.has(k) && !LAYOUT_ONLY.has(k))
        bad.push(`${sel} ${k}: 패키지에만 있음`)
  }
  for (const sel of b.keys())
    if (
      !a.has(sel) &&
      [...(b.get(sel)?.keys() ?? [])].some((k) => !LAYOUT_ONLY.has(k))
    )
      bad.push(`우리에 없는 선택자: ${sel}`)
  return bad
}

export async function render() {
  const theme = appTheme()
  const problems = [...theme.problems.light, ...theme.problems.dark]
  const head = `/* 만든 파일 — scripts/theme.mjs(pnpm theme:build). 손으로 고치지 않는다 */\n`
  const themeCss =
    head +
    `/* 데모 A와 같은 입력: 시드 ${SEED} · 밝은 모드 주 버튼 ${ACTION_LIGHT} · 밝은 모드 바탕 ${BACKGROUND_LIGHT} · 본문 ${PAGE_LIGHT} */\n` +
    themeToCss(theme, { root: ":root" }) +
    "\n"
  const tokens = tokensCss(await readTokens())
  const tokensFile = head + tokens
  const pkgTokens = await readFile(
    join(PKG_DIR, "dist/styles/tokens.css"),
    "utf8",
  )
  return { themeCss, tokensFile, problems, diff: tokenDiff(tokens, pkgTokens) }
}

async function main() {
  const mode = process.argv[2]
  const { themeCss, tokensFile, problems, diff } = await render()
  /** @type {string[]} */
  const errors = []
  for (const [role, msg] of problems)
    errors.push(`테마 대비 문제 — ${role}: ${msg}`)
  for (const d of diff) errors.push(`토큰이 패키지와 다름 — ${d}`)
  if (mode === "build") {
    if (errors.length) {
      for (const e of errors) console.error(e)
      process.exit(1)
    }
    await mkdir(OUT_DIR, { recursive: true })
    await writeFile(THEME_FILE, themeCss)
    await writeFile(TOKENS_FILE, tokensFile)
    console.log(
      "테마를 만들었습니다: src/public/theme.css · src/public/tokens.css",
    )
    return
  }
  if (mode === "check") {
    for (const [file, want] of [
      [THEME_FILE, themeCss],
      [TOKENS_FILE, tokensFile],
    ])
      if (existsSync(file) && (await readFile(file, "utf8")) !== want)
        errors.push(
          `만든 파일이 원본과 다름: ${file.slice(ROOT.length + 1)} — pnpm theme:build`,
        )
    if (errors.length) {
      for (const e of errors) console.error(e)
      process.exit(1)
    }
    console.log(
      "테마 검사 통과: 대비 문제 0 · 토큰이 패키지 tokens.css와 같음 · 만든 파일이 원본과 같음(있을 때)",
    )
    return
  }
  console.error("사용: node scripts/theme.mjs build | check")
  process.exit(2)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main()
