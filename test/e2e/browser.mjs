// e2e가 Chrome(Puppeteer)을 띄우고 새 쪽을 여는 곳 — 여기 하나(시험 위생: 새 쪽 열기 · 띄우기 설정이 파일마다 갈리지 않게)
// 렌더 검사(kriedombu-ui checkRender) · axe는 화면이 생기는 순서에서 이 옆 한 곳(axe.mjs · render.mjs)에 붙인다
import { afterEach, beforeEach } from "node:test"
import puppeteer from "puppeteer"
import { cleanup } from "../helpers/cleanup.mjs"

/**
 * @param {{ blockThirdPartyCookies?: boolean, acceptInsecureCerts?: boolean }} [o] 제3자 쿠키 막기(T-46 — Chrome 시험 플래그: 분할하지 않은 제3자 쿠키를 막음 · README N16에서 잰 값)
 */
export async function launch(o = {}) {
  return puppeteer.launch({
    timeout: 30_000,
    // 로컬 배포 확인의 HTTPS 앞단(자체 서명 — scripts/deploy/tls-front.mjs)만 켬
    ...(o.acceptInsecureCerts ? { acceptInsecureCerts: true } : {}),
    // 파이프로 붙음(시험 위생 ④) — 띄운 node가 SIGKILL 등으로 죽으면 파이프가 닫혀 Chrome도 끝남.
    //   기본(웹소켓)은 Chrome을 따로 프로세스 묶음으로 띄워(@puppeteer/browsers detached) 실행기가 묶음째 끊어도 닿지 않고,
    //   node의 종료 처리기가 돌지 못하면 고아로 남는다(2026-12-26 잼: node SIGKILL 뒤 기본 · detached:false는 남음 · pipe는 끝남 —
    //   끊긴 장면의 Chrome 넷이 약 1.95GB를 쥔 채 H-10 2차 내내 남아 과부하를 보탰다)
    pipe: true,
    args: o.blockThirdPartyCookies
      ? ["--test-third-party-cookie-phaseout"]
      : [],
  })
}

// 시험마다 새 브라우저 맥락(시험 위생 ⑭) — 시험 안에서 연 쪽은 그 시험의 맥락(브라우저마다 하나)에 두고, 시험이 끝나면 맥락째 닫는다.
//   기본 맥락을 시험끼리 함께 쓰면 앞 시험이 닫지 않은 쪽의 위젯이 계속 살아 다시 붙고, 쿠키(되찾기) · 저장소(토큰)도 이어져
//   뒤 시험의 방문자를 되찾아 그 토큰을 폐기했다(B9 CI 5e969b9 T-110 401 · R-018 T-111 — 늦음 주입으로 재현 · 재현 기록 R-101).
//   맥락은 쿠키 · 저장소를 나누지 않는다(Puppeteer BrowserContext). 한 시험 안의 쪽끼리는 같은 맥락(탭 둘 · 새로고침)
//   시험 밖(갈고리 · 장면 스크립트)에서 연 쪽은 기본 맥락 — 연 쪽이 닫는다
/** @type {Map<import("puppeteer").Browser, import("puppeteer").BrowserContext> | null} */
let scope = null
beforeEach(() => {
  scope = new Map()
})
// 맥락 닫기는 한도 안에서(시험 위생 ⑮ · C-037 꼴 36) — 과부하에 CDP가 멈춰도 다음 시험으로 가고 stderr에 한 줄
afterEach(async () => {
  const s = scope
  scope = null
  await cleanup(
    { note: (line) => process.stderr.write(`${line}\n`) },
    [...(s?.values() ?? [])].map((ctx, i) => [
      `시험 맥락 ${i + 1} 닫기`,
      () => ctx.close(),
    ]),
  )
})

/** 새 쪽이 들 맥락 — 브라우저면 지금 시험의 맥락(없으면 만듦) · 맥락을 넘기면 그것 @param {import("puppeteer").Browser | import("puppeteer").BrowserContext} b */
async function contextOf(b) {
  if (!scope || !("createBrowserContext" in b)) return b
  let ctx = scope.get(b)
  if (!ctx) {
    ctx = await b.createBrowserContext()
    scope.set(b, ctx)
  }
  return ctx
}

/**
 * 요청 · 응답 주소의 경로만(출처 · 쿼리를 뺌) — 앱이 주소에 쿼리를 더해도 견줌이 깨지지 않게(시험 위생 ⑱ · 재현 기록 R-307: T-206이 스트림에 `?agent=`를 더하자 `endsWith`로 견주던 시험 · 장면이 30초 기다림)
 * @param {string} url
 */
export const pathOf = (url) => new URL(url).pathname

/** 이 메서드 · 경로의 요청인지 @param {import("puppeteer").HTTPRequest} r @param {string} path @param {string} [method] */
export const requestIs = (r, path, method = "GET") =>
  r.method() === method && pathOf(r.url()) === path

/** @param {import("puppeteer").Browser | import("puppeteer").BrowserContext} browser */
export async function openPage(browser) {
  const page = await (await contextOf(browser)).newPage()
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
