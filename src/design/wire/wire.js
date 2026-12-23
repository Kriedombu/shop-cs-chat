// 와이어프레임 그리기 — screens.json(화면마다 틀 · 열 · 회색 상자 · 위에 뜨는 창)을 상자로 그린다(디자인 게이트 ② · 결정 D-027)
// 글은 모두 JSON에 있다(근거 주석이지 화면 글이 아님 — src/copy.js 밖 · 문구 검사가 JS의 한글을 막음). 여기서는 textContent로만 넣는다
// 크기 · 색은 wire.css(토큰 · 테마 역할 색)만 — 여기서는 클래스 · data 속성만 단다
// 하위 화면은 바탕 화면(base)을 물려받고 그 화면 ID의 부분만 강조(marks) · 더함(add) · 바꿈(replace) — 하위 화면끼리 바탕 꼴이 갈리지 않게
// 데이터 오류(없는 바탕 · 없는 영역 이름)는 머리 줄에 적고 #wire[data-errors]를 단다 — 찍기 스크립트가 종료 1로 막는다

/**
 * @typedef {{ n: string, b: string, l?: number, m?: boolean, row?: Region[], widths?: number[], frames?: string[] }} Region
 *   n 영역 이름 · b 근거(빈도 n/N · 요구 ID · 판정) · l 회색 막대 줄 수(기본 2) · m 이 화면 ID의 부분(강조) · row 가로로 놓는 묶음
 *   widths 그 폭(360 · 768 · 1280)에서만 보임(예: 360에만 있는 뒤로 단추) · frames 그 틀에서만 그림(예: 레일의 문의 보기 목록은 인박스 틀만)
 * @typedef {{ key: "list" | "main" | "side", name: string, regions: Region[], w?: number }} Column
 *   w — 쪽 틀(page)에서 1280 이상일 때 열 폭 비율(기본 1 · 정수). 1280 아래는 위에서 아래로 쌓음
 * @typedef {{ kind: "dialog" | "drawer" | "popover" | "palette" | "sheet" | "toast", name: string, regions: Region[], at?: "rail" | "rail-end", size?: "wide", from?: string }} Overlay
 *   from 창을 여는 영역 이름 — 말풍선은 그 아래(레일이면 오른쪽) · 아래 시트는 그 위에 붙음(CSS anchor positioning · 여는 단추를 덮지 않게)
 * @typedef {{ to: string, after?: string, r: Region }} Add
 *   to 열 키(list · main · side) 또는 셸 칸(top · rail · tabs) · after 그 영역 이름 뒤(없으면 맨 끝 · "^"이면 맨 앞)
 * @typedef {{ n: string, r: Region }} Replace
 * @typedef {{ id: string, name: string, frame?: string, cols?: Column[], focus?: string, width?: string,
 *   overlay?: Overlay, chrome?: string, note?: string, split?: string[], launcher?: boolean, closed?: boolean,
 *   base?: string, marks?: string[], add?: Add[], replace?: Replace[], names?: Record<string, string> }} Screen
 *   names 열 키 → 열 이름(바탕에서 물려받은 열 이름을 바꿈)
 *   launcher — 쪽 오른쪽 아래 여는 단추를 함께 그림 · closed — 위젯 틀에서 창을 닫은 상태(열 상자는 단추 옆 말풍선 자리) · base — 물려받을 바탕 화면 ID(틀 · 셸 · 열 · 폭 · 단추 — 창은 물려받지 않음)
 * @typedef {{ rail: Region[], top: Region[], tabs?: Region[] }} Shell
 * @typedef {{ labels: Record<string, string>, shells: Record<string, Shell>, screens: Screen[] }} Data
 * @typedef {{ frame: string, cols: Column[], focus: string, width?: string, chrome?: string, launcher?: boolean, closed?: boolean,
 *   shell?: Shell }} Layout
 */

/** @param {string} tag @param {string} [cls] @param {string} [text] */
function el(tag, cls, text) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

/** 강조를 지운 깊은 복사 @param {Region} r @returns {Region} */
function plain(r) {
  return {
    n: r.n,
    b: r.b,
    l: r.l,
    m: false,
    row: r.row?.map(plain),
    widths: r.widths,
    frames: r.frames,
  }
}

