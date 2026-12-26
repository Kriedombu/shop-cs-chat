// 배포 뒤 확인의 브라우저 몫(Chrome · Puppeteer — check:deploy after · restart · redeploy · sleep) — 결정 D-045
//   T-46: 제3자 쿠키를 막은 Chrome(launch blockThirdPartyCookies)에서 쇼핑몰 위젯 → 인박스(SSE) → 상담원 답 → 위젯
//   T-121: 허용 목록 밖 쪽에 위젯 문서를 끼우면 frame-ancestors가 막음 · embed.js가 iframe을 뗌(T-37)
//   D4: 쪽마다 콘솔 오류 · 쪽 오류 · 5xx · 실패한 요청 · http 요청(혼합 콘텐츠 — 배포 뒤 점검)
//   고객사마다 맥락을 나눔 — 같은 맥락이면 둘째 로그인이 첫 세션을 바꿈(T-206)
import seed from "../../src/server/seed-data.json" with { type: "json" }
import { COPY } from "../../src/copy.js"
import { openPage, pathOf, visit } from "../../test/e2e/browser.mjs"
import { inboxBand, present, shopWidget, until } from "../repro/kit.mjs"
import { MARK } from "./probe.mjs"

/**
 * @typedef {import("./probe.mjs").Base} Base
 * @typedef {import("puppeteer").Page} Page
 */

/**
 * 쪽을 지켜봄 — 문제 줄을 모아 둠(배열을 돌려줌)
 * @param {Page} page @param {{ secure: boolean, allow?: RegExp }} o allow: 이 쪽에서 나야 맞는 콘솔 오류(막힌 틀 등)
 */
export function watchPage(page, o) {
  /** @type {string[]} */
  const bad = []
  page.on("console", (m) => {
    const t = m.text()
    // 응답 상태(401 · 404)를 브라우저가 찍는 줄은 뺌 — 상태는 확인이 따로 봄(e2e newPage와 같은 기준)
    if (m.type() !== "error" || t.startsWith("Failed to load resource")) return
    if (o.allow?.test(t)) return
    bad.push(`콘솔 오류: ${t.slice(0, 160)}`)
  })
  page.on("pageerror", (e) => bad.push(`쪽 오류: ${String(e).slice(0, 160)}`))
  page.on("response", (r) => {
    if (r.status() >= 500) bad.push(`${r.status()} ${pathOf(r.url())}`)
    // 정적 파일 404 — 다시 배포 뒤 열린 쪽이 없는 파일을 부름(배포 뒤 점검 「낡은 조각」)
    if (r.status() === 404 && /\.(js|css|woff2?)$/.test(pathOf(r.url())))
      bad.push(`정적 파일 404: ${pathOf(r.url())}`)
  })
  page.on("request", (r) => {
    if (o.secure && r.url().startsWith("http://"))
      bad.push(`http 요청(혼합 콘텐츠): ${r.url().slice(0, 120)}`)
  })
  page.on("requestfailed", (r) => {
    const why = r.failure()?.errorText ?? ""
    // 쪽을 떠나며 끊은 스트림 · 일부러 막은 틀은 실패가 아님
    if (/ERR_ABORTED|ERR_BLOCKED_BY_RESPONSE/.test(why)) return
    bad.push(`요청 실패: ${pathOf(r.url())} ${why}`)
  })
  return bad
}

/**
 * 데모 계정으로 인박스 — 목록이 보일 때까지
 * @param {import("puppeteer").BrowserContext} ctx @param {string} server @param {"a" | "b"} t @param {boolean} secure
 */
export async function inboxPage(ctx, server, t, secure) {
  const page = await openPage(ctx)
  const bad = watchPage(page, { secure })
  await visit(page, `${server}/login`)
  const btn = `button[data-account="${seed.agents[t].account}"]`
  await until(() => present(page, btn), {
    what: "로그인 단추",
    timeoutMs: 60_000,
  })
  await page.click(btn)
  await until(() => present(page, "a.s-item"), {
    what: `인박스 목록 ${t}`,
    timeoutMs: 30_000,
  })
  return { page, bad }
}

