// 요구 구체화 문서 검사(결정 D-025) — 지금 문서는 통과 · 견본 위반은 각각 걸림(빈 통과 막기)
// 견본은 지금 문서를 읽어 한 곳만 바꾼다. 이 파일은 시험 ID 대조(readTests)에서 빠진다 — 없는 ID를 견본으로 담으므로
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, it } from "node:test"
import {
  FILES,
  checkEvidence,
  checkScope,
  checkSpec,
  readTests,
} from "../../scripts/spec-check.mjs"

const ROOT = join(import.meta.dirname, "../..")
/** @returns {Record<string, string>} */
const load = () =>
  Object.fromEntries(
    FILES.map((f) => [
      f,
      readFileSync(join(ROOT, "docs/spec", f), "utf8").normalize("NFC"),
    ]),
  )
const tests = () => readTests(join(ROOT, "test"))
const layout = () =>
  readFileSync(join(ROOT, "docs/화면-정리.md"), "utf8").normalize("NFC")

/**
 * 한 문서의 글 하나를 바꾼 견본(바꿀 글이 없으면 시험이 실패 — 견본이 헛돌지 않게)
 * @param {string} file @param {string | RegExp} from @param {string} to
 */
function mutate(file, from, to) {
  const docs = load()
  const before = docs[file]
  docs[file] = before.replace(from, to)
  assert.notEqual(
    docs[file],
    before,
    `견본: ${file}에서 「${from}」를 찾지 못함`,
  )
  return docs
}

/** @param {string[]} problems @param {RegExp} want */
const has = (problems, want) =>
  assert.ok(
    problems.some((p) => want.test(p)),
    `기대한 문제 ${want}가 없음 — 받은 것: ${problems.join(" / ") || "(없음)"}`,
  )

