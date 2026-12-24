// 시험이 SSE 스트림을 읽는 곳 — 여기 하나(위젯 · 인박스 스트림 · 서버 시험)
//   빈 줄로 끝난 덩이만 이벤트로 센다 — 반쪽으로 끊긴 덩이는 버린다(api.md 「화면 규칙」 · T-79)
//   ended: 서버가 연결을 닫았는지(로그아웃 · 끊기 손잡이 · 반쪽 스냅샷)
//   연결 유지(인박스의 `event: ping` · 위젯의 주석)는 이벤트로 세지 않는다 — 꼴은 raw()로 본다

/** @typedef {{ id: string, type: string, data: any }} SseEvent */

/**
 * @param {string} url
 * @param {Record<string, string>} [headers]
 */
export async function openSse(url, headers = {}) {
  const ac = new AbortController()
  const res = await fetch(url, {
    headers: { accept: "text/event-stream", ...headers },
    signal: ac.signal,
  })
  /** @type {SseEvent[]} */
  const events = []
  const state = { raw: "", ended: false }
  if (res.ok && res.body) {
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
    ;(async () => {
      let buf = ""
      try {
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          state.raw += value
          buf += value
          for (let i = buf.indexOf("\n\n"); i >= 0; i = buf.indexOf("\n\n")) {
            const block = buf.slice(0, i)
            buf = buf.slice(i + 2)
            const e = { id: "", type: "", data: /** @type {any} */ (null) }
            for (const line of block.split("\n")) {
              if (line.startsWith("id: ")) e.id = line.slice(4)
              else if (line.startsWith("event: ")) e.type = line.slice(7)
              else if (line.startsWith("data: "))
                e.data = JSON.parse(line.slice(6))
            }
            if (e.type && e.type !== "ping") events.push(e)
          }
        }
      } catch {
        // 시험이 끊음 · 서버가 끊음
      }
      state.ended = true
    })()
  } else state.ended = true
  return {
    res,
    events,
    raw: () => state.raw,
    ended: () => state.ended,
    close: () => ac.abort(),
  }
}

/** @typedef {Awaited<ReturnType<typeof openSse>>} Sse */
