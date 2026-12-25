// e2e 한도 검사(결함 원인 점검 C-037 꼴 63 · 데모 A R-352와 같은 꼴) — 쪽을 여는 for … of가 든 it은 경우 수 한도(caseBudget)를 단다
// 한도를 숫자 하나로 두면 경우(폭 · 테마 · 쇼핑몰)를 더할 때 따라가지 않아 느린 기계 · 부하에서 끊긴다
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { describe, it } from "node:test"
import { BASE_MS, caseBudget, PER_CASE_MS } from "../e2e/budget.mjs"

const DIR = "test/e2e"
/** 쪽을 열거나 폭을 바꾸는 부름 */
const OPEN = /\b(visit|newPage|openPage|setViewport|goto|shopWidget)\(/
const indentOf = (/** @type {string} */ l) => l.length - l.trimStart().length

/**
 * 줄 i에서 열린 블록의 끝 줄 — 끝이 `{`면 같은 들여쓰기의 `}`까지 · 아니면(중괄호 없는 for) 더 깊은 줄까지
 * @param {string[]} L @param {number} i
 */
function blockEnd(L, i) {
  const me = indentOf(L[i])
  let j = i + 1
  if (!/\{\s*$/.test(L[i])) {
    while (j < L.length && (L[j].trim() === "" || indentOf(L[j]) > me)) j++
    return j - 1
  }
  while (j < L.length && !(indentOf(L[j]) === me && /^\s*\}/.test(L[j]))) j++
  return j
}

/**
 * 쪽을 여는 for … of가 들었는데 caseBudget이 없는 it
 * @param {string} src @returns {string[]} 「줄: 이름 앞부분」
 */
export function budgetViolations(src) {
  const L = src.split("\n")
  /** @type {string[]} */
  const out = []
  L.forEach((line, i) => {
    if (!/^\s*it\(/.test(line)) return
    let head = i
    while (head < L.length && !/async \(\) => \{\s*$/.test(L[head])) head++
    const opts = L.slice(i, head + 1).join("\n")
    const end = blockEnd(L, head)
    let opens = false
    for (let k = head + 1; k < end && !opens; k++) {
      if (!/^\s*for \((?:const|let) .* of /.test(L[k])) continue
      opens = OPEN.test(L.slice(k, blockEnd(L, k) + 1).join("\n"))
    }
    if (opens && !opts.includes("caseBudget("))
      out.push(`${i + 1}: ${line.trim().slice(0, 60)}`)
  })
  return out
}

const files = readdirSync(DIR).filter((f) => f.endsWith(".test.mjs"))

describe("C-037 꼴 63 e2e 한도는 경우 수를 따라감", () => {
  it("레포 파일에 위반이 없음 · 지금 쪽을 여는 되풀이 시험 여덟이 모두 한도를 닮", () => {
    let budgeted = 0
    for (const f of files) {
      const src = readFileSync(`${DIR}/${f}`, "utf8")
      assert.deepEqual(budgetViolations(src), [], f)
      budgeted += (src.match(/caseBudget\(/g) ?? []).length
    }
    assert.ok(budgeted >= 8, `caseBudget을 단 시험 ${budgeted}`)
  })

  it("caseBudget — 띄우기 몫 + 경우마다 몫 · 0 이하 · 정수 아님은 던짐", () => {
    assert.deepEqual(caseBudget(3), { timeout: BASE_MS + 3 * PER_CASE_MS })
    assert.ok(caseBudget(12).timeout > caseBudget(3).timeout)
    for (const bad of [0, -1, 1.5, Number.NaN])
      assert.throws(() => caseBudget(bad))
  })

  it("견본 — 막을 꼴은 잡고 허용 꼴은 지나감", () => {
    const bad = [
      "  it(`상태 × 세 폭`, async () => {",
      "    for (const width of WIDTHS) {",
      "      await page.setViewport({ width, height: 800 })",
      "    }",
      "  })",
    ]
    assert.equal(budgetViolations(bad.join("\n")).length, 1)
    assert.deepEqual(
      budgetViolations(
        bad.join("\n").replace(", async", ", caseBudget(WIDTHS.length), async"),
      ),
      [],
    )
    // 중괄호 없는 겹 되풀이도 잡음
    const nested = [
      '  it("세 폭 × 테마", async () => {',
      "    for (const key of KEYS)",
      "      for (const theme of THEMES) {",
      "        const { page } = await newPage({ theme })",
      "      }",
      "  })",
    ]
    assert.equal(budgetViolations(nested.join("\n")).length, 1)
    // 쪽을 열지 않는 되풀이(붙잡은 요청 풀기)는 세지 않음
    const held = [
      '  it("붙잡기", async () => {',
      "    await visit(page, url)",
      "    for (const r of held.splice(0)) await r.continue()",
      "  })",
    ]
    assert.deepEqual(budgetViolations(held.join("\n")), [])
  })

  it("위반 주입 — 실제 파일에서 한도를 떼면 빨강", () => {
    const CUT = /caseBudget\([^)]*\),\s*/
    for (const f of ["inbox.test.mjs", "widget.test.mjs"]) {
      const src = readFileSync(`${DIR}/${f}`, "utf8")
      const cut = src.replace(CUT, "")
      assert.ok(cut !== src, `주입할 자리가 있음: ${f}`)
      assert.equal(budgetViolations(cut).length, 1, f)
    }
  })
})
