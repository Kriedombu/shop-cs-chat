#!/usr/bin/env node
// 요구 구체화 문서 검사(결정 D-025) — 문서 사이 · 문서와 시험 파일 사이가 어긋나지 않는지 본다.
//
// 쓰는 법: node scripts/spec-check.mjs [문서 폴더 — 기본 docs/spec] [시험 폴더 — 기본 test] [화면 정리 — 기본 docs/화면-정리.md]
// 종료 코드: 0 통과 · 1 어긋남 · 2 문서가 없음
//
// 보는 것
//   1. 요구 ID 표와 추적표의 요구가 같은 벌(빠짐 · 남음 · 겹침 없음) · 문서 어디의 요구 ID든 표에 있음
//   2. 원문 4장 순서 1-15가 요구 ID 표 「근거」 칸에 모두 나옴(원문 항목이 요구에서 빠지지 않게)
//   3. 시험 ID: 문서 어디에 나오든 시험 목록에 있음 · 목록의 시험은 모두 추적표에 걸림 · 추적표 줄마다 시험 하나 이상
//   4. 예외 ID(E) · 판정 규칙 ID(W): 문서 어디에 나오든 그 표에 줄이 있음
//   5. 웹훅 판정 규칙 W01-W06이 원문 8번 규칙 그대로(조건 · 결과) · 전이 표가 0-나 초안 6과 같음
//   6. 스냅샷을 다시 주는 조건 다섯(원문 5번)이 예외 E40-E44 줄로 있음
//   7. 화면 목록이 시작 재료 2-5의 후보(+ B2에서 더한 것)를 모두 담고, 목록의 화면마다 상태 명세에 칸이 있음
//   8. 추적표 증거 칸의 시험 파일이 있고 그 줄의 시험 ID를 담음 · 시험 파일에 적힌 시험 ID는 모두 시험 목록에 있음
//   9. 화면 목록과 화면 정리(docs/화면-정리.md)의 「## 단계 범위」 ID가 같은 벌 — 디자인 단계가 덮을 범위와 명세가 어긋나지 않게
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { pathToFileURL } from "node:url"

export const FILES = [
  "README.md",
  "screens.md",
  "api.md",
  "data-model.md",
  "exceptions.md",
]

/** 원문 4장 데모 B 순서 — 16-18(시연 녹화 · 커피챗 · 지원)은 두 데모 뒤 일이라 요구 ID로 두지 않음 */
export const ORIGINAL_ITEMS = Array.from({ length: 15 }, (_, i) => i + 1)

/** 원문 4장 8번 「규칙」 — ID · 조건에 들어갈 말 · 결과 */
export const WEBHOOK_RULES = [
  { id: "W01", key: "같은 이벤트 ID", result: "duplicate" },
  { id: "W02", key: "버전이 낮음", result: "stale" },
  { id: "W03", key: "같은 버전 · 같은 상태", result: "same" },
  { id: "W04", key: "같은 버전 · 다른 상태", result: "conflict" },
  { id: "W05", key: "전이 표에 없음", result: "not_allowed" },
  { id: "W06", key: "그 밖", result: "applied" },
]

/** 0-나 초안 6 전이 표 — 줄: 지금 · 칸: 대기 · 처리 중 · 완료(셀은 앞말만 견줌) */
export const TRANSITIONS = {
  없음: ["받음", "전이 표에 없음", "전이 표에 없음"],
  대기: ["같은 상태", "받음", "받음"],
  "처리 중": ["받음", "같은 상태", "받음"],
  완료: ["받음", "전이 표에 없음", "같은 상태"],
}

/** 원문 5번 「스냅샷을 다시 주는 조건」 다섯 */
export const SNAPSHOT_CONDITIONS = [
  { id: "E40", key: "세대 다름" },
  { id: "E41", key: "보존 기간보다 오래됨" },
  { id: "E42", key: "서버에 그 ID가 없음" },
  { id: "E43", key: "마지막 순번보다 큼" },
  { id: "E44", key: "꼴이 틀림" },
]