/**
 * D2 · T-46 — 쇼핑몰 위젯 글 → 인박스에 뜸 → 상담원 답 → 위젯에 뜸 → 닫음
 * @param {import("puppeteer").Browser} browser @param {Base} base @param {"a" | "b"} t @param {boolean} secure
 * @returns {Promise<{ problems: string[], notes: string[], changed: string[] }>}
 */
export async function conversationFlow(browser, base, t, secure) {
  const ctx = await browser.createBrowserContext()
  /** @type {string[]} */
  const problems = []
  /** @type {string[]} */
  const notes = []
  /** @type {string[]} */
  const changed = []
  /** @type {string[]} */
  let widgetBad = []
  try {
    const inbox = await inboxPage(ctx, base.server, t, secure)
    const w = await shopWidget(ctx, base.shops[t], seed.widgets[t], (p) => {
      widgetBad = watchPage(p, { secure })
    })
    const said = `${MARK} 손님 글 ${t} ${new Date().toISOString().slice(11, 19)}`
    const t0 = Date.now()
    await w.send(said)
    const auth = await w.auth()
    changed.push(`위젯 대화 ${t} ${auth.conversationId}`)
    const row = `a.s-item[data-id="${auth.conversationId}"]`
    await until(() => present(inbox.page, row), {
      what: `인박스에 새 대화(SSE) ${t}`,
      timeoutMs: 20_000,
    })
    notes.push(`D2 ${t}: 위젯 글 → 인박스 ${Date.now() - t0}ms`)
    // 위젯 쪽을 뒤에 열어 인박스가 뒤 탭 — 뒤 탭은 rAF가 돌지 않아 누르기가 끝나지 않음(위생 ⑪)
    await inbox.page.bringToFront()
    await inbox.page.click(row)
    await until(() => present(inbox.page, ".a-reply textarea"), {
      what: "답장 칸",
    })
    const reply = `${MARK} 상담원 답 ${t}`
    await inbox.page.type(".a-reply textarea", reply)
    const t1 = Date.now()
    await inbox.page.click(".a-reply .s-btn[data-v='primary']")
    await until(async () => (await w.count(reply)) >= 1, {
      what: `위젯에 상담원 답 ${t}`,
      timeoutMs: 20_000,
    })
    notes.push(
      `D2 ${t}: 상담원 답 → 위젯 ${Date.now() - t1}ms(제3자 쿠키 막음)`,
    )
    const closed = await inbox.page.evaluate(
      async (id) =>
        (
          await fetch(`/api/inbox/conversations/${id}/status`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ status: "done" }),
          })
        ).status,
      auth.conversationId,
    )
    if (closed === 200) changed.push(`닫음(완료) ${auth.conversationId}`)
    else problems.push(`D2 ${t}: 만든 대화 닫기 ${closed}`)
    problems.push(...inbox.bad.map((x) => `인박스 ${t} ${x}`))
  } catch (e) {
    problems.push(
      `D2 ${t}: ${String(/** @type {Error} */ (e).message).split("\n")[0]}`,
    )
  } finally {
    problems.push(...widgetBad.map((x) => `쇼핑몰 ${t} ${x}`))
    await ctx.close().catch(() => {})
  }
  return { problems, notes, changed }
}

/**
 * T-121 · T-37 — 쇼핑몰 B 쪽(고객사 A의 허용 목록 밖)에 고객사 A 위젯 문서를 끼움 → 틀이 막힘 · embed.js가 넣은 iframe은 떼어짐
 * @param {import("puppeteer").Browser} browser @param {Base} base
 */
