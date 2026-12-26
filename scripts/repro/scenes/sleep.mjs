// R-106 「서버가 잠듦」 장면(원문 9번 · E81 · E84 · README N62) — 들어오는 요청이 없어 서버가 잠들고, 다시 붙는 요청이 깨움
//   ① 끊음 꼴(첫날 실측 — 열린 SSE가 끊김): 무요청 12초 · 핑이 흐르는 동안에도 잠듦 ② 조용함 꼴: 연결이 열린 채 서버가 멈춤 → 25초 감시
//   사고: 끊긴 줄 모르고 멈춰 있음 · 깨어나는 동안의 준비 중(503)에 다시 붙지 않음(화면) — 깨어난 서버는 새 세대 · 새 파일(로그 · 데이터)
//   지금 코드: 「다시 연결하는 중」 → 깨어남(새 세대) → 인박스는 다시 로그인 · 위젯은 「대화가 복구되지 않았습니다」 · 쓰던 글 남음(E82와 같음)
//   앞단(test/helpers/sleep-proxy.mjs)이 4318을 받고 실제 서버는 4315 — 앱에는 잠듦 손잡이가 없다(실제 프로세스가 멈췄다 새로 뜸)
import { COPY } from "../../../src/copy.js"
import { launch } from "../../../test/e2e/browser.mjs"
import { shopOrigin, startShops } from "../../../test/helpers/shop.mjs"
import {
  agentPage,
  bubbles,
  cleanup,
  inboxBand,
  present,
  query,
  SCENE_SHOP_PORTS,
  shopWidget,
  startScene,
  until,
  visit,
  visitorNew,
  within,
} from "../kit.mjs"

