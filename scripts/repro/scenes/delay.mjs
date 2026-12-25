// R-101 「새 메시지 반영 지연」 장면 — 손님 글이 인박스에 · 상담원 답이 위젯에 얼마 만에 보이는지 네 자리에서 잼
//   ① 인박스가 처음 붙는 스트림의 스냅샷을 읽는 동안 쓴 글(구독 먼저) ② 끊긴 뒤 저장분 없이 다시 붙기(머리글 바로)
//   ③ 연 대화의 앞 말풍선이 늦게 자란 뒤 새 글(맨 아래 따라감) ④ 연결이 열린 채 아무것도 안 옴(25초 감시)
//   사고: 서버에는 글이 있는데(데이터 — 직접 쓴 SQL) 화면에 안 보이거나 늦게(화면) · 다시 붙은 줄(로그)
//   지금 코드: 구독 먼저 · 머리글을 바로 내보냄 · 맨 아래 붙음(ResizeObserver) · 25초 감시(README N33)
//   앞단(test/helpers/sleep-proxy.mjs)이 4318을 받고 실제 서버는 4315 — ④는 앞단이 지금 응답들을 멈춤(서버는 그대로)
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { COPY } from "../../../src/copy.js"
import { PING_MS } from "../../../src/server/stream.js"
import { launch, openPage, pathOf } from "../../../test/e2e/browser.mjs"
import { shopOrigin, startShops } from "../../../test/helpers/shop.mjs"
import {
  bubbles,
  cleanup,
  inboxBand,
  logLines,
  otherReply,
  present,
  query,
  SCENE_SHOP_PORTS,
  shopWidget,
  startScene,
  until,
  visit,
  visitorSay,
  within,
} from "../kit.mjs"

/** 화면에 보이기까지 기다리는 한도 — 지금 코드는 1초 안팎(25초 감시 자리는 35초) */
const SHOW_MS = 5000
const STALL_MS = 35_000

