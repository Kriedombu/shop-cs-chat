// axe 접근성 검사(axe-core — 판 고정 4.14.1 · 설계 결정 S4) — 화면이 생기는 순서마다 이 한 곳으로 부른다
// 쪽의 CSP(script-src 'self')는 <script> 주입을 막으므로 DevTools 평가(page.evaluate — CSP 밖)로 axe 소스를 넣는다
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"

const SOURCE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
)

/**
 * 지금 그린 쪽의 axe 위반 「규칙 — 대상」 목록(빈 배열이면 통과) · WCAG 2.2 AA까지
 * 다른 출처 iframe(위젯)은 그 프레임을 따로 넘겨 본다 — 쪽에서 iframe 안까지 들어가지 않음(iframes: false · 프레임마다 axe를 넣어야 해서)
 * @param {import("puppeteer").Page | import("puppeteer").Frame} page @returns {Promise<string[]>}
 */
export async function axeViolations(page) {
  const has = await page.evaluate(() => "axe" in globalThis)
  if (!has) await page.evaluate(SOURCE)
  /** @type {{ id: string, nodes: { target: string[] }[] }[]} */
  const out = await page.evaluate(async () => {
    const r = await /** @type {any} */ (globalThis).axe.run(document, {
      iframes: false,
      runOnly: {
        type: "tag",
        values: [
          "wcag2a",
          "wcag2aa",
          "wcag21a",
          "wcag21aa",
          "wcag22aa",
          "best-practice",
        ],
      },
    })
    return r.violations.map((/** @type {any} */ v) => ({
      id: v.id,
      nodes: v.nodes.map((/** @type {any} */ n) => ({ target: n.target })),
    }))
  })
  return out.map(
    (v) => `${v.id} — ${v.nodes.map((n) => n.target.join(" ")).join(" · ")}`,
  )
}