/** @param {ReturnType<typeof import("../kit.mjs").createRecord>} rec */
export async function run(rec) {
  const port = SCENE_SHOP_PORTS.a
  const sc = await startScene({
    stall: true,
    env: { STREAM_RETRY_SCALE: "0.05", SHOP_ORIGINS_A: shopOrigin("a", port) },
  })
  const px = /** @type {NonNullable<typeof sc.px>} */ (sc.px)
  /** @type {import("puppeteer").Browser | null} */
  let browser = null
  /** @type {Awaited<ReturnType<typeof startShops>> | null} */
  let shops = null
  /** 인박스 쪽 Chrome(장면 도구 agentPage가 하나씩 띄움) @type {import("puppeteer").Browser[]} */
  const inboxes = []
  /** 위젯 쪽 맥락(잠들기 전마다 하나 — 정리에서 닫음) @type {import("puppeteer").BrowserContext[]} */
  const contexts = []
  try {
    browser = await launch()
    shops = await startShops({ server: sc.url, shops: [{ key: "a", port }] })
    const b = browser
    const shopUrl = shops.url.a

    /**
     * 잠들기 전 — 인박스(새 문의를 연 채 쓰던 답장) · 위젯(새 맥락 — 대화 하나 · 쓰던 글)
     * @param {string} tag
     */
    const ready = async (tag) => {
      const ctx = await b.createBrowserContext()
      contexts.push(ctx)
      const { browser: ib, page } = await agentPage(sc)
      inboxes.push(ib)
      const v = await visitorNew(sc, `재현 잠듦 ${tag} — 손님 첫 글`)
      await visit(page, `${sc.url}/inbox/c/${v.conversationId}`)
      await until(
        async () => (await bubbles(page, `재현 잠듦 ${tag} — 손님 첫 글`)) >= 1,
        { what: "연 대화" },
      )
      const draft = `재현 잠듦 ${tag} — 쓰던 답장`
      await page.type(".a-reply textarea", draft)
      const w = await shopWidget(/** @type {any} */ (ctx), shopUrl)
      await w.send(`재현 잠듦 ${tag} — 위젯 첫 글`)
      const wDraft = `재현 잠듦 ${tag} — 위젯 쓰던 글`
      await w.page.bringToFront()
      await w.f.type("textarea", wDraft)
      return { page, w, draft, wDraft, ctx }
    }

    /**
     * 잠든 뒤 — 끊김을 알아챔 → 깨어남 → 인박스 다시 로그인 · 위젯 복구 안 됨 · 쓰던 글
     * @param {Awaited<ReturnType<typeof ready>>} r @param {number} wakes @param {number} noticeMs @param {string} tag
     */
    const afterWake = async (r, wakes, noticeMs, tag) => {
      const t0 = Date.now()
      const [inboxNoticed, widgetNoticed] = await Promise.all([
        within(
          async () =>
            (await inboxBand(r.page)) === "reconnecting" ||
            new URL(r.page.url()).pathname === "/login",
          noticeMs,
          "인박스가 끊김을 알아챔",
        ),
        within(
          async () =>
            (await r.w.winText().catch(() => "")).includes(
              COPY.widget.reconnecting,
            ),
          noticeMs,
          "위젯이 끊김을 알아챔",
        ),
      ])
      const noticedIn = Date.now() - t0
      const woke = await within(
        () => px.stats.wakes === wakes + 1,
        20_000,
        "깨어남",
      )
      const newGen = woke && px.generations.at(-1) !== px.generations.at(-2)
      const toLogin = await within(
        () => new URL(r.page.url()).pathname === "/login",
        15_000,
        "인박스 로그인으로",
      )
      let lostBanner = false
      if (toLogin) {
        await until(() => present(r.page, 'button[data-account="agent-a"]'), {
          what: "로그인 단추",
        })
        await r.page.click('button[data-account="agent-a"]')
        lostBanner = await within(
          () => present(r.page, ".a-slot .s-banner[data-lost]"),
          10_000,
          "원래 대화 안내",
        )
      }
      // 로그인으로 가지 않았으면 지금 화면의 답장 칸
      const inboxDraft = await r.page
        .$eval(
          ".a-reply textarea",
          (t) => /** @type {HTMLTextAreaElement} */ (t).value,
        )
        .catch(() => "")
      const widgetLost = await within(
        async () =>
          (await r.w.winText().catch(() => "")).includes(COPY.widget.lost),
        20_000,
        "위젯 복구 안 됨",
      )
      const widgetDraft = await r.w.f
        .$eval("textarea", (t) => /** @type {HTMLTextAreaElement} */ (t).value)
        .catch(() => "")
      rec.note(
        `${tag}: 끊김을 알아챔 — 인박스 ${inboxNoticed ? "예" : "아니오"} · 위젯 ${widgetNoticed ? "예" : "아니오"}(${noticedIn}ms) · 깨어남 ${woke ? "예" : "아니오"} · 새 세대 ${newGen ? "예" : "아니오"}`,
      )
      rec.note(
        `${tag}: 인박스 ${toLogin ? "다시 로그인 → 원래 대화 안내 " + (lostBanner ? "뜸" : "안 뜸") : "로그인으로 가지 않음"} · 쓰던 답장 ${inboxDraft === r.draft ? "남음" : "사라짐"} · 위젯 「${COPY.widget.lost}」 ${widgetLost ? "뜸" : "안 뜸"} · 쓰던 글 ${widgetDraft === r.wDraft ? "남음" : "사라짐"}`,
      )
      await rec.shot(
        r.page,
        `${tag === "① 끊음" ? "cut" : "silent"}-inbox`,
        `${tag} 깨어난 뒤 인박스`,
      )
      await rec.shot(
        r.w.page,
        `${tag === "① 끊음" ? "cut" : "silent"}-widget`,
        `${tag} 깨어난 뒤 위젯`,
      )
      return (
        inboxNoticed &&
        widgetNoticed &&
        woke &&
        newGen &&
        toLogin &&
        lostBanner &&
        inboxDraft === r.draft &&
        widgetLost &&
        widgetDraft === r.wDraft
      )
    }

    // ① 끊음 꼴 — 무요청 12초(핑 10초가 한 번은 지나감 · 서버가 보내는 것은 깨워 두지 못함)
    const cut = await ready("끊음")
    const rowsBefore = query(sc, "SELECT count(*) AS n FROM message")[0]?.n
    const genBefore = px.generations.at(-1)
    let wakes = px.stats.wakes
    px.setIdle(12_000, "cut")
    await until(() => px.stats.sleeps === 1, {
      what: "잠듦",
      timeoutMs: 20_000,
    })
    px.setIdle(null)
    rec.note(
      `① 끊음: 무요청 12초에 잠듦 — 잠들 때 들어오는 요청 없이 서버가 보낸 바이트 ${px.stats.outboundAtSleep[0] ?? 0}(핑)`,
    )
    const cutOk = await afterWake(cut, wakes, 15_000, "① 끊음")
    rec.note(
      `데이터 · 로그: 잠들기 전 세대 ${genBefore} · 메시지 ${rowsBefore}줄 → 깨어난 세대 ${px.generations.at(-1)} · 메시지 ${query(sc, "SELECT count(*) AS n FROM message")[0]?.n}줄(새 파일 — 시드만) · 지나간 세대 ${px.generations.length}개 · 깨어난 서버 로그 boot.generation ${sc.lines.find((l) => l.event === "boot.generation")?.generation ?? "없음"}`,
    )

    // ② 조용함 꼴 — 연결이 열린 채 서버가 멈춤 → 25초 감시
    const quiet = await ready("조용함")
    wakes = px.stats.wakes
    await px.fallAsleep("silent")
    const quietOk = await afterWake(quiet, wakes, 35_000, "② 조용함")
    return { incident: !cutOk || !quietOk }
  } finally {
    await cleanup(rec, [
      ["위젯 맥락", () => Promise.all(contexts.map((ctx) => ctx.close()))],
      ["인박스 Chrome", () => Promise.all(inboxes.map((ib) => ib.close()))],
      ["Chrome", () => browser?.close()],
      ["쇼핑몰", () => shops?.stop()],
      ["서버", () => sc.stop()],
    ])
  }
}
