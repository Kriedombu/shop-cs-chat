// R-104 「답장 칸에 커서가 있으면 새 글이 안 보임」 장면 — 상담원이 답장 칸에 쓰는 중(커서 · 고른 범위)에 손님 새 글이 옴 · 상태 말풍선을 연 채 다른 탭이 상태를 바꿈
//   사고: 새 글이 화면에 안 보임(그리기를 미룸) · 또는 답장 칸을 다시 그려 노드 · 커서 · 초점이 바뀜 · 열린 메뉴가 닫힘(화면) — 서버에는 글이 있음(데이터)
//   지금 코드: 답장 칸은 대화를 열 때 한 번 · 새 글은 목록 · 메시지 줄만 · 줄 옮김은 moveBefore · 말풍선이 열린 동안 머리 다시 그리기 미룸(README N44)
import { COPY } from "../../../src/copy.js"
import {
  agentPage,
  bubbles,
  cleanup,
  logLine,
  otherStatus,
  present,
  query,
  rowIds,
  startScene,
  until,
  visitorNew,
  visitorSay,
  within,
} from "../kit.mjs"

/** @param {ReturnType<typeof import("../kit.mjs").createRecord>} rec */
export async function run(rec) {
  const sc = await startScene()
  /** @type {import("puppeteer").Browser | null} */
  let browser = null
  try {
    const p = await agentPage(sc)
    browser = p.browser
    const page = p.page
    const a = await visitorNew(sc, "재현 커서 — 연 대화의 첫 글")
    const b = await visitorNew(sc, "재현 커서 — 위에 붙은 문의")
    await until(async () => (await rowIds(page))[0] === b.conversationId, {
      what: "위에 붙은 문의가 맨 위",
    })
    await page.click(`a.s-item[data-id="${a.conversationId}"]`)
    await until(
      async () => (await bubbles(page, "재현 커서 — 연 대화의 첫 글")) === 1,
      { what: "연 대화" },
    )
    const draft = "주문 번호를 확인해 보겠습니다"
    await page.type(".a-reply textarea", draft)
    await page.evaluate(() => {
      const ta = /** @type {HTMLTextAreaElement} */ (
        document.querySelector(".a-reply textarea")
      )
      ta.dataset.repro = "같은 노드"
      ta.setSelectionRange(3, 5)
    })
    const say = "재현 커서 — 쓰는 동안 온 손님 글"
    await visitorSay(sc, a, say)
    const shown = await within(
      async () => (await bubbles(page, say)) === 1,
      5000,
      "새 글이 화면에",
    )
    const top = (await rowIds(page))[0] === a.conversationId
    const box = await page.evaluate(() => {
      const ta = /** @type {HTMLTextAreaElement} */ (
        document.querySelector(".a-reply textarea")
      )
      return {
        same: ta.dataset.repro === "같은 노드",
        value: ta.value,
        range: [ta.selectionStart, ta.selectionEnd],
        focused: document.activeElement === ta,
      }
    })
    const kept =
      box.same &&
      box.value === draft &&
      box.range[0] === 3 &&
      box.range[1] === 5 &&
      box.focused
    const stored = query(sc, "SELECT id FROM message WHERE body = ?", say)
    rec.note(
      `데이터(직접 쓴 SQL — message): 서버에 손님 글 ${stored.length}줄 · 로그 ${logLine(
        sc.lines.filter((l) => l.event === "api.request").at(-1) ?? {},
      )}`,
    )
    rec.note(
      `화면(5초 안): 새 글 ${shown ? "보임" : "안 보임"} · 그 줄이 목록 맨 위 ${top ? "예" : "아니오"} · 답장 칸 ${box.same ? "같은 노드" : "새 노드"} · 글 「${box.value}」 · 고른 범위 ${box.range.join("–")} · 초점 ${box.focused ? "그대로" : "빠짐"}`,
    )
    await rec.shot(
      page,
      "typing",
      `답장 칸에 쓰는 중 손님 새 글 — 새 글 ${shown ? "보임" : "안 보임"} · 답장 칸 ${kept ? "그대로" : "바뀜"}`,
    )

    // 상태 말풍선을 연 채 다른 탭이 상태를 바꿈 → 메뉴 · 초점 그대로여야(d242650의 실제 결함)
    await page.click(".a-head .a-anchor .s-btn:nth-child(2)")
    await until(() => present(page, ".a-head .w-win [role='menuitem']"), {
      what: "상태 메뉴",
    })
    await otherStatus(sc, a.conversationId, "in_progress")
    await until(
      async () =>
        (
          await page.$eval(
            `a.s-item[data-id="${a.conversationId}"]`,
            (r) => r.textContent ?? "",
          )
        ).includes(COPY.inbox.status.in_progress),
      { what: "목록 줄에 바뀐 상태" },
    )
    const menu = await present(page, ".a-head .w-win [role='menuitem']")
    rec.note(
      `화면: 상태 메뉴를 연 채 다른 탭이 「${COPY.inbox.status.in_progress}」 상태로 → 메뉴 ${menu ? "그대로" : "닫힘"}`,
    )
    await rec.shot(
      page,
      "menu",
      `상태 메뉴를 연 채 상태 바뀜 — 메뉴 ${menu ? "그대로" : "닫힘"}`,
    )
    return { incident: !shown || !top || !kept || !menu }
  } finally {
    await cleanup(rec, [
      ["Chrome", () => browser?.close()],
      ["서버", () => sc.stop()],
    ])
  }
}