export async function offListFlow(browser, base) {
  const ctx = await browser.createBrowserContext()
  /** @type {string[]} */
  const problems = []
  try {
    const page = await openPage(ctx)
    // 막힌 틀의 CSP 오류는 나야 맞음
    const bad = watchPage(page, {
      secure: false,
      allow: /frame-ancestors|Refused to frame/,
    })
    await visit(page, `${base.shops.b}/`)
    const src = `${base.server}/w/${seed.widgets.a}`
    await page.evaluate((u) => {
      const f = document.createElement("iframe")
      f.src = u
      f.id = "deploy-check-direct"
      document.body.append(f)
    }, src)
    const blocked = await until(
      async () => {
        const el = await page.$("#deploy-check-direct")
        const fr = await el?.contentFrame()
        if (!fr) return false
        // 막힌 틀은 오류 쪽(chrome-error)으로 가고 위젯 단추가 없음
        return fr.url().startsWith("chrome-error://") ? true : false
      },
      { what: "허용 목록 밖 틀이 막힘", timeoutMs: 15_000 },
    ).catch(() => false)
    if (!blocked)
      problems.push("T-121: 쇼핑몰 B 쪽에서 고객사 A 위젯 문서가 막히지 않음")
    await page.evaluate(
      (s, id) => {
        const el = document.createElement("script")
        el.src = `${s}/embed.js`
        el.dataset.widget = id
        el.async = true
        document.body.append(el)
      },
      base.server,
      seed.widgets.a,
    )
    const gone = await until(
      async () =>
        (await page.$$eval(
          "iframe",
          (fs, id) =>
            fs.filter(
              (f) =>
                f.src.includes(`/w/${id}`) && f.id !== "deploy-check-direct",
            ).length,
          seed.widgets.a,
        )) === 0,
      { what: "embed.js가 iframe을 뗌", timeoutMs: 20_000 },
    ).catch(() => false)
    if (!gone)
      problems.push(
        "T-37: 허용 목록 밖 쪽의 embed.js가 20초 안에 iframe을 떼지 않음",
      )
    problems.push(...bad.map((x) => `허용 목록 밖 쪽 ${x}`))
  } finally {
    await ctx.close().catch(() => {})
  }
  return problems
}

/**
 * 다시 시작 · 다시 배포 · 잠듦을 지켜볼 쪽 둘(인박스 A · 쇼핑몰 A 위젯) — 상태를 1초마다 적음(T-123)
 * @param {import("puppeteer").Browser} browser @param {Base} base @param {boolean} secure
 */
export async function watchers(browser, base, secure) {
  const ctx = await browser.createBrowserContext()
  const inbox = await inboxPage(ctx, base.server, "a", secure)
  /** @type {string[]} */
  let widgetBad = []
  const w = await shopWidget(ctx, base.shops.a, seed.widgets.a, (p) => {
    widgetBad = watchPage(p, { secure })
  })
  await w.send(`${MARK} 지켜보기 ${new Date().toISOString().slice(11, 19)}`)
  /** 지금 모습 한 줄 — 인박스 주소 · 띠 상태 / 위젯 창 글의 연결 상태 */
  const snap = async () => {
    const loc = await inbox.page
      .evaluate(() => location.pathname + location.search)
      .catch(() => "?")
    const path = loc.split("?")[0]
    const ended = /[?&]ended=1\b/.test(loc)
    const band = path.startsWith("/inbox")
      ? ((await inboxBand(inbox.page)) ?? "없음")
      : "-"
    const win = await w.winText().catch(() => "")
    const W = COPY.widget
    const widget = win.includes(W.lost)
      ? "lost"
      : win.includes(W.reconnecting)
        ? "retry"
        : win.includes(W.notReady)
          ? "notReady"
          : win.includes(W.failed)
            ? "failing"
            : "live"
    return { path, ended, band, widget }
  }
  return {
    snap,
    bad: () => [
      ...inbox.bad.map((x) => `인박스 ${x}`),
      ...widgetBad.map((x) => `위젯 ${x}`),
    ],
    close: () => ctx.close().catch(() => {}),
  }
}
