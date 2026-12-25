// R-102 「연결 끊김」 장면 — 위젯 스트림이 끊긴 동안 상담원 답 둘 · 다시 붙은 뒤 · 무효한 이벤트 ID로 다시 붙음
//   사고: 끊긴 뒤 다시 붙지 않아 띠만 남고 답이 안 옴 · 다시 붙어도 마지막 ID를 싣지 않아 스냅샷으로 통째로 다시 그림 · 무효한 ID에 서버가 오류로 끊어 같은 ID로 되풀이(화면 · 로그)
//   서버에는 답이 있음(데이터 — 직접 쓴 SQL) · 로그는 이어 준 줄(stream.resumed — 추적 칸 eventId · recoveredAt) · 스냅샷 다시 줌(stream.snapshot reason)
//   지금 코드: 늘려 가는 간격으로 다시 붙음 · Last-Event-ID를 실음 · 무효한 ID는 스냅샷(README N33 · E44 · T-63 · T-71)
//   끊김은 끊기 손잡이(SCS_FAULT_STREAM_DROP) · 다시 붙는 요청은 Chrome 요청 가로채기로 붙잡거나 이벤트 ID를 바꿈
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { COPY } from "../../../src/copy.js"
import { launch, pathOf } from "../../../test/e2e/browser.mjs"
import { shopOrigin, startShops } from "../../../test/helpers/shop.mjs"
import {
  cleanup,
  logLine,
  logLines,
  otherReply,
  query,
  SCENE_SHOP_PORTS,
  shopWidget,
  startScene,
  within,
} from "../kit.mjs"

const SHOW_MS = 5000

