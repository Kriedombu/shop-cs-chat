// 와이어프레임 그리기 — screens.json(화면마다 틀 · 열 · 회색 상자 · 위에 뜨는 창)을 상자로 그린다(디자인 게이트 ② · 결정 D-027)
// 글은 모두 JSON에 있다(근거 주석이지 화면 글이 아님 — src/copy.js 밖 · 문구 검사가 JS의 한글을 막음). 여기서는 textContent로만 넣는다
// 크기 · 색은 wire.css(토큰 · 테마 역할 색)만 — 여기서는 클래스 · data 속성만 단다

/**
 * @typedef {{ n: string, b: string, l?: number, m?: boolean, row?: Region[] }} Region
 *   n 영역 이름 · b 근거(빈도 n/N · 요구 ID · 판정) · l 회색 막대 줄 수(기본 2) · m 이 화면 ID의 부분(강조) · row 가로로 놓는 묶음
 * @typedef {{ key: "list" | "main" | "side", name: string, regions: Region[] }} Column
 * @typedef {{ kind: "dialog" | "drawer" | "popover" | "palette" | "sheet" | "toast", name: string, regions: Region[] }} Overlay
 * @typedef {{ id: string, name: string, frame: string, cols: Column[], focus?: string, width?: string,
 *   overlay?: Overlay, chrome?: string, note?: string, split?: string[], launcher?: boolean }} Screen
 *   launcher — 위젯 틀에서 창 아래 여는 단추를 함께 그림
 * @typedef {{ rail: Region[], top: Region[], tabs?: Region[] }} Shell
 * @typedef {{ labels: Record<string, string>, shells: Record<string, Shell>, screens: Screen[] }} Data
 */

/** @param {string} tag @param {string} [cls] @param {string} [text] */
function el(tag, cls, text) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

/** 회색 상자 하나 — flat이면 테두리 · 모서리 없이(창 · 위젯 창 안: 서피스 안 서피스 금지) @param {Region} r @param {boolean} flat */
function region(r, flat) {
  if (r.row) {
    const row = el("div", "w-row")
    for (const c of r.row) row.append(region(c, flat))
    return row
  }
  const box = el("section", flat ? "w-r w-flat" : "w-r")
  if (r.m) box.dataset.mark = ""
  box.append(el("h3", "w-n", r.n), el("p", "w-b", r.b))
  const bars = el("div", "w-bars")
  bars.setAttribute("aria-hidden", "true")
  for (let i = 0; i < (r.l ?? 2); i++) bars.append(el("i"))
  box.append(bars)
  return box
}

/** @param {Region[]} list @param {boolean} flat @param {HTMLElement} into */
function regions(list, flat, into) {
  for (const r of list) into.append(region(r, flat))
  return into
}

/** 틀(셸)의 레일 · 위 막대 · 아래 탭 @param {Shell} shell @param {HTMLElement} frame */
function chrome(shell, frame) {
  const top = el("header", "w-top")
  for (const r of shell.top) top.append(region(r, true))
  const rail = el("nav", "w-rail")
  for (const r of shell.rail) rail.append(region(r, true))
  frame.append(top, rail)
  if (shell.tabs) {
    const tabs = el("nav", "w-tabs")
    for (const r of shell.tabs) tabs.append(region(r, true))
    frame.append(tabs)
  }
}

/** 위에 뜨는 창(창 · 서랍 · 말풍선 · 명령 메뉴 · 아래 시트 · 알림) @param {Overlay} o */
function overlay(o) {
  const wrap = el("div", "w-ov")
  wrap.dataset.kind = o.kind
  const win = el("section", "w-win")
  win.setAttribute("role", o.kind === "toast" ? "status" : "dialog")
  win.setAttribute("aria-label", o.name)
  win.append(el("h2", "w-wt", o.name))
  regions(o.regions, true, win)
  wrap.append(win)
  return wrap
}

/** @param {Data} data @param {Screen} s */
function screen(data, s) {
  const root = /** @type {HTMLElement} */ (document.getElementById("wire"))
  document.title = `${s.id} ${s.name}`
  const cap = el("header", "w-cap")
  cap.append(el("strong", "", `${s.id} · ${s.name}`))
  if (s.note) cap.append(el("p", "w-b", s.note))
  for (const sp of s.split ?? [])
    cap.append(el("p", "w-split", `${data.labels.split} ${sp}`))

  const frame = el("div", "w-frame")
  frame.dataset.frame = s.frame
  frame.dataset.focus = s.focus ?? "main"
  if (s.width) frame.dataset.width = s.width
  const shell = data.shells[s.chrome ?? s.frame]
  if (shell) chrome(shell, frame)

  const body = el("div", "w-body")
  body.dataset.cols = String(s.cols.length)
  // 위젯 · 상담원 모바일 · 반품 포털처럼 한 서피스 안에 그리는 틀은 상자를 flat으로
  const flat = s.frame === "widget" || s.frame === "mobile"
  for (const c of s.cols) {
    const col = el("div", "w-col")
    col.dataset.key = c.key
    if (c.name) col.append(el("h2", "w-ct", c.name))
    regions(c.regions, flat, col)
    body.append(col)
  }
  if (s.frame === "widget") {
    const shop = el("div", "w-shop")
    shop.setAttribute("aria-hidden", "true")
    for (let i = 0; i < 6; i++) shop.append(el("i"))
    frame.append(shop)
    if (s.launcher) {
      frame.dataset.launcher = ""
      const launch = el("i", "w-launch")
      launch.setAttribute("aria-hidden", "true")
      frame.append(launch)
    }
  }
  frame.append(body)
  // 위젯 · 상담원 모바일은 창이 그 서피스 안에 뜬다(쇼핑몰 페이지 · 폰 틀 전체가 아님)
  if (s.overlay) (flat ? body : frame).append(overlay(s.overlay))
  root.append(cap, frame)
}

/** @param {Data} data */
function index(data) {
  const root = /** @type {HTMLElement} */ (
    document.getElementById("wire-index")
  )
  document.title = data.labels.index
  root.append(el("h1", "w-cap", data.labels.index))
  const list = el("ol", "w-list")
  for (const s of data.screens) {
    const li = el("li")
    const a = el("a", "", `${s.id} · ${s.name}`)
    a.setAttribute("href", `wire.html?id=${encodeURIComponent(s.id)}`)
    li.append(a)
    list.append(li)
  }
  root.append(list)
}

async function main() {
  const res = await fetch("screens.json", { cache: "no-store" })
  /** @type {Data} */
  const data = await res.json()
  const id = new URLSearchParams(location.search).get("id")
  const done = /** @type {HTMLElement} */ (
    document.getElementById("wire") ?? document.getElementById("wire-index")
  )
  if (document.getElementById("wire-index")) index(data)
  else {
    const s = data.screens.find((x) => x.id === id)
    if (!s) {
      done.append(el("p", "w-b", `${data.labels.missing} ${id ?? ""}`))
      done.dataset.missing = ""
    } else screen(data, s)
  }
  done.removeAttribute("aria-busy")
}

main()
