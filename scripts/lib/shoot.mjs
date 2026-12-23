// 한 브라우저의 여러 탭에서 그림을 찍는 도우미 — 찍기는 한 번에 하나 · 찍기 전에 그 탭을 앞으로(결정 D-029)
// 까닭: 헤드리스 Chrome은 앞에 있지 않은 탭을 그리지 않을 수 있어, 탭 여럿이 동시에 찍으면 Page.captureScreenshot이 멈춘다
// (2026-12-24 sian-shots 폭 셋 동시 — 시간 초과로 재현. DOM 검사는 뒤 탭에서도 되므로 동시에 두고 찍기만 줄 세움)

/** @type {Promise<unknown>} */
let queue = Promise.resolve()

/**
 * @template T
 * @param {import("puppeteer").Page} page
 * @param {() => Promise<T>} take 찍는 일(page.screenshot · element.screenshot)
 * @returns {Promise<T>}
 */
export function shoot(page, take) {
  const run = queue.then(async () => {
    await page.bringToFront()
    return take()
  })
  queue = run.catch(() => undefined)
  return run
}