/** @param {ReturnType<typeof import("../kit.mjs").createRecord>} rec */
export async function run(rec) {
  const dir = mkdtempSync(join(tmpdir(), "scs-repro-delay-"))
  const drop = join(dir, "drop")
  // 스냅샷 붙잡기 — 이 파일이 있는 동안 열린 스트림은 스냅샷 본문을 읽은 뒤 · 기준 ID를 읽기 전에서 멈춤(①에서만 만듦)
  const gate = join(dir, "snapshot")
  const port = SCENE_SHOP_PORTS.a
  const sc = await startScene({
    stall: true,
    env: {
      SCS_FAULT_STREAM_DROP: `hold:${drop}`,
      SCS_FAULT_SNAPSHOT_GATE: `gate:${gate}`,
      STREAM_RETRY_SCALE: "0.05",
      SHOP_ORIGINS_A: shopOrigin("a", port),
    },
  })
  /** @type {import("puppeteer").Browser | null} */
  let browser = null
  /** @type {Awaited<ReturnType<typeof startShops>> | null} */
  let shops = null
  /** 보이기까지 걸린 시간(못 보면 null) @param {() => Promise<unknown>} cond @param {number} ms @param {string} what */
  const timed = async (cond, ms, what) => {
    const t0 = Date.now()
    return (await within(cond, ms, what)) ? Date.now() - t0 : null
  }
  /** @param {number | null} ms */
  const shown = (ms) => (ms === null ? "안 보임" : `${ms}ms`)
  /** 서버에 그 글이 있는지(직접 쓴 SQL) @param {string} body */
  const stored = (body) =>
    query(sc, "SELECT id, created_at FROM message WHERE body = ?", body).length
  try {
    browser = await launch()
    shops = await startShops({ server: sc.url, shops: [{ key: "a", port }] })
    const w = await shopWidget(browser, shops.url.a)
    await w.send("재현 지연 — 첫 글")
    const v = await w.auth()
    const row = `a.s-item[data-id="${v.conversationId}"]`

    // ① 구독 먼저 — 인박스가 처음 붙는 스트림의 스냅샷 읽기를 붙잡은 채(머리글은 읽기에 들어간 같은 동기 구간에서 나감) 손님 글
    const page = await openPage(browser)
    writeFileSync(gate, "")
    const opened = page.waitForResponse(
      (r) => pathOf(r.url()) === "/api/inbox/stream",
    )
    await visit(page, `${sc.url}/login`)
    await until(() => present(page, 'button[data-account="agent-a"]'), {
      what: "로그인 단추",
    })
    await page.click('button[data-account="agent-a"]')
    await opened
    const during = "재현 지연 — 스냅샷을 읽는 동안 손님 글"
    await visitorSay(sc, v, during)
    rmSync(gate)
    const rowText = () =>
      page.$eval(row, (r) => r.textContent ?? "").catch(() => "")
    const subscribe = await timed(
      async () => (await rowText()).includes(during),
      SHOW_MS,
      "인박스 목록에 읽는 동안 쓴 글",
    )
    rec.note(
      `① 구독 먼저: 스냅샷을 읽는 동안 쓴 손님 글 — 서버에 ${stored(during)}줄 · 인박스 목록 ${shown(subscribe)}`,
    )
    await rec.shot(
      page,
      "subscribe",
      `스냅샷을 읽는 동안 쓴 글 — 인박스 목록 ${shown(subscribe)}`,
    )

    // ② 머리글 바로 — 끊긴 뒤 저장분 없이 다시 붙을 때 위젯 띠가 떠 있는 시간
    await w.f.evaluate((t) => {
      const box = /** @type {HTMLElement} */ (document.querySelector(".a-win"))
      /** @type {[boolean, number][]} */
      const log = []
      ;/** @type {any} */ (window).__band = log
      let on = false
      new MutationObserver(() => {
        const now = box.innerText.includes(t)
        if (now !== on) log.push([(on = now), performance.now()])
      }).observe(box, { subtree: true, childList: true, characterData: true })
    }, COPY.widget.reconnecting)
    writeFileSync(drop, "")
    /** @type {[boolean, number][]} */
    let band = []
    await within(
      async () => {
        band = await w.f.evaluate(() => /** @type {any} */ (window).__band)
        return band.length >= 2
      },
      2 * PING_MS,
      "위젯 띠가 떴다 사라짐",
    )
    const bandMs =
      band.length >= 2
        ? Math.round(
            /** @type {any} */ (band[1])[1] - /** @type {any} */ (band[0])[1],
          )
        : null
    const headers = bandMs !== null && bandMs < PING_MS / 2
    rec.note(
      `② 머리글 바로: 끊긴 뒤 저장분 없이 다시 붙기 — 위젯 「${COPY.widget.reconnecting}」 띠 ${bandMs === null ? "사라지지 않음" : `${bandMs}ms`}(핑 ${PING_MS}ms) · 로그 저장분으로 이어 줌 ${logLines(sc, "stream.resumed").length}줄`,
    )
    await rec.shot(
      w.page,
      "headers",
      `다시 붙은 위젯 — 띠 ${bandMs ?? "그대로"}ms`,
    )

    // ③ 맨 아래 따라감 — 연 대화의 앞 말풍선이 늦게 자란 뒤(글꼴 · 그림이 늦게 옴) 새 손님 글
    await page.bringToFront()
    await page.click("#a-tab-all")
    await until(() => present(page, row), { what: "전체 탭의 그 줄" })
    await page.click(row)
    await until(async () => (await bubbles(page, during)) >= 1, {
      what: "연 대화",
    })
    const lastVisible = () =>
      page.evaluate(() => {
        const m = /** @type {HTMLElement} */ (document.querySelector(".a-msgs"))
        const last = /** @type {HTMLElement} */ (
          document.querySelector(".a-msgs .s-msgs")?.lastElementChild
        )
        return (
          last.getBoundingClientRect().bottom <=
          m.getBoundingClientRect().bottom + 8
        )
      })
    await until(lastVisible, { what: "연 대화 맨 아래" })
    await page.$eval(".a-msgs .s-msgs .s-bub", (b) => {
      ;/** @type {HTMLElement} */ (b).style.paddingBottom = "1200px"
    })
    const grown = "재현 지연 — 자란 뒤 손님 글"
    await visitorSay(sc, v, grown)
    const pin = await timed(
      async () => (await bubbles(page, grown)) >= 1 && (await lastVisible()),
      SHOW_MS,
      "자란 뒤 새 글이 보이는 자리에",
    )
    const fresh = await present(
      page,
      "#app .w-col[data-key='main'] > .a-slot .s-btn",
    )
    rec.note(
      `③ 맨 아래 따라감: 앞 말풍선이 1200px 자란 뒤 손님 글 — 서버에 ${stored(grown)}줄 · 보이는 자리에 ${shown(pin)} · 「새 글 N개」 단추 ${fresh ? "뜸" : "없음"}`,
    )
    await rec.shot(page, "pin", `자란 뒤 새 글 — ${shown(pin)}`)

    // ④ 25초 감시 — 연결이 열린 채 아무것도 안 옴(앞단이 지금 응답들을 멈춤 · 서버는 그대로)
    const stall = /** @type {() => void} */ (sc.stall)
    stall()
    const quietIn = "재현 지연 — 멈춘 동안 손님 글"
    const quietOut = "재현 지연 — 멈춘 동안 상담원 답"
    await visitorSay(sc, v, quietIn)
    await otherReply(sc, v.conversationId, quietOut)
    const [toInbox, toWidget] = await Promise.all([
      timed(
        async () => (await bubbles(page, quietIn)) >= 1,
        STALL_MS,
        "인박스에 멈춘 동안 글",
      ),
      timed(
        async () => (await w.count(quietOut)) >= 1,
        STALL_MS,
        "위젯에 멈춘 동안 답",
      ),
    ])
    rec.note(
      `④ 25초 감시: 연결이 열린 채 멈춤 — 서버에 손님 글 ${stored(quietIn)}줄 · 답 ${stored(quietOut)}줄 · 인박스 ${shown(toInbox)} · 위젯 ${shown(toWidget)} · 지금 띠 ${(await inboxBand(page)) ?? "없음"}`,
    )
    await rec.shot(
      page,
      "stall-inbox",
      `멈춘 동안 손님 글 — 인박스 ${shown(toInbox)}`,
    )
    await rec.shot(
      w.page,
      "stall-widget",
      `멈춘 동안 답 — 위젯 ${shown(toWidget)}`,
    )
    return {
      incident:
        subscribe === null ||
        !headers ||
        pin === null ||
        fresh ||
        toInbox === null ||
        toWidget === null,
    }
  } finally {
    rmSync(gate, { force: true })
    await cleanup(rec, [
      ["Chrome", () => browser?.close()],
      ["쇼핑몰", () => shops?.stop()],
      ["서버", () => sc.stop()],
    ])
    rmSync(dir, { recursive: true, force: true })
  }
}