/**
 * 바탕을 따라 올라가 배치를 만든다
 * @param {Data} data @param {Screen} s @param {string[]} errors @param {Set<string>} [seen]
 * @returns {Layout}
 */
function layout(data, s, errors, seen = new Set()) {
  /** @type {Layout} */
  let lay
  if (s.base) {
    const b = data.screens.find((x) => x.id === s.base)
    if (!b || seen.has(s.base)) {
      errors.push(`base ${s.base}`)
      lay = { frame: s.frame ?? "page", cols: [], focus: "main" }
    } else {
      seen.add(s.id)
      const up = layout(data, b, errors, seen)
      lay = {
        ...up,
        // 바탕의 강조는 지운다 — 이 화면 ID의 부분만 남긴다
        cols: up.cols.map((c) => ({ ...c, regions: c.regions.map(plain) })),
      }
    }
  } else
    lay = {
      frame: s.frame ?? "page",
      cols: (s.cols ?? []).map((c) => ({ ...c, regions: [...c.regions] })),
      focus: s.focus ?? "main",
      width: s.width,
      chrome: s.chrome,
      launcher: s.launcher,
      closed: s.closed,
    }
  if (s.base) {
    if (s.frame) lay.frame = s.frame
    if (s.cols)
      lay.cols = s.cols.map((c) => ({ ...c, regions: [...c.regions] }))
    if (s.focus) lay.focus = s.focus
    if (s.width) lay.width = s.width
    if (s.chrome && s.chrome !== lay.chrome) {
      lay.chrome = s.chrome
      lay.shell = undefined
    }
    if (s.launcher !== undefined) lay.launcher = s.launcher
    if (s.closed !== undefined) lay.closed = s.closed
  }
  const sh = data.shells[lay.chrome ?? lay.frame]
  if (!lay.shell && sh)
    lay.shell = {
      top: sh.top.map(plain),
      rail: sh.rail.map(plain),
      tabs: sh.tabs?.map(plain),
    }
  else if (lay.shell)
    lay.shell = {
      top: lay.shell.top.map(plain),
      rail: lay.shell.rail.map(plain),
      tabs: lay.shell.tabs?.map(plain),
    }
  apply(lay, s, errors)
  for (const c of lay.cols) if (s.names?.[c.key]) c.name = s.names[c.key]
  return lay
}

/** 모든 영역 목록(바꿀 수 있는 배열과 자리) @param {Layout} lay */
function lists(lay) {
  /** @type {Record<string, Region[]>} */
  const out = {}
  for (const c of lay.cols) out[c.key] = c.regions
  if (lay.shell) {
    out.top = lay.shell.top
    out.rail = lay.shell.rail
    if (lay.shell.tabs) out.tabs = lay.shell.tabs
  }
  return out
}

/** 이름으로 영역 찾기(가로 묶음 안까지) @param {Region[]} list @param {string} n @returns {{ arr: Region[], i: number } | null} */
function find(list, n) {
  for (let i = 0; i < list.length; i++) {
    if (list[i].n === n) return { arr: list, i }
    const row = list[i].row
    if (row) {
      const hit = find(row, n)
      if (hit) return hit
    }
  }
  return null
}

/** @param {Layout} lay @param {Screen} s @param {string[]} errors */
function apply(lay, s, errors) {
  const all = lists(lay)
  const anywhere = (/** @type {string} */ n) => {
    for (const list of Object.values(all)) {
      const hit = find(list, n)
      if (hit) return hit
    }
    return null
  }
  for (const rep of s.replace ?? []) {
    const hit = anywhere(rep.n)
    if (!hit) errors.push(`replace ${rep.n}`)
    else hit.arr[hit.i] = { m: true, ...rep.r }
  }
  for (const a of s.add ?? []) {
    const list = all[a.to]
    if (!list) {
      errors.push(`add ${a.to}`)
      continue
    }
    const r = { m: true, ...a.r }
    if (a.after === "^") list.unshift(r)
    else if (a.after) {
      const hit = find(list, a.after)
      if (!hit) errors.push(`add after ${a.after}`)
      else hit.arr.splice(hit.i + 1, 0, r)
    } else list.push(r)
  }
  for (const n of s.marks ?? []) {
    const hit = anywhere(n)
    if (!hit) errors.push(`mark ${n}`)
    else hit.arr[hit.i] = { ...hit.arr[hit.i], m: true }
  }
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
