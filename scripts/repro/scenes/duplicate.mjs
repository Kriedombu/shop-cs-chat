// R-103 「중복 표시」 장면 — 인박스: 내 답장 · 손님이 같은 글을 다시 보냄(같은 clientId) · 다시 붙는 사이에 온 글 / 위젯: 내 글 · 같은 글 다시 보냄 · 다시 붙는 사이에 온 답
//   사고: 같은 글이 화면에 두 번(화면) · 같은 clientId가 메시지 두 줄(데이터 — 직접 쓴 SQL docs/sql/duplicate-messages.sql same-body-2s) · 다시 붙은 스트림이 같은 이벤트를 두 번(로그 · 화면)
//   지금 코드: 화면은 마지막 순번 이하를 버림(isNewer) · 메시지 ID로 한 번 더(인박스 c.messages · 위젯 state.seen) · 서버 ④ 모아 둔 것은 넘긴 순번보다 큰 것만 · 같은 clientId면 처음 것(고유 색인 message_client)
//   다시 붙는 사이: 끊기 손잡이(SCS_FAULT_STREAM_DROP)로 끊고, 읽기 붙잡기(SCS_FAULT_READ_HOLD)로 구독한 뒤 · 읽기 전에 멈춘 채 글을 씀 → 그 글은 저장분과 모아 둔 것 양쪽에 듦
//   스트림이 구독을 마친 신호: 연결 띠가 사라짐(인박스 EventSource open · 위젯 fetch 응답 머리글 — 서버는 머리글을 내보낸 같은 동기 구간에서 구독함)
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { COPY } from "../../../src/copy.js"
import { readQueries } from "../../sql-cases/scenario.mjs"
import { shopOrigin, startShops } from "../../../test/helpers/shop.mjs"
import {
  agentPage,
  bubbles,
  otherReply,
  post,
  query,
  rowIds,
  SCENE_SHOP_PORTS,
  seedData,
  startScene,
  until,
  visit,
  visitorNew,
  visitorSay,
} from "../kit.mjs"
import { openPage } from "../../../test/e2e/browser.mjs"

const SAME_BODY = /** @type {import("../../sql-cases/scenario.mjs").Query} */ (
  readQueries().find((q) => q.name === "same-body-2s")
)

