// 위젯 스트림(docs/spec/api.md 「위젯 스트림」 · 「SSE 공통」) — B4는 핵심만(결정 D-036 · 계획 W1)
//   ① 실시간 구독을 먼저 붙여 모아 둠 ② 한 읽기에서 스냅샷 + 기준 ID(이벤트 기록 전체의 마지막 순번)
//   ③ 모아 둔 것 중 기준보다 큰 것만 ④ 그 뒤 실시간. 보내는 것은 그 토큰의 대화의 visitor 범위 이벤트만(README N5 · T-44)
//   B5가 넓힐 것: Last-Event-ID로 저장분 재생(지금은 늘 스냅샷 — 「처음 · 무효 ID」 꼴) · 보존 정리 · 늦음 주입 손잡이 · 인박스 스트림
//   읽기는 한 동기 덩이 안에서 한다 — 연결 하나(node:sqlite)라 그 사이에 다른 요청의 쓰기가 끼지 못한다
import { subscribe } from "./events.js"
import { requireVisitor } from "./gate.js"
import { visitorMessages } from "./widget.js"

/** 모아 두는 수(연결마다) — 넘치면 잇지 않고 스냅샷을 다시 보냄(api.md 「SSE 공통」) */
export const STREAM_BUFFER = 256
/** 연결 유지 주석 간격(밀리초) */
export const PING_MS = 15_000

/** @typedef {import("./events.js").EventRow} EventRow */

/** 방문자에게 보내는 data — message.created의 viaSuggestion 칸을 뗌(api.md 이벤트 표) @param {EventRow} e */
export function visitorData(e) {
  if (e.type !== "message.created") return e.data
  const message = /** @type {Record<string, unknown>} */ ({
    ...(e.data.message ?? {}),
  })
  delete message.viaSuggestion
  return { ...e.data, message }
}

/**
 * @param {import("express").Router} api
 * @param {{ db: () => import("node:sqlite").DatabaseSync, now: () => number, generation: string }} o
 */
export function mountWidgetStream(api, { db, now, generation }) {
  api.get("/w/stream", requireVisitor({ db, now }), (req, res) => {
    const v = /** @type {import("./gate.js").Visitor} */ (
      /** @type {import("./gate.js").Req} */ (req).visitor
    )
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    })
    /** @param {string} id @param {string} type @param {unknown} data */
    const write = (id, type, data) =>
      res.write(`id: ${id}\nevent: ${type}\ndata: ${JSON.stringify(data)}\n\n`)
    const mine = (/** @type {EventRow} */ e) =>
      e.scope === "visitor" && e.conversationId === v.conversationId

    /** @type {EventRow[] | null} 스냅샷을 보내기 전에 온 이벤트(null이면 실시간) */
    let held = []
    let overflow = false
    // ① 구독 먼저
    const stop = subscribe((e) => {
      if (!mine(e)) return
      if (held) {
        if (held.length >= STREAM_BUFFER) overflow = true
        else held.push(e)
      } else write(`${generation}-${e.seq}`, e.type, visitorData(e))
    })

    const snapshot = () => {
      // ② 한 읽기 — 기준 ID는 이벤트 기록 전체 기준(api.md 「거름」)
      const d = db()
      const base = Number(
        /** @type {{ s: number | null }} */ (
          d.prepare("SELECT MAX(seq) AS s FROM event").get()
        ).s ?? 0,
      )
      write(`${generation}-${base}`, "snapshot", {
        generation,
        conversation: {
          id: v.conversationId,
          messages: visitorMessages(d, v.conversationId),
        },
      })
      return base
    }

    let base = snapshot()
    // ③ 모아 둔 것 중 기준보다 큰 것만 — 넘쳤으면 스냅샷을 다시
    while (overflow) {
      overflow = false
      held = []
      base = snapshot()
    }
    for (const e of held ?? [])
      if (e.seq > base) write(`${generation}-${e.seq}`, e.type, visitorData(e))
    // ④ 실시간
    held = null

    const ping = setInterval(() => res.write(": ping\n\n"), PING_MS)
    req.on("close", () => {
      clearInterval(ping)
      stop()
    })
  })
}
