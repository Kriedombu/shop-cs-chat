// R-105 웹훅 중복 장면 — 같은 웹훅 이벤트가 함께 둘 · 조금 뒤 다시 옴(채널이 응답을 못 받았다고 보고 다시 보냄)
//   사고: 문의(대화)가 둘 · 손님 글이 둘 · 이벤트 기록이 여럿 · 다시 온 것에 처음 응답과 다른 본문(데이터 · 로그 · 화면)
//   지금 코드: 한 쓰기 트랜잭션 안 「이벤트 ID 찾기 → 판정 → 기록」 · 기본 키 · 처음 응답 그대로 · 응답은 커밋 뒤(README N3 · N59 · E59)
import { randomBytes } from "node:crypto"
import {
  agentPage,
  cleanup,
  logLine,
  logLines,
  query,
  sendHook,
  startScene,
  until,
} from "../kit.mjs"

/** @param {ReturnType<typeof import("../kit.mjs").createRecord>} rec */
export async function run(rec) {
  const sc = await startScene()
  /** @type {import("puppeteer").Browser | null} */
  let browser = null
  try {
    const tag = randomBytes(3).toString("hex")
    const inquiryId = `repro-webhook-${tag}`
    const subject = `재현 웹훅 중복 ${tag}`
    // 목록 줄은 손님 이름 · 마지막 글을 보임 — 표지는 손님 이름에
    const customer = `재현 손님 ${tag}`
    const raw = JSON.stringify({
      eventId: `${inquiryId}-e1`,
      inquiryId,
      version: 1,
      status: "waiting",
      sentAt: new Date().toISOString(),
      customer: { name: customer },
      subject,
      body: "받은 상자가 찢어져 있었습니다",
    })
    // 같은 이벤트 둘이 함께(E59) → 조금 뒤 같은 이벤트 다시(채널 재전송 — E56 · W01)
    const both = await Promise.all([
      sendHook(sc, "store", raw),
      sendHook(sc, "store", raw),
    ])
    const again = await sendHook(sc, "store", raw)
    const answers = [...both, again]
    rec.note(
      `보낸 것: 같은 이벤트 ${inquiryId}-e1 함께 둘 → 다시 하나 · 응답 ${answers.map((a) => `${a.status} ${a.text}${a.replay ? " (처음 응답 그대로)" : ""}`).join(" / ")}`,
    )

    const convs = query(
      sc,
      "SELECT id, status FROM conversation WHERE tenant_id = 'a' AND channel = 'store' AND external_id = ?",
      inquiryId,
    )
    const msgs = query(
      sc,
      "SELECT m.conversation_id, m.body FROM message m JOIN conversation c ON c.id = m.conversation_id WHERE c.external_id = ? AND m.author = 'customer'",
      inquiryId,
    )
    const hooks = query(
      sc,
      "SELECT event_id, result, response_body FROM webhook_event WHERE tenant_id = 'a' AND channel = 'store' AND inquiry_id = ?",
      inquiryId,
    )
    rec.note(
      `데이터(직접 쓴 SQL — conversation · message · webhook_event): 문의 ${convs.length}개 · 손님 글 ${msgs.length}줄 · 이벤트 기록 ${hooks.length}줄(${hooks.map((h) => h.result).join(" · ")})`,
    )
    for (const l of logLines(sc, "webhook.received").filter(
      (x) => x.eventId === `${inquiryId}-e1`,
    ))
      rec.note(`로그 webhook.received ${logLine(l)}`)
    for (const l of sc.lines.filter((x) => x.level === "error"))
      rec.note(`로그 오류 ${logLine(l)}`)

    // 화면 — 상담 인박스 목록(같은 문의가 몇 줄인지)
    const p = await agentPage(sc)
    browser = p.browser
    await until(
      async () =>
        (
          await p.page.$$eval("a.s-item", (as) =>
            as.map((a) => a.textContent ?? ""),
          )
        ).some((t) => t.includes(customer)),
      { what: "장면 문의가 목록에" },
    )
    const rows = (
      await p.page.$$eval("a.s-item", (as) =>
        as.map((a) => a.textContent ?? ""),
      )
    ).filter((t) => t.includes(customer)).length
    rec.note(`화면: 인박스 목록에 「${customer}」의 문의 ${rows}줄`)
    await rec.shot(p.page, "inbox", `인박스 목록 — 같은 문의 ${rows}줄`)

    const replayOk =
      answers.every(
        (a) => a.status === 200 && a.text === '{"result":"applied"}',
      ) && answers.filter((a) => a.replay === "1").length === 2
    const incident =
      convs.length !== 1 ||
      msgs.length !== 1 ||
      hooks.length !== 1 ||
      rows !== 1 ||
      !replayOk
    return { incident }
  } finally {
    await cleanup(rec, [
      ["Chrome", () => browser?.close()],
      ["서버", () => sc.stop()],
    ])
  }
}
