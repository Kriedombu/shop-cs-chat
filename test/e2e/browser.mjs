// e2e가 Chrome(Puppeteer)을 띄우고 새 쪽을 여는 곳 — 여기 하나(시험 위생: 새 쪽 열기 · 띄우기 설정이 파일마다 갈리지 않게)
// 렌더 검사(kriedombu-ui checkRender) · axe는 화면이 생기는 순서에서 이 옆 한 곳(axe.mjs · render.mjs)에 붙인다
import puppeteer from "puppeteer"

export async function launch() {
  return puppeteer.launch({ timeout: 30_000 })
}

/** @param {import("puppeteer").Browser} browser */
export async function openPage(browser) {
  const page = await browser.newPage()
  await page.setViewport({ width: 1280, height: 800 })
  return page
}
