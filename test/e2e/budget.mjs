// 쪽을 여는 되풀이가 든 시험의 한도 — 경우가 늘면 한도도 따라 늘게(결함 원인 점검 C-037 꼴 63 · 데모 A R-352와 같은 꼴)
// 한도 하나로 고정하면 경우(폭 · 테마 · 쇼핑몰)를 더할 때 여유가 얇아져 느린 기계 · 부하에서 끊긴다(2026-12-26 잰 값: 한 경우 약 10초 · 가장 긴 시험 30.5초 / 기본 60초)
// 쓰는 법: it(이름, caseBudget(WIDTHS.length * THEMES.length), async () => { for (… of WIDTHS) … })
// 정적 검사 test/unit/e2e-budget.test.mjs가 쪽을 여는 for … of가 든 it에 이 옵션이 있는지 본다

/** 띄우기 · 정리 몫 */
export const BASE_MS = 60_000
/** 경우 하나(쪽을 열고 · 폭을 바꾸고 · 상태를 그려 검사) 몫 — 잰 값 약 10초의 두 배 여유는 BASE가 맡음 */
export const PER_CASE_MS = 10_000

/** @param {number} cases 되풀이가 쪽을 여는 횟수 @returns {{ timeout: number }} */
export function caseBudget(cases) {
  if (!Number.isInteger(cases) || cases < 1)
    throw new Error(`경우 수는 1 이상 정수: ${cases}`)
  return { timeout: BASE_MS + cases * PER_CASE_MS }
}
