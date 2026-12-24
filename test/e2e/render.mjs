// 화면 한 장의 모양 검사 — 가로 스크롤 · 빠진 아이콘 · kui checkRender(겹친 판 · 주 동작 수 · 글꼴 · 잘린 글) · 그려진 글 대비(D-031) · 배치(시안과 같은 함수) · axe
// 시안 찍기(scripts/sian-shots.mjs)와 같은 검사를 실제 화면에 건다(T-140 · 공통 디자인 규칙)
import { checkRender } from "kriedombu-ui/testing"
import { contrastCheck } from "../../scripts/lib/contrast-check.mjs"
import { layoutCheck } from "../../scripts/lib/layout-check.mjs"
import { axeViolations } from "./axe.mjs"

/** @param {import("puppeteer").Page | import("puppeteer").Frame} page */
const target = (page) => {
  /** @type {import("kriedombu-ui/testing").EvaluatePage} */
  const t = {
    evaluate: (fn, arg) =>
      /** @type {Promise<any>} */ (page.evaluate(/** @type {any} */ (fn), arg)),
  }
  return t
}

/**
 * 지금 그린 쪽의 문제 목록(빈 배열이면 통과) — 글꼴을 다 받은 뒤 잰다
 * 위젯은 iframe 프레임을 넘긴다(그 문서 안을 봄 — 쇼핑몰 쪽 검사는 iframe 안에 들어가지 않음)
 * @param {import("puppeteer").Page | import("puppeteer").Frame} page @returns {Promise<string[]>}
 */
export async function screenProblems(page) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  /** @type {string[]} */
  const found = []
  const scroll = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  )
  if (scroll > 0) found.push(`가로 스크롤 ${scroll}`)
  const missing = await page.$$eval("svg[data-missing]", (vs) =>
    vs.map((v) => v.getAttribute("data-i")),
  )
  found.push(...missing.map((n) => `아이콘 없음 ${n}`))
  const placed = await page.evaluate(layoutCheck, {
    mode: /** @type {const} */ ("sian"),
  })
  found.push(...placed.layout.map((x) => `배치 ${x}`))
  const check = await checkRender(target(page), { maxPrimary: 2 })
  found.push(...check.violations.map((x) => `검사 ${x}`))
  const contrast = await page.evaluate(contrastCheck)
  found.push(...contrast.low, ...contrast.unknown)
  found.push(...(await axeViolations(page)).map((x) => `axe ${x}`))
  return found
}