describe("요구 구체화 문서 검사", () => {
  it("지금 문서 · 시험 파일은 통과", () => {
    const docs = load()
    assert.deepEqual(checkSpec(docs), [])
    assert.deepEqual(checkEvidence(docs["README.md"], tests()), [])
  })

  it("요구 ID 표에만 있고 추적표에 없는 요구를 잡음(견본)", () => {
    has(
      checkSpec(mutate("README.md", /\n\| REQ-18 \| 상담원이 라벨[^\n]*/, "")),
      /추적표: REQ-18 줄이 없음/,
    )
  })

  it("문서에 나온 모르는 요구 · 시험 · 예외 · 규칙 · 화면 ID를 잡음(견본)", () => {
    const N = (/** @type {string} */ p, /** @type {string} */ n) => p + n
    has(
      checkSpec(mutate("api.md", "(REQ-02)", `(${N("REQ-", "99")})`)),
      /api\.md: REQ-99는 요구 ID 표에 없음/,
    )
    has(
      checkSpec(mutate("api.md", "(T-16)", `(${N("T-", "999")})`)),
      /api\.md: T-999는 시험 목록에 없음/,
    )
    has(
      checkSpec(mutate("screens.md", "README N7", N("E", "99"))),
      /screens\.md: E99는 예외 문서에 없음/,
    )
    has(
      checkSpec(mutate("exceptions.md", "[W01 – W06]", `[${N("W", "09")}]`)),
      /exceptions\.md: W09는 판정 규칙 표에 없음/,
    )
    has(
      checkSpec(mutate("api.md", "[SC-3](", `[${N("SC-", "77")}](`)),
      /api\.md: SC-77는 화면 목록에 없음/,
    )
  })

  it("원문 순서가 요구 근거에서 빠지면 잡음(견본)", () => {
    has(
      checkSpec(mutate("README.md", "| 원문 7번 ", "| 원문 칠번 ")),
      /원문 7번을 근거로 단 요구가 없음/,
    )
  })

  it("어느 요구에도 걸리지 않은 시험 · 시험 없는 추적표 줄을 잡음(견본)", () => {
    has(
      checkSpec(
        mutate("README.md", /\n\| T-90 /, "\n| T-07 | 견본 |\n| T-90 "),
      ),
      /T-07가 어느 요구에도 걸리지 않음/,
    )
    has(
      checkSpec(
        mutate("README.md", /(\| REQ-14 \| 상태 변경 도중[^|]*\| )T-75/, "$1"),
      ),
      /REQ-14에 시험이 없음/,
    )
  })

  it("웹훅 판정 규칙이 원문과 다르면 잡음(견본)", () => {
    has(
      checkSpec(mutate("data-model.md", /\| `conflict`\s+\|/, "| `stale` |")),
      /W04: 결과가 `conflict`가 아님/,
    )
    has(
      checkSpec(mutate("data-model.md", /\n\| W05 [^\n]*/, "")),
      /W05\(전이 표에 없음\) 줄이 없음/,
    )
  })

  it("전이 표가 0-나 초안 6과 다르면 잡음(견본)", () => {
    has(
      checkSpec(
        mutate(
          "data-model.md",
          /(\| 완료\s+\| 받음\(다시 열림\)\s+\| )전이 표에 없음/,
          "$1받음",
        ),
      ),
      /「완료」 줄 처리 중 칸이 「전이 표에 없음」가 아님/,
    )
  })

  it("스냅샷 조건이 빠지면 잡음(견본)", () => {
    has(
      checkSpec(
        mutate(
          "exceptions.md",
          "| E43 | 마지막 순번보다 큼",
          "| E43 | 순번이 앞섬",
        ),
      ),
      /E43 줄이 「마지막 순번보다 큼」가 아님/,
    )
  })

  it("화면 목록에서 빠지거나 상태 명세 칸이 없는 화면을 잡음(견본)", () => {
    has(
      checkSpec(mutate("screens.md", /\n\| SC-4\.3 [^\n]*/, "")),
      /화면 목록: SC-4\.3가 없음/,
    )
    has(
      checkSpec(
        mutate("screens.md", "SC-4.3 처리 건 접수 창 ", "처리 건 접수 창 "),
      ),
      /상태 명세: SC-4\.3 칸이 없음/,
    )
  })

  it("증거 파일이 없거나 그 줄의 시험 ID를 담지 않으면 잡음 · 시험 파일의 모르는 ID를 잡음(견본)", () => {
    const readme = load()["README.md"]
    const t = tests()
    has(
      checkEvidence(readme, {
        ...t,
        "test/server/boot.test.mjs": 'it("이름 없음")',
      }),
      /REQ-01: test\/server\/boot\.test\.mjs에 이 줄의 시험 ID/,
    )
    const without = { ...t }
    delete without["test/e2e/boot.test.mjs"]
    has(
      checkEvidence(readme, without),
      /REQ-01: 증거 test\/e2e\/boot\.test\.mjs가 없음/,
    )
    has(
      checkEvidence(readme, {
        ...t,
        "test/x.test.mjs": `it("${"T-"}998 없는 시험")`,
      }),
      /test\/x\.test\.mjs: T-998는 시험 목록에 없음/,
    )
  })

  it("화면 목록과 화면 정리 단계 범위가 어긋나면 잡음 · 지금은 같음(견본)", () => {
    const screens = load()["screens.md"]
    assert.deepEqual(checkScope(screens, layout()), [])
    const scope = layout()
    const at = scope.indexOf("## 단계 범위")
    /** 단계 범위 절 안에서만 바꾼다(같은 ID가 앞 표에도 있음) @param {RegExp} from @param {string} to */
    const inScope = (from, to) => {
      const out = scope.slice(0, at) + scope.slice(at).replace(from, to)
      assert.notEqual(out, scope, `견본: 단계 범위에서 ${from}를 찾지 못함`)
      return out
    }
    has(
      checkScope(screens, inScope(/\n\| SC-3\.29 +\|[^\n]*/, "")),
      /단계 범위: SC-3\.29가 없음/,
    )
    has(
      checkScope(
        screens,
        inScope(
          /\n(\| SC-22 +\|[^\n]*)/,
          "\n$1\n| SC-99 | 없는 화면 | W4 | — |",
        ),
      ),
      /단계 범위: SC-99는 화면 목록에 없음/,
    )
    has(
      checkScope(screens, scope.replace("## 단계 범위", "## 다른 절")),
      /단계 범위」 절이 없음/,
    )
  })
})
