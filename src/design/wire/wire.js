// 와이어프레임 그리기 — screens.json(화면마다 틀 · 열 · 회색 상자 · 위에 뜨는 창)을 상자로 그린다(디자인 게이트 ② · 결정 D-027)
// 글은 모두 JSON에 있다(근거 주석이지 화면 글이 아님 — src/copy.js 밖 · 문구 검사가 JS의 한글을 막음). 여기서는 textContent로만 넣는다
// 크기 · 색은 frame.css(토큰 · 테마 역할 색)만 — 여기서는 클래스 · data 속성만 단다
// 하위 화면은 바탕 화면(base)을 물려받고 그 화면 ID의 부분만 강조(marks) · 더함(add) · 바꿈(replace) — 하위 화면끼리 바탕 꼴이 갈리지 않게
// 데이터 오류(없는 바탕 · 없는 영역 이름)는 머리 줄에 적고 #wire[data-errors]를 단다 — 찍기 스크립트가 종료 1로 막는다

import { layout, lists } from "../lib/layout.js"

/** @typedef {import("../lib/layout.js").Region} Region @typedef {import("../lib/layout.js").Overlay} Overlay
 * @typedef {import("../lib/layout.js").Screen} Screen @typedef {import("../lib/layout.js").Shell} Shell
 * @typedef {import("../lib/layout.js").Data} Data @typedef {import("../lib/layout.js").Layout} Layout */

/** @param {string} tag @param {string} [cls] @param {string} [text] */
function el(tag, cls, text) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

/** 회색 상자 하나 — flat이면 테두리 · 모서리 없이(창 · 위젯 창 안: 서피스 안 서피스 금지) @param {Region} r @param {boolean} flat @returns {HTMLElement} */
function region(r, flat) {
  if (r.row) {
    const row = el("div", "w-row")
    regions(r.row, flat, row)
    if (r.widths) row.dataset.widths = r.widths.join(" ")
    return row
  }
  const box = el("section", flat ? "w-r w-flat" : "w-r")
  box.dataset.n = r.n
  if (r.m) box.dataset.mark = ""
  if (r.widths) box.dataset.widths = r.widths.join(" ")
  box.append(el("h3", "w-n", r.n), el("p", "w-b", r.b))
  const bars = el("div", "w-bars")
  bars.setAttribute("aria-hidden", "true")
  for (let i = 0; i < (r.l ?? 2); i++) bars.append(el("i"))
  box.append(bars)
  return box
}

/** 지금 그리는 틀 — frames가 있는 영역은 그 틀에서만 그림 */
let frameName = ""

/** @param {Region[]} list @param {boolean} flat @param {HTMLElement} into */
function regions(list, flat, into) {
  for (const r of list)
    if (!r.frames || r.frames.includes(frameName)) into.append(region(r, flat))
  return into
}

/** 강조가 하나라도 있는지 @param {Region[]} list @returns {boolean} */
function marked(list) {
  return list.some((r) => r.m || (r.row ? marked(r.row) : false))
}

/** 틀(셸)의 위 막대 · 레일 · 아래 탭 — 빈 칸은 그리지 않음 @param {Shell} shell @param {HTMLElement} frame */
function chrome(shell, frame) {
  if (shell.top.length)
    frame.append(regions(shell.top, true, el("header", "w-top")))
  if (shell.rail.length)
    frame.append(regions(shell.rail, true, el("nav", "w-rail")))
  if (shell.tabs?.length)
    frame.append(regions(shell.tabs, true, el("nav", "w-tabs")))
}

/** 위에 뜨는 창(창 · 서랍 · 말풍선 · 명령 메뉴 · 아래 시트 · 알림) @param {Overlay} o */
function overlay(o) {
  const wrap = el("div", "w-ov")
  wrap.dataset.kind = o.kind
  if (o.from) wrap.dataset.from = ""
  if (o.at) wrap.dataset.at = o.at
  if (o.size) wrap.dataset.size = o.size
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
  /** @type {string[]} */
  const errors = []
  const lay = layout(data, s, errors)
  const cap = el("header", "w-cap")
  cap.append(el("strong", "", `${s.id} · ${s.name}`))
  if (s.note) cap.append(el("p", "w-b", s.note))
  for (const sp of s.split ?? [])
    cap.append(el("p", "w-split", `${data.labels.split} ${sp}`))

  const frame = el("div", "w-frame")
  frameName = lay.frame
  frame.dataset.frame = lay.frame
  frame.dataset.focus = lay.focus
  if (lay.width) frame.dataset.width = lay.width
  if (lay.closed) frame.dataset.closed = ""
  if (lay.shell) chrome(lay.shell, frame)

  const body = el("div", "w-body")
  body.dataset.cols = String(lay.cols.length)
  // 위젯 · 상담원 모바일처럼 한 서피스 안에 그리는 틀은 상자를 flat으로
  const flat = lay.frame === "widget" || lay.frame === "mobile"
  for (const c of lay.cols) {
    const col = el("div", "w-col")
    col.dataset.key = c.key
    if (c.w) col.style.setProperty("--w", String(Math.max(1, Math.round(c.w))))
    if (c.name) col.append(el("h2", "w-ct", c.name))
    regions(c.regions, flat, col)
    body.append(col)
  }
  if (lay.frame === "widget") {
    const shop = el("div", "w-shop")
    shop.setAttribute("aria-hidden", "true")
    for (let i = 0; i < 6; i++) shop.append(el("i"))
    frame.append(shop)
  }
  if (lay.launcher) {
    frame.dataset.launcher = ""
    const launch = el("i", "w-launch")
    launch.setAttribute("aria-hidden", "true")
    frame.append(launch)
  }
  frame.append(body)
  // 위젯 · 상담원 모바일은 창이 그 서피스 안에 뜬다(쇼핑몰 페이지 · 폰 틀 전체가 아님)
  if (s.overlay) (flat ? body : frame).append(overlay(s.overlay))
  // 창을 여는 영역 — anchor-name을 달아 창이 그 곁에 붙게(CSS anchor positioning)
  if (s.overlay?.from) {
    const name = s.overlay.from
    const hit = [...frame.querySelectorAll("[data-n]")].find(
      (e) => e instanceof HTMLElement && e.dataset.n === name,
    )
    if (hit instanceof HTMLElement)
      hit.style.setProperty("anchor-name", "--w-from")
    else errors.push(`from ${name}`)
  }
  // 바탕 화면(물려받지 않음 · 강조 · 창 없음)은 화면 전체가 그 ID의 부분 — 본문 전체를 강조
  const all = lists(lay)
  if (!s.base && !s.overlay && !Object.values(all).some(marked))
    frame.dataset.whole = ""
  if (errors.length) {
    root.dataset.errors = errors.join(" · ")
    cap.append(
      el("p", "w-split", `${data.labels.errors} ${errors.join(" · ")}`),
    )
  }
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
