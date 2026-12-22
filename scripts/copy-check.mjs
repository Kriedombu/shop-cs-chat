#!/usr/bin/env node
// 문구 검사(장부 C-039 · 공통 디자인 규칙 10 · 결정 D-020)
//   ① 화면 글은 src/copy.js 한 곳 — src/ 안 다른 JS의 문자열에 한글이 있으면 위반
//      (예외: 서버 로그 log.info · log.error의 글 · new Error(…)의 글 — 개발자가 읽는 글이라 화면 글이 아님)
//   ② src/copy.js의 글은 합니다체 — 해요체(…해요 · …세요 · …어요 등) · 반말 끝맺음(…한다. · …했다.)이면 위반
// 종료 코드: 0 통과 · 1 위반
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { pathToFileURL } from "node:url"

const ROOT = join(import.meta.dirname, "..")
export const COPY_FILE = "src/copy.js"
const HANGUL = /[ㄱ-ㆎ가-힣]/

/** 주석을 같은 길이의 빈칸으로 지움(줄 번호 유지) — 문자열 안의 // 는 건드리지 않음 @param {string} src */
export function stripComments(src) {
  let out = ""
  let i = 0
  /** @type {string | null} */
  let quote = null
  while (i < src.length) {
    const c = src[i]
    const two = src.slice(i, i + 2)
    if (quote) {
      out += c
      if (c === "\\") {
        out += src[i + 1] ?? ""
        i += 2
        continue
      }
      if (c === quote) quote = null
      i++
      continue
    }
    if (c === '"' || c === "'" || c === "`") {
      quote = c
      out += c
      i++
      continue
    }
    if (two === "//") {
      while (i < src.length && src[i] !== "\n") {
        out += " "
        i++
      }
      continue
    }
    if (two === "/*") {
      const end = src.indexOf("*/", i + 2)
      const stop = end < 0 ? src.length : end + 2
      out += src.slice(i, stop).replace(/[^\n]/g, " ")
      i = stop
      continue
    }
    out += c
    i++
  }
  return out
}

/** 문자열 조각과 그 앞 같은 줄 글 @param {string} src */
function* literals(src) {
  const code = stripComments(src)
  for (const m of code.matchAll(
    /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g,
  )) {
    const at = /** @type {number} */ (m.index)
    const lineStart = code.lastIndexOf("\n", at) + 1
    // 여러 줄에 걸친 부름(log.info(\n "…")도 보려고 앞 200자까지
    const before = code.slice(Math.max(0, at - 200), at)
    yield {
      text: m[0],
      line: code.slice(0, at).split("\n").length,
      before: code.slice(lineStart, at),
      near: before,
    }
  }
}

/** 로그 · 오류 메시지 자리인가 @param {string} near 문자열 앞 글 */
const isDevText = (near) =>
  /(?:\blog\.(?:info|error)\(\s*"[\w.]+",\s*|\bnew\s+(?:\w*Error)\(\s*|\bthrow\s+new\s+\w*Error\(\s*)$/.test(
    near.replace(/\s+/g, " "),
  )

/**
 * ① 화면 글이 copy 밖에 있는가
 * @param {{ file: string, src: string }[]} files
 */
export function outsideCopy(files) {
  /** @type {string[]} */
  const bad = []
  for (const { file, src } of files) {
    if (file === COPY_FILE) continue
    for (const l of literals(src))
      if (HANGUL.test(l.text) && !isDevText(l.near))
        bad.push(`${file}:${l.line} · copy 밖 한글 화면 글`)
  }
  return bad
}

// 해요체 끝: …해요 · …세요 · …어요 · …아요 · …에요 · …예요 · …죠 / 반말 끝: …한다. · …했다. · …이다.(니다. 뺌)
const HAEYO =
  /(?:[해세어아여워와봐줘돼되했었겠네에예]요|[가-힣]죠)(?=[.?!…]|["'`)\]]|\s|$)/
const BANMAL = /(?<!니)다(?=[.?!])/

/**
 * ② copy 글의 끝맺음
 * @param {string} src copy 파일 글
 * @param {string} [file]
 */
export function styleViolations(src, file = COPY_FILE) {
  /** @type {string[]} */
  const bad = []
  for (const l of literals(src)) {
    if (!HANGUL.test(l.text)) continue
    if (HAEYO.test(l.text)) bad.push(`${file}:${l.line} · 해요체`)
    else if (BANMAL.test(l.text)) bad.push(`${file}:${l.line} · 반말 끝맺음`)
  }
  return bad
}

/** @param {string} dir @returns {string[]} */
function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? walk(p) : /\.(m?js)$/.test(f) ? [p] : []
  })
}

export function check() {
  const files = walk(join(ROOT, "src")).map((p) => ({
    file: relative(ROOT, p),
    src: readFileSync(p, "utf8"),
  }))
  const copy = files.find((f) => f.file === COPY_FILE)
  return [
    ...outsideCopy(files),
    ...(copy ? styleViolations(copy.src) : [`${COPY_FILE} 없음`]),
  ]
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const bad = check()
  if (bad.length) {
    console.error(`문구 검사 걸림 ${bad.length}곳`)
    for (const b of bad) console.error(`  ${b}`)
    process.exit(1)
  }
  console.log("문구 검사 통과: 화면 글은 src/copy.js 한 곳 · 합니다체")
}