/** 시작 재료 2-5 후보 25 + B2에서 더한 SC-4.3 + 디자인 D1 판정(C1 – C87)으로 더한 77(결정 D-026). 바뀌면 screens.md · 화면 정리 단계 범위와 함께 고친다(장부 C-049) */
export const SCREENS = [
  "SH-1",
  "SC-1",
  "SC-2",
  "SC-2.1",
  "SC-3",
  "SC-3.1",
  "SC-3.2",
  "SC-3.3",
  "SC-3.4",
  "SC-3.5",
  "SC-3.6",
  "SC-4",
  "SC-4.1",
  "SC-4.2",
  "SC-4.3",
  "SC-5",
  "SC-5.1",
  "SC-5.2",
  "SC-6",
  "SC-7",
  "SC-8",
  "SC-8.1",
  "SC-8.2",
  "SC-8.3",
  "SC-9",
  "SC-10",
  "SH-1.1",
  "SH-1.2",
  "SH-1.3",
  "SH-2",
  "SC-2.2",
  "SC-2.3",
  "SC-2.4",
  "SC-2.5",
  "SC-3.7",
  "SC-3.8",
  "SC-3.9",
  "SC-3.10",
  "SC-3.11",
  "SC-3.12",
  "SC-3.13",
  "SC-3.14",
  "SC-3.15",
  "SC-3.16",
  "SC-3.17",
  "SC-3.18",
  "SC-3.19",
  "SC-3.20",
  "SC-3.21",
  "SC-3.22",
  "SC-3.23",
  "SC-3.24",
  "SC-3.25",
  "SC-3.26",
  "SC-3.27",
  "SC-3.28",
  "SC-3.29",
  "SC-4.4",
  "SC-4.5",
  "SC-4.6",
  "SC-4.7",
  "SC-4.8",
  "SC-4.9",
  "SC-4.10",
  "SC-4.11",
  "SC-4.12",
  "SC-5.3",
  "SC-8.4",
  "SC-8.5",
  "SC-8.6",
  "SC-8.7",
  "SC-8.8",
  "SC-8.9",
  "SC-8.10",
  "SC-8.11",
  "SC-8.12",
  "SC-8.13",
  "SC-8.14",
  "SC-11",
  "SC-11.1",
  "SC-12",
  "SC-13",
  "SC-13.1",
  "SC-14",
  "SC-14.1",
  "SC-14.2",
  "SC-14.3",
  "SC-14.4",
  "SC-15",
  "SC-15.1",
  "SC-17",
  "SC-17.1",
  "SC-18",
  "SC-18.1",
  "SC-18.2",
  "SC-18.3",
  "SC-18.4",
  "SC-19",
  "SC-19.1",
  "SC-19.2",
  "SC-20",
  "SC-21",
  "SC-22",
]

const REQ = /\bREQ-\d{2}\b/g
/** 시험 ID — 두 자리 · 세 자리(T-100부터). 두 자리만 보면 T-100을 T-10으로 읽음(데모 A) */
export const TEST_ID = /\bT-\d{2,3}\b/g
const EXC = /\bE\d{2}\b/g
const RULE = /\bW\d{2}\b/g
const SCREEN = /\b(?:SH|SC)-\d+(?:\.\d+)?\b/g

/**
 * `## 제목`부터 다음 `## `까지(하위 절 포함)
 * @param {string} md
 * @param {string} title
 */
