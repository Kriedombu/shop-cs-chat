// README 구성(T-122 · 결정 D-045 K6) — 원문 2장 23번 첫 화면 차례 · 원문 10번 「README에 적는다」 항목 · 대조표 셋 · 공개 주소 셋 · 상대 링크가 모두 있음
//   낱말 하나를 지우거나 절 차례를 바꾸면 빨강(위반 주입 — 아래 견본)
import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, it } from "node:test"
import { RENDER, SHOPS } from "../../scripts/deploy/target.mjs"

const ROOT = join(import.meta.dirname, "../..")
const README = readFileSync(join(ROOT, "README.md"), "utf8")

/** 원문 2장 23번 차례(한 줄 설명 · 대표 화면은 머리 아래 — 절 이름이 없음) + K6이 뒤에 더한 절 */
export const ORDER = [
  "공개 주소",
  "시연 영상",
  "데모 계정과 실행 방법",
  "핵심 시나리오 셋",
  "맡은 범위와 스택",
  "구조와 주요 결정",
  "운영에서 보장하는 것과 한계",
  "AI 결과물 검증 사례",
  "지원 공고 항목 대조표",
  "기록과 명세",
]

/** 원문 10번(B) 「README에 적는다」 — 소제목 꼴(그 절 안에 있어야 함) */
export const MUST = [
  /^### 인스턴스는 하나/m,
  /^### 서버가 잠들거나 다시 뜰 때 사라지는 것과 화면에 보이는 것/m,
  /^### 사라진 뒤 되돌릴 수 있는 것과 없는 것/m,
  /^### Render에서 실제로 본 동작/m,
  /^\| 다시 시작 /m,
  /^\| 다시 배포 /m,
  /^\| 잠든 뒤 깨어남 /m,
  /^### 출처 확인은 인증이 아닙니다/m,
  /^### 한 번 쓰는 표[\s\S]*?해당 없음/m,
  /^### 상담원 세션 쿠키/m,
  /^### 위젯 iframe의 저장소가 막힐 때/m,
  /^### 로그에 남기지 않는 것/m,
  /^### 웹훅 재전송과 다시 뜸/m,
  /^### ① /m,
  /^### ② /m,
  /^### ③ /m,
]

/** @param {string} src */
export function readmeProblems(src) {
  /** @type {string[]} */
  const bad = []
  const h2 = [...src.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim())
  let at = -1
  for (const name of ORDER) {
    const i = h2.indexOf(name)
    if (i < 0) bad.push(`절 없음: ${name}`)
    else if (i < at) bad.push(`절 차례: ${name}`)
    else at = i
  }
  if (!/^# .+\n\n\S/.test(src)) bad.push("한 줄 설명이 머리 바로 아래에 없음")
  const firstH2 = src.indexOf("\n## ")
  if (!/!\[[^\]]*\]\([^)]+\)/.test(src.slice(0, firstH2)))
    bad.push("대표 화면(그림)이 첫 절 앞에 없음")
  for (const re of MUST) if (!re.test(src)) bad.push(`항목 없음: ${re.source}`)
  for (const url of [RENDER.origin, SHOPS.a.origin, SHOPS.b.origin])
    if (!src.slice(0, src.indexOf("\n## 시연 영상")).includes(url))
      bad.push(`공개 주소 없음: ${url}`)
  if (!/## 시연 영상\n\n(보류|.*https?:\/\/)/.test(src))
    bad.push("시연 영상 칸이 「보류」나 주소가 아님")
  return bad
}

/** 상대 링크(그림 포함) 중 없는 파일 @param {string} src */
export function brokenLinks(src) {
  return [...src.matchAll(/\]\(([^)\s]+)\)/g)]
    .map((m) => m[1])
    .filter((u) => !/^(https?:|#|mailto:)/.test(u))
    .map((u) => decodeURIComponent(u.split("#")[0]))
    .filter((u) => u && !existsSync(join(ROOT, u)))
}

describe("T-122 README", () => {
  it("첫 화면 차례 · 원문 10번 항목 · 대조표 셋 · 공개 주소 셋", () => {
    assert.deepEqual(readmeProblems(README), [])
  })

  it("상대 링크 · 그림이 모두 레포에 있음", () => {
    assert.deepEqual(brokenLinks(README), [])
  })

  it("위반 주입 — 항목 하나를 지우거나 절 차례를 바꾸거나 링크가 깨지면 빨강", () => {
    const noOrigin = README.replace(
      /^### 출처 확인은 인증이 아닙니다/m,
      "### 출처",
    )
    assert.match(readmeProblems(noOrigin).join(), /출처 확인은 인증이/)
    const swapped = README.replace("## 공개 주소", "## 임시").replace(
      "## 기록과 명세",
      "## 기록과 명세\n\n## 공개 주소",
    )
    assert.match(
      readmeProblems(swapped).join(),
      /절 차례: (시연 영상|공개 주소)|공개 주소 없음/,
    )
    const noShop = README.replaceAll(SHOPS.b.origin, "https://example.test")
    assert.match(readmeProblems(noShop).join(), /공개 주소 없음/)
    assert.deepEqual(
      brokenLinks("[x](docs/없는-파일.md) [y](https://a.test) [z](#절)"),
      ["docs/없는-파일.md"],
    )
  })
})
