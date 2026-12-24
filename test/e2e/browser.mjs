// e2e가 Chrome(Puppeteer)을 띄우고 새 쪽을 여는 곳 — 여기 하나(시험 위생: 새 쪽 열기 · 띄우기 설정이 파일마다 갈리지 않게)
// 렌더 검사(kriedombu-ui checkRender) · axe는 화면이 생기는 순서에서 이 옆 한 곳(axe.mjs · render.mjs)에 붙인다
import puppeteer from "puppeteer"

/**
 * @param {{ blockThirdPartyCookies?: boolean }} [o] 제3자 쿠키 막기(T-46 — Chrome 시험 플래그: 분할하지 않은 제3자 쿠키를 막음 · README N16에서 잰 값)
 */
export async function launch(o = {}) {
  return puppeteer.launch({
    timeout: 30_000,
    args: o.blockThirdPartyCookies
      ? ["--test-third-party-cookie-phaseout"]
      : [],
  })
}

/** @param {import("puppeteer").Browser} browser */
export async function openPage(browser) {
  const page = await browser.newPage()
  await page.setViewport({ width: 1280, height: 800 })
  // icons.json에 없는 아이콘은 부품이 빈 svg[data-missing]으로 그린다(오류 없음) — 잠깐 그린 상태(로딩 · 오류 띠)까지 잡으려고
  // 그려지는 순간 콘솔 오류로 알린다. 시험은 콘솔 오류를 모아 빈 배열로 단언한다
  await page.evaluateOnNewDocument(() => {
    const seen = new Set()
    new MutationObserver(() => {
      for (const v of document.querySelectorAll("svg[data-missing]")) {
        if (seen.has(v)) continue
        seen.add(v)
        console.error(`아이콘 없음 ${v.getAttribute("data-i")}`)
      }
    }).observe(document, { childList: true, subtree: true })
  })
  return page
}

/**
 * 웹 글꼴이 다 받아질 때까지 — 글꼴(Pretendard · font-display block)이 들어오면 글이 다시 줄바꿈해 아래 칸이 밀린다.
 * 요청 가로채기를 켠 쪽은 Puppeteer가 캐시를 꺼 글꼴을 쪽마다 새로 받으므로, 그 전에 누르면 누를 자리를 잰 뒤 단추가 밀려 누름이 빗나간다
 * (B8 H-9 · 시험 위생 ⑬). 그림 틀(rAF)은 기다리지 않음 — 뒤 탭은 그리기가 멈춰 끝나지 않는다(위생 ⑪)
 * @param {import("puppeteer").Page | import("puppeteer").Frame} page
 */
export async function fontsReady(page) {
  await page.evaluate(async () => {
    await document.fonts.load("1em Pretendard")
    await document.fonts.ready
  })
}

/**
 * 주소로 가서 글꼴까지 받음 — e2e는 page.goto를 바로 쓰지 않고 이것으로(시험 위생 ⑬)
 * @param {import("puppeteer").Page | import("puppeteer").Frame} page @param {string} url @param {import("puppeteer").GoToOptions} [o]
 */
export async function visit(page, url, o) {
  const res = await page.goto(url, o)
  await fontsReady(page)
  return res
}