export function section(md, title) {
  const lines = md.split("\n")
  const start = lines.findIndex((l) => l.trim() === `## ${title}`)
  if (start < 0) return null
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((l) => /^## /.test(l))
  return (end < 0 ? rest : rest.slice(0, end)).join("\n")
}

/**
 * `### 제목`부터 다음 `##` · `###`까지
 * @param {string} md
 * @param {string} title
 */
function subsection(md, title) {
  const lines = md.split("\n")
  const start = lines.findIndex((l) => l.trim() === `### ${title}`)
  if (start < 0) return null
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((l) => /^#{2,3} /.test(l))
  return (end < 0 ? rest : rest.slice(0, end)).join("\n")
}

/**
 * 표 줄의 칸들(첫 칸이 꼴에 맞는 줄만). 칸 안의 `\|`는 가르지 않는다
 * @param {string} text
 * @param {RegExp} first 첫 칸 전체 꼴
 */
export function rows(text, first) {
  /** @type {string[][]} */
  const out = []
  for (const line of text.split("\n")) {
    if (!line.startsWith("|")) continue
    const body = line.trimEnd().replace(/^\|/, "").replace(/\|$/, "")
    const cells = body.split(/(?<!\\)\|/).map((c) => c.trim())
    if (first.test(cells[0] ?? "")) out.push(cells)
  }
  return out
}

/** @param {string} text @param {RegExp} re */
const ids = (text, re) => new Set(text.match(re) ?? [])

/**
 * 문서 사이 검사(1-7)
 * @param {Record<string, string>} docs 파일 이름 → 내용
 * @returns {string[]} 어긋난 곳(빈 배열이면 통과)
 */
export function checkSpec(docs) {
  /** @type {string[]} */
  const problems = []
  const readme = docs["README.md"] ?? ""
  const screens = docs["screens.md"] ?? ""
  const model = docs["data-model.md"] ?? ""
  const exceptions = docs["exceptions.md"] ?? ""

  const reqSec = section(readme, "요구 ID")
  const testSec = section(readme, "시험 목록")
  const traceSec = section(readme, "요구사항-검증 추적표")
  const listSec = section(screens, "화면 목록")
  const stateSec = section(screens, "상태 명세")
  const ruleSec = subsection(model, "판정 규칙")
  const transSec = subsection(model, "전이 표")
  for (const [name, sec] of /** @type {const} */ ([
    ["README 「## 요구 ID」", reqSec],
    ["README 「## 시험 목록」", testSec],
    ["README 「## 요구사항-검증 추적표」", traceSec],
    ["screens.md 「## 화면 목록」", listSec],
    ["screens.md 「## 상태 명세」", stateSec],
    ["data-model.md 「### 판정 규칙」", ruleSec],
    ["data-model.md 「### 전이 표」", transSec],
  ]))
    if (sec === null) problems.push(`${name} 절이 없음`)
  if (problems.length) return problems
  const S = /** @param {string | null} s */ (s) => /** @type {string} */ (s)

  // 1. 요구 ID 표 ↔ 추적표
  const reqRows = rows(S(reqSec), /^REQ-\d{2}$/)
  const reqIds = reqRows.map((c) => c[0])
  const traceRows = rows(S(traceSec), /^REQ-\d{2}$/)
  const reqSet = new Set(reqIds)
  const traceSet = new Set(traceRows.map((c) => c[0]))
  for (const id of reqIds.filter((id, i) => reqIds.indexOf(id) !== i))
    problems.push(`요구 ID 표: ${id}가 두 번 나옴`)
  for (const id of reqSet)
    if (!traceSet.has(id)) problems.push(`추적표: ${id} 줄이 없음`)
  for (const id of traceSet)
    if (!reqSet.has(id)) problems.push(`추적표: ${id}는 요구 ID 표에 없음`)
  for (const f of FILES)
    for (const id of ids(docs[f] ?? "", REQ))
      if (!reqSet.has(id)) problems.push(`${f}: ${id}는 요구 ID 표에 없음`)

  // 2. 원문 순서 1-15
  const cited = new Set(
    reqRows.flatMap((c) =>
      [...(c[2] ?? "").matchAll(/원문 (\d+)번/g)].map((m) => Number(m[1])),
    ),
  )
  for (const n of ORIGINAL_ITEMS)
    if (!cited.has(n))
      problems.push(`요구 ID 표: 원문 ${n}번을 근거로 단 요구가 없음`)

  // 3. 시험 ID
  const testIds = rows(S(testSec), /^T-\d{2,3}$/).map((c) => c[0])
  const testSet = new Set(testIds)
  for (const id of testIds.filter((id, i) => testIds.indexOf(id) !== i))
    problems.push(`시험 목록: ${id}가 두 번 나옴`)
  /** @type {Set<string>} */
  const traced = new Set()
  for (const cells of traceRows) {
    const tests = ids(cells[2] ?? "", TEST_ID)
    if (tests.size === 0) problems.push(`추적표: ${cells[0]}에 시험이 없음`)
    for (const t of tests) traced.add(t)
  }
  for (const f of FILES)
    for (const id of ids(docs[f] ?? "", TEST_ID))
      if (!testSet.has(id)) problems.push(`${f}: ${id}는 시험 목록에 없음`)
  for (const id of testSet)
    if (!traced.has(id))
      problems.push(`추적표: ${id}가 어느 요구에도 걸리지 않음`)

  // 4. 예외 ID · 판정 규칙 ID
  const excRows = rows(exceptions, /^E\d{2}$/)
  const excById = new Map(excRows.map((c) => [c[0], c]))
  for (const id of excRows
    .map((c) => c[0])
    .filter((id, i, a) => a.indexOf(id) !== i))
    problems.push(`exceptions.md: ${id}가 두 번 나옴`)
  for (const f of FILES)
    for (const id of ids(docs[f] ?? "", EXC))
      if (!excById.has(id)) problems.push(`${f}: ${id}는 예외 문서에 없음`)
  const ruleRows = rows(S(ruleSec), /^W\d{2}$/)
  const ruleById = new Map(ruleRows.map((c) => [c[0], c]))
  for (const f of FILES)
    for (const id of ids(docs[f] ?? "", RULE))
      if (!ruleById.has(id)) problems.push(`${f}: ${id}는 판정 규칙 표에 없음`)

  // 5. 웹훅 판정 규칙 · 전이 표
  for (const r of WEBHOOK_RULES) {
    const row = ruleById.get(r.id)
    if (!row) {
      problems.push(`data-model.md 판정 규칙: ${r.id}(${r.key}) 줄이 없음`)
      continue
    }
    if (!(row[1] ?? "").includes(r.key))
      problems.push(
        `data-model.md 판정 규칙 ${r.id}: 조건이 「${r.key}」가 아님`,
      )
    if (row[3] !== `\`${r.result}\``)
      problems.push(
        `data-model.md 판정 규칙 ${r.id}: 결과가 \`${r.result}\`가 아님`,
      )
  }
  for (const id of ruleById.keys())
    if (!WEBHOOK_RULES.some((r) => r.id === id))
      problems.push(`data-model.md 판정 규칙: ${id}는 원문 규칙에 없음`)
  const transRows = rows(
    S(transSec),
    new RegExp(`^(${Object.keys(TRANSITIONS).join("|")})$`),
  )
  const header = S(transSec)
    .split("\n")
    .find((l) => l.startsWith("|") && l.includes("지금 \\ 들어온 것"))
  if (!header || !/\|\s*대기\s*\|\s*처리 중\s*\|\s*완료\s*\|/.test(header))
    problems.push(
      "data-model.md 전이 표: 머리 칸이 「대기 · 처리 중 · 완료」가 아님",
    )
  for (const [now, want] of Object.entries(TRANSITIONS)) {
    const row = transRows.find((c) => c[0] === now)
    if (!row) {
      problems.push(`data-model.md 전이 표: 「${now}」 줄이 없음`)
      continue
    }
    want.forEach((w, i) => {
      const got = row[i + 1] ?? ""
      if (!got.startsWith(w))
        problems.push(
          `data-model.md 전이 표: 「${now}」 줄 ${["대기", "처리 중", "완료"][i]} 칸이 「${w}」가 아님(「${got}」)`,
        )
    })
  }

  // 6. 스냅샷 조건
  for (const c of SNAPSHOT_CONDITIONS) {
    const row = excById.get(c.id)
    if (!row)
      problems.push(`exceptions.md: 스냅샷 조건 ${c.id}(${c.key}) 줄이 없음`)
    else if (!(row[1] ?? "").includes(c.key))
      problems.push(`exceptions.md: ${c.id} 줄이 「${c.key}」가 아님`)
  }

  // 7. 화면 목록 · 상태 명세
  const listed = rows(S(listSec), /^(?:SH|SC)-\d+(?:\.\d+)?$/).map((c) => c[0])
  const listedSet = new Set(listed)
  for (const id of SCREENS)
    if (!listedSet.has(id)) problems.push(`screens.md 화면 목록: ${id}가 없음`)
  for (const id of listed.filter((id, i) => listed.indexOf(id) !== i))
    problems.push(`screens.md 화면 목록: ${id}가 두 번 나옴`)
  for (const id of listedSet)
    if (!SCREENS.includes(id))
      problems.push(
        `screens.md 화면 목록: ${id}가 검사 목록(SCREENS)에 없음 — 화면이 늘었으면 함께 고침`,
      )
  // 상태 명세 표의 머리 줄(첫 칸 「상태」)에 화면 ID가 있어야 함
  const stateHeads = S(stateSec)
    .split("\n")
    .filter((l) => /^\|\s*상태\s*\|/.test(l))
    .join("\n")
  const stated = ids(stateHeads, SCREEN)
  // 「SC-9 · SC-10」처럼 한 칸에 둘이 있어도 각각 센다
  for (const id of listedSet)
    if (!stated.has(id)) problems.push(`screens.md 상태 명세: ${id} 칸이 없음`)
  for (const f of FILES)
    for (const id of ids(docs[f] ?? "", SCREEN))
      if (!listedSet.has(id)) problems.push(`${f}: ${id}는 화면 목록에 없음`)

  return problems
}

/**
 * 8. 문서 ↔ 시험 파일
 * @param {string} readme README 내용
 * @param {Record<string, string>} tests 시험 파일(`test/` 기준 경로 → 내용)
 * @returns {string[]}
 */
export function checkEvidence(readme, tests) {
  /** @type {string[]} */
  const problems = []
  const testSec = section(readme, "시험 목록") ?? ""
  const traceSec = section(readme, "요구사항-검증 추적표") ?? ""
  const testSet = new Set(rows(testSec, /^T-\d{2,3}$/).map((c) => c[0]))
  for (const cells of rows(traceSec, /^REQ-\d{2}$/)) {
    const want = ids(cells[2] ?? "", TEST_ID)
    for (const m of (cells[4] ?? "").matchAll(/`(test\/[^`]+\.mjs)`/g)) {
      const src = tests[m[1]]
      if (src === undefined) {
        problems.push(`추적표 ${cells[0]}: 증거 ${m[1]}가 없음`)
        continue
      }
      if (![...ids(src, TEST_ID)].some((t) => want.has(t)))
        problems.push(
          `추적표 ${cells[0]}: ${m[1]}에 이 줄의 시험 ID(${[...want].join(" ")})가 없음`,
        )
    }
  }
  for (const [file, src] of Object.entries(tests))
    for (const id of ids(src, TEST_ID))
      if (!testSet.has(id)) problems.push(`${file}: ${id}는 시험 목록에 없음`)
  return problems
}

/**
 * 9. 화면 목록 ↔ 디자인 단계 범위
 * @param {string} screens screens.md 내용
 * @param {string} layout 화면 정리 문서 내용
 * @returns {string[]}
 */
export function checkScope(screens, layout) {
  /** @type {string[]} */
  const problems = []
  const listSec = section(screens, "화면 목록") ?? ""
  const scopeSec = section(layout, "단계 범위")
  if (scopeSec === null) return ["화면 정리 「## 단계 범위」 절이 없음"]
  const listed = new Set(
    rows(listSec, /^(?:SH|SC)-\d+(?:\.\d+)?$/).map((c) => c[0]),
  )
  const scoped = rows(scopeSec, /^(?:SH|SC)-\d+(?:\.\d+)?$/).map((c) => c[0])
  const scopedSet = new Set(scoped)
  for (const id of scoped.filter((id, i) => scoped.indexOf(id) !== i))
    problems.push(`화면 정리 단계 범위: ${id}가 두 번 나옴`)
  for (const id of listed)
    if (!scopedSet.has(id))
      problems.push(`화면 정리 단계 범위: ${id}가 없음(화면 목록에 있음)`)
  for (const id of scopedSet)
    if (!listed.has(id))
      problems.push(`화면 정리 단계 범위: ${id}는 화면 목록에 없음`)
  return problems
}

/** @param {string} dir @returns {string[]} */
function walk(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? walk(p) : /\.mjs$/.test(f) ? [p] : []
  })
}

/**
 * 시험 파일 읽기 — 이 검사의 시험 파일은 뺀다(견본 위반 ID를 담음)
 * @param {string} testDir
 * @returns {Record<string, string>}
 */
export function readTests(testDir) {
  /** @type {Record<string, string>} */
  const out = {}
  const base = join(testDir, "..")
  for (const p of walk(testDir)) {
    const rel = relative(base, p).split("\\").join("/")
    if (rel === "test/unit/spec-check.test.mjs") continue
    out[rel] = readFileSync(p, "utf8").normalize("NFC")
  }
  return out
}

/** @param {string} dir @param {string} testDir @param {string} layoutPath */
function main(dir, testDir, layoutPath) {
  /** @type {Record<string, string>} */
  const docs = {}
  for (const f of FILES) {
    const p = join(dir, f)
    if (!existsSync(p)) {
      console.error(`문서 검사: ${p}가 없음`)
      process.exit(2)
    }
    docs[f] = readFileSync(p, "utf8").normalize("NFC")
  }
  const problems = [
    ...checkSpec(docs),
    ...checkEvidence(docs["README.md"], readTests(testDir)),
    ...(existsSync(layoutPath)
      ? checkScope(
          docs["screens.md"],
          readFileSync(layoutPath, "utf8").normalize("NFC"),
        )
      : [`문서 검사: ${layoutPath}가 없음`]),
  ]
  if (problems.length) {
    console.error(`문서 검사 실패: ${problems.length}곳`)
    for (const p of problems) console.error(`  ${p}`)
    process.exit(1)
  }
  console.log(`문서 검사 통과: ${FILES.length}개 문서`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  main(
    process.argv[2] ?? "docs/spec",
    process.argv[3] ?? "test",
    process.argv[4] ?? "docs/화면-정리.md",
  )