/** @param {ReturnType<typeof import("../kit.mjs").createRecord>} rec */
export async function run(rec) {
  const dir = mkdtempSync(join(tmpdir(), "scs-repro-dup-"))
  const drop = join(dir, "drop")
  const hold = join(dir, "read")
  // 붙잡지 않는 동안은 읽기 붙잡기 파일을 늘 채워 둠(스트림이 열릴 때마다 지우고 지나감) — 사이 장면에서만 멈춤
  let release = true
  const keeper = setInterval(() => {
    if (release && !existsSync(hold)) writeFileSync(hold, "")
  }, 30)
  writeFileSync(hold, "")
  const port = SCENE_SHOP_PORTS.a
  const sc = await startScene({
    env: {
      SCS_FAULT_STREAM_DROP: `hold:${drop}`,
      SCS_FAULT_READ_HOLD: `hold:${hold}`,
      STREAM_RETRY_SCALE: "0.05",
      SHOP_ORIGINS_A: shopOrigin("a", port),
    },
  })
  /** @type {import("puppeteer").Browser | null} */
  let browser = null
  /** @type {Awaited<ReturnType<typeof startShops>> | null} */
  let shops = null
  /**
   * 다시 붙는 사이에 씀 — 붙잡기를 켜고 끊음 → 띠가 떴다 사라지면(구독 끝 · 읽기 전) 씀 → 풂
   * @param {() => Promise<boolean>} reconnecting @param {() => Promise<unknown>} write
   */
  const between = async (reconnecting, write) => {
    release = false
    rmSync(hold, { force: true })
    writeFileSync(drop, "")
    await until(reconnecting, { what: "다시 연결하는 중" })
    await until(async () => !(await reconnecting()), { what: "다시 붙음" })
    await write()
    release = true
  }
  /** 같은 clientId로 두 번 @param {string} path @param {Record<string, string>} headers @param {string} body */
  const twice = async (path, headers, body) => {
    const again = { body, clientId: crypto.randomUUID() }
    const codes = []
    for (let i = 0; i < 2; i++)
      codes.push((await post(sc, path, again, headers)).status)
    return codes
  }
  /** @param {string} body */
  const rows = (body) =>
    query(sc, "SELECT id FROM message WHERE body = ?", body).length
  try {
    // ───── 인박스 ─────
    const p = await agentPage(sc)
    browser = p.browser
    const page = p.page
    // 연결 띠(화면 명세 — .w-top > .s-banner data-phase)
    const band = async () =>
      (await page
        .$eval(
          ".w-top > .s-banner",
          (e) => /** @type {HTMLElement} */ (e).dataset.phase ?? "",
        )
        .catch(() => null)) === "reconnecting"
    const v = await visitorNew(sc, "재현 중복 — 첫 글")
    await until(async () => (await rowIds(page))[0] === v.conversationId, {
      what: "새 문의가 맨 위",
    })
    await page.click(`a.s-item[data-id="${v.conversationId}"]`)
    await until(async () => (await bubbles(page, "재현 중복 — 첫 글")) >= 1, {
      what: "연 대화",
    })
    /** 손님 표지 글이 보이면 그 앞 이벤트는 모두 지나감(스트림은 차례대로) @param {string} mark */
    const settle = async (mark) => {
      await visitorSay(sc, v, mark)
      await until(async () => (await bubbles(page, mark)) >= 1, { what: mark })
    }
    const reply = "재현 중복 — 내 답장"
    await page.type(".a-reply textarea", reply)
    await page.click(".a-reply .s-btn[data-v='primary']")
    await settle("재현 중복 — 표지 하나")
    const again = "재현 중복 — 손님이 다시 보낸 글"
    const codes = await twice(
      `/api/w/conversations/${v.conversationId}/messages`,
      { authorization: `Bearer ${v.token}` },
      again,
    )
    await settle("재현 중복 — 표지 둘")
    const gap = "재현 중복 — 다시 붙는 사이 글"
    await between(band, () => visitorSay(sc, v, gap))
    await settle("재현 중복 — 표지 셋")
    const inbox = {
      reply: await bubbles(page, reply),
      again: await bubbles(page, again),
      gap: await bubbles(page, gap),
    }
    rec.note(
      `화면(인박스 말풍선 수): 내 답장 ${inbox.reply} · 같은 clientId로 다시 보낸 글 ${inbox.again}(응답 ${codes.join("·")}) · 다시 붙는 사이 글 ${inbox.gap}`,
    )
    await rec.shot(
      page,
      "inbox",
      `인박스 — 내 답장 ${inbox.reply} · 다시 보낸 글 ${inbox.again} · 사이 글 ${inbox.gap}`,
    )

    // ───── 위젯(쇼핑몰 A 쪽) ─────
    shops = await startShops({ server: sc.url, shops: [{ key: "a", port }] })
    const shop = await openPage(browser)
    await visit(shop, `${shops.url.a}/`)
    const f = await until(
      async () => {
        const el = await shop.$("iframe")
        const fr = await el?.contentFrame()
        return fr && (await fr.$(".a-launch:not([disabled])").catch(() => null))
          ? fr
          : null
      },
      { what: "위젯 준비" },
    )
    // 누르기 자리 맞춤은 위젯 시험의 일 — 장면은 단추를 DOM으로 누름
    await f.evaluate(() =>
      /** @type {HTMLElement} */ (document.querySelector(".a-launch")).click(),
    )
    await until(() => f.$(".a-widget[data-state='open']"), {
      what: "위젯 열림",
    })
    /** 위젯 말풍선 중 이 글 수 @param {string} t */
    const wb = (t) =>
      f.$$eval(
        ".a-msgs .s-msg:not([data-pending]) .s-bub",
        (es, x) =>
          es.filter(
            (e) => /** @type {HTMLElement} */ (e).innerText.trim() === x,
          ).length,
        t,
      )
    /** 위젯 입력 칸에 쓰고 Enter @param {string} t */
    const wSend = async (t) => {
      await f.focus("textarea")
      await f.type("textarea", t)
      await shop.keyboard.press("Enter")
      await until(async () => (await wb(t)) >= 1, { what: t })
    }
    // 첫 글은 대화를 만든 뒤 스트림이 열려 스냅샷으로 통째로 바뀜 — 겹침은 스트림이 붙은 뒤 보낸 글에서 봄
    await wSend("재현 중복 — 위젯 첫 글")
    const auth = /** @type {{ token: string, conversationId: string }} */ (
      await until(
        () =>
          f.evaluate(
            (k) => JSON.parse(localStorage.getItem(k) ?? "null"),
            `scs:${seedData.widgets.a}`,
          ),
        { what: "위젯 토큰" },
      )
    )
    /** 상담원 표지 답이 보이면 그 앞 이벤트는 모두 지나감 @param {string} mark */
    const wSettle = async (mark) => {
      await otherReply(sc, auth.conversationId, mark)
      await until(async () => (await wb(mark)) >= 1, { what: mark })
    }
    await wSettle("재현 중복 — 위젯 표지 영")
    const mine = "재현 중복 — 위젯 내 글"
    await wSend(mine)
    await wSettle("재현 중복 — 위젯 표지 하나")
    const wAgain = "재현 중복 — 위젯 다시 보낸 글"
    const wCodes = await twice(
      `/api/w/conversations/${auth.conversationId}/messages`,
      { authorization: `Bearer ${auth.token}` },
      wAgain,
    )
    await wSettle("재현 중복 — 위젯 표지 둘")
    const wGap = "재현 중복 — 다시 붙는 사이 답"
    await between(
      async () =>
        (
          await f.$eval(
            ".a-win",
            (e) => /** @type {HTMLElement} */ (e).innerText,
          )
        ).includes(COPY.widget.reconnecting),
      () => otherReply(sc, auth.conversationId, wGap),
    )
    await wSettle("재현 중복 — 위젯 표지 셋")
    const widget = {
      mine: await wb(mine),
      again: await wb(wAgain),
      gap: await wb(wGap),
    }
    rec.note(
      `화면(위젯 말풍선 수): 내 글 ${widget.mine} · 같은 clientId로 다시 보낸 글 ${widget.again}(응답 ${wCodes.join("·")}) · 다시 붙는 사이 답 ${widget.gap}`,
    )
    await rec.shot(
      shop,
      "widget",
      `위젯 — 내 글 ${widget.mine} · 다시 보낸 글 ${widget.again} · 사이 답 ${widget.gap}`,
    )

    // ───── 데이터 · 로그 ─────
    const dup = query(sc, SAME_BODY.sql)
    rec.note(
      `데이터(직접 쓴 SQL — message): 다시 보낸 글 인박스 쪽 ${rows(again)}줄 · 위젯 쪽 ${rows(wAgain)}줄 · docs/sql/duplicate-messages.sql same-body-2s ${dup.length}줄`,
    )
    const resumed = sc.lines.filter((l) => l.event === "stream.resumed").length
    rec.note(`로그: 저장분으로 이어 줌(stream.resumed) ${resumed}줄`)
    const counts = [...Object.values(inbox), ...Object.values(widget)]
    return {
      incident:
        counts.some((n) => n !== 1) ||
        dup.length > 0 ||
        rows(again) !== 1 ||
        rows(wAgain) !== 1,
    }
  } finally {
    clearInterval(keeper)
    await browser?.close()
    await shops?.stop()
    await sc.stop()
    rmSync(dir, { recursive: true, force: true })
  }
}