/** @param {ReturnType<typeof import("../kit.mjs").createRecord>} rec */
export async function run(rec) {
  const dir = mkdtempSync(join(tmpdir(), "scs-repro-disconnect-"))
  const drop = join(dir, "drop")
  const port = SCENE_SHOP_PORTS.a
  const sc = await startScene({
    env: {
      SCS_FAULT_STREAM_DROP: `hold:${drop}`,
      STREAM_RETRY_SCALE: "0.05",
      SHOP_ORIGINS_A: shopOrigin("a", port),
    },
  })
  /** @type {import("puppeteer").Browser | null} */
  let browser = null
  /** @type {Awaited<ReturnType<typeof startShops>> | null} */
  let shops = null
  /** @type {import("puppeteer").HTTPRequest[]} */
  const held = []
  /** 다시 붙는 스트림 요청 — 붙잡음 · 이벤트 ID를 서버의 마지막보다 크게 바꿔 보냄 · 그대로 @type {"hold" | "ahead" | null} */
  let mode = null
  let asked = 0
  /** @type {(string | null)[]} 다시 붙는 요청의 Last-Event-ID */
  const lastIds = []
  try {
    browser = await launch()
    shops = await startShops({ server: sc.url, shops: [{ key: "a", port }] })
    const w = await shopWidget(browser, shops.url.a)
    await w.send("재현 끊김 — 첫 글")
    const v = await w.auth()
    await otherReply(sc, v.conversationId, "재현 끊김 — 답 하나")
    await within(
      async () => (await w.count("재현 끊김 — 답 하나")) >= 1,
      SHOW_MS,
      "답 하나",
    )
    const generation = String(
      sc.lines.find((l) => l.event === "boot.generation")?.generation,
    )
    const stream = "/api/w/stream"
    await w.page.setRequestInterception(true)
    w.page.on("request", (r) => {
      if (r.isInterceptResolutionHandled()) return
      if (pathOf(r.url()) === stream && mode) {
        asked++
        lastIds.push(r.headers()["last-event-id"] ?? null)
      }
      if (pathOf(r.url()) === stream && mode === "hold") {
        held.push(r)
        return
      }
      if (pathOf(r.url()) === stream && mode === "ahead") {
        void r.continue({
          headers: {
            ...r.headers(),
            "last-event-id": `${generation}-999999999`,
          },
        })
        return
      }
      void r.continue()
    })
    /** 이 대화 스트림의 로그 줄 @param {string} event */
    const mine = (event) =>
      logLines(sc, event).filter((l) => l.conversationId === v.conversationId)
    const band = async () =>
      (await w.winText()).includes(COPY.widget.reconnecting)

    // ① 끊김 — 다시 붙는 요청을 붙잡은 동안 상담원 답 둘 → 풂
    const resumedBefore = mine("stream.resumed").length
    mode = "hold"
    writeFileSync(drop, "")
    const bandUp = await within(band, SHOW_MS, "다시 연결하는 중")
    const retried = await within(
      () => held.length > 0,
      SHOW_MS,
      "다시 붙는 요청",
    )
    const gap = ["재현 끊김 — 끊긴 동안 답 하나", "재현 끊김 — 끊긴 동안 답 둘"]
    for (const b of gap) await otherReply(sc, v.conversationId, b)
    await rec.shot(
      w.page,
      "reconnecting",
      `끊긴 동안 — 띠 ${bandUp ? "뜸" : "안 뜸"} · 다시 붙는 요청 ${retried ? "옴(붙잡음)" : "안 옴"}`,
    )
    mode = null
    for (const r of held.splice(0)) void r.continue()
    const shown = await within(
      async () => (await w.count(gap[1])) >= 1 && (await w.count(gap[0])) >= 1,
      SHOW_MS,
      "끊긴 동안 답",
    )
    const bandDown = await within(
      async () => !(await band()),
      SHOW_MS,
      "띠 사라짐",
    )
    const resumed = mine("stream.resumed").slice(resumedBefore)
    rec.note(
      `① 끊김: 「${COPY.widget.reconnecting}」 띠 ${bandUp ? "뜸" : "안 뜸"} · 다시 붙는 요청 ${retried ? `옴(Last-Event-ID ${lastIds[0] ?? "없음"})` : "안 옴"} · 끊긴 동안 답 둘 ${shown ? "보임" : "안 보임"} · 띠 ${bandDown ? "사라짐" : "그대로"}`,
    )
    rec.note(
      `데이터(직접 쓴 SQL — message): 끊긴 동안 답 ${query(sc, "SELECT id FROM message WHERE body IN (?, ?)", gap[0], gap[1]).length}줄`,
    )
    rec.note(
      `로그: 저장분으로 이어 줌 ${resumed.length}줄${resumed[0] ? ` — ${logLine(resumed[0])}` : ""}`,
    )

    // ② 무효한 ID — 다시 붙는 요청의 이벤트 ID를 서버의 마지막보다 크게 → 스냅샷으로 돌아와야
    const snapshotsBefore = mine("stream.snapshot").length
    const askedBefore = asked
    mode = "ahead"
    writeFileSync(drop, "")
    const snapped = await within(
      () => mine("stream.snapshot").length > snapshotsBefore,
      2 * SHOW_MS,
      "무효한 ID에 스냅샷",
    )
    const recovered = await within(
      async () => !(await band()),
      2 * SHOW_MS,
      "띠 사라짐(스냅샷 뒤)",
    )
    const tries = asked - askedBefore
    mode = null
    const after = "재현 끊김 — 스냅샷 뒤 답"
    await otherReply(sc, v.conversationId, after)
    const afterShown = await within(
      async () => (await w.count(after)) >= 1,
      SHOW_MS,
      "스냅샷 뒤 답",
    )
    const snap = mine("stream.snapshot").at(-1)
    const failed = logLines(sc, "stream.failed").length
    rec.note(
      `② 무효한 ID: 다시 붙는 요청 ${tries}번 · 스냅샷 ${snapped ? "옴" : "안 옴"} · 띠 ${recovered ? "사라짐" : "그대로"} · 그 뒤 답 ${afterShown ? "보임" : "안 보임"} · 로그 ${snapped && snap ? logLine(snap) : `스트림 실패 ${failed}줄`}`,
    )
    await rec.shot(
      w.page,
      "after",
      `무효한 ID 뒤 — 스냅샷 ${snapped ? "옴" : "안 옴"} · 띠 ${recovered ? "없음" : "그대로"}`,
    )
    return {
      incident:
        !retried ||
        !shown ||
        !bandDown ||
        resumed.length !== 1 ||
        !snapped ||
        !recovered,
    }
  } finally {
    mode = null
    await cleanup(rec, [
      [
        "붙잡은 요청 풂",
        () => Promise.all(held.splice(0).map((r) => r.continue())),
      ],
      ["Chrome", () => browser?.close()],
      ["쇼핑몰", () => shops?.stop()],
      ["서버", () => sc.stop()],
    ])
    rmSync(dir, { recursive: true, force: true })
  }
}
