// 쇼핑몰 페이지에 붙는 스크립트 한 줄(SC-8 — 순서 B4 · api.md 「위젯 문서」 · 「위젯 메시지」)
//   <script src="<서버>/embed.js" data-widget="<공개 식별자>" async></script>
// 하는 일은 셋뿐: iframe을 끼움(별도 출처 · sandbox — 결정 D-007) · 크기를 맞춤(scs:resize — README N31) · 메시지를 확인함
//   받는 메시지: 출처 = 서버 출처 · 보낸 창 = 끼운 iframe의 창 · 꼴 { v: 1, type, …표의 칸 } — 아니면 버림(T-33 – T-35)
//   10초 안에 scs:ready가 안 오면 iframe을 뗌(허용 목록 밖 · 서버 닿지 않음 — E20)
//   여는 단추 · 창은 iframe 안에 있다(바깥 CSS · 스크립트가 닿지 않음 — T-31). 바깥 페이지의 DOM은 iframe을 붙이는 일 말고 건드리지 않는다
// 접근 이름(iframe title)은 서버가 화면 글 파일에서 채운다(src/server/pages.js)
;(() => {
  const me = document.currentScript
  if (!(me instanceof HTMLScriptElement)) return
  const id = me.dataset.widget ?? ""
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return
  const server = new URL(me.src).origin
  /** scs:ready를 기다리는 시간(밀리초) */
  const READY_MS = 10_000
  const SIZE_MAX = 4000

  const frame = document.createElement("iframe")
  frame.src = `${server}/w/${encodeURIComponent(id)}#o=${encodeURIComponent(location.origin)}`
  frame.title = "{{title}}"
  frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms")
  // scs:ready 전에는 크기 0 — 뜨지 않은 위젯이 페이지를 가리지 않게
  frame.width = "0"
  frame.height = "0"
  const s = frame.style
  s.position = "fixed"
  s.insetBlockEnd = "0"
  s.insetInlineEnd = "0"
  s.border = "0"
  s.margin = "0"
  s.padding = "0"
  s.background = "transparent"
  s.zIndex = "2147483647"

  let ready = false
  /** @type {{ width: number, height: number } | null} */
  let want = null

  /** 위젯이 잰 크기를 바깥 화면 안으로 — 화면이 연 창보다 좁으면 화면 전체 · 낮으면 화면 높이까지 */
  const fit = () => {
    if (!ready || !want) return
    const vw = document.documentElement.clientWidth
    const vh = window.innerHeight
    const full = want.width > vw
    frame.width = String(full ? vw : want.width)
    frame.height = String(full ? vh : Math.min(want.height, vh))
  }

  /** 받은 메시지 — 평범한 객체 · v 1 · 표의 종류 · 표의 칸만 @param {unknown} d */
  const read = (d) => {
    if (
      !d ||
      typeof d !== "object" ||
      Object.getPrototypeOf(d) !== Object.prototype
    )
      return null
    const o = /** @type {Record<string, unknown>} */ (d)
    const keys = Object.keys(o).sort().join(",")
    const size = (/** @type {unknown} */ n) =>
      Number.isInteger(n) &&
      /** @type {number} */ (n) >= 1 &&
      /** @type {number} */ (n) <= SIZE_MAX
    if (o.v !== 1) return null
    if (o.type === "scs:ready" && keys === "type,v") return o
    if (
      o.type === "scs:resize" &&
      keys === "height,state,type,v,width" &&
      (o.state === "open" || o.state === "closed") &&
      size(o.width) &&
      size(o.height)
    )
      return o
    if (
      o.type === "scs:unread" &&
      keys === "count,type,v" &&
      Number.isInteger(o.count) &&
      /** @type {number} */ (o.count) >= 0 &&
      /** @type {number} */ (o.count) <= 99
    )
      return o
    return null
  }

  window.addEventListener("message", (e) => {
    if (e.origin !== server || e.source !== frame.contentWindow) return
    const m = read(e.data)
    if (!m) return
    if (m.type === "scs:ready") {
      ready = true
      clearTimeout(timer)
    } else if (m.type === "scs:resize")
      want = { width: Number(m.width), height: Number(m.height) }
    fit()
  })
  window.addEventListener("resize", fit)

  const timer = setTimeout(() => {
    if (!ready) frame.remove()
  }, READY_MS)

  const attach = () => document.body.append(frame)
  if (document.body) attach()
  else document.addEventListener("DOMContentLoaded", attach, { once: true })
})()
