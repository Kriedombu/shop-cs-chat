// 시안 부품 — 와이어프레임 영역 하나를 실제 부품 하나로 그린다(디자인 게이트 ④ · 결정 D-029)
// 부품 꼴(k)과 실제 같은 글은 parts.json에 있다(견본 자료 — 화면 글 파일 src/copy.js가 아님 · 제품 화면은 B3부터 copy.js로).
// 여기서는 textContent로만 넣고, 크기 · 색은 sian.css(토큰 · 테마 역할 색)만 쓴다 — 클래스 · data 속성만 단다
// 아이콘은 kriedombu-ui와 같은 lucide(ISC) 모양을 icons.json으로 뽑아 쓴다(pnpm sian:data)

/**
 * 부품 하나. k가 꼴, 나머지는 꼴마다 다른 칸(아래 KINDS 주석). 모든 꼴에 붙일 수 있는 칸:
 *   vary — 묶음 줄(groups)의 둘째 줄부터 바꿀 칸: { 칸: [둘째 값, 셋째 값, …] }(모자라면 되풀이)
 *   long — 넘침 상태(긴 문자열 · 큰 수)에서 바꿀 칸 · as — 상태마다 통째로 바꿀 부품({ "로딩": 부품 })
 * @typedef {Record<string, any> & { k: string }} Part
 */

/** @type {Record<string, { d?: string, n: [string, Record<string, string>][] }>} */
let ICONS = {}
/** @param {typeof ICONS} icons */
export function setIcons(icons) {
  ICONS = icons
}

const SVG = "http://www.w3.org/2000/svg"

// 카드가 아닌 부품(입력 칸 상자 · 배지 · 수 · 칩 · 달력 칸 · 단축키 · 그림 자리 · 첨부 파일 줄 — kui file-list 항목) — kriedombu-ui 부품처럼 역할 이름(data-slot)을 단다.
// kui 렌더 검사는 슬롯 이름 없는 「모서리 + 여백 + 테두리」 요소를 손 카드로 세어 모서리 값 하나 · 판 안 판을 본다. 이 부품들은 kui에서도 카드가 아니다
// (이름은 kui 서피스 슬롯과 겹치지 않게 sian- 앞붙이)
const SLOTS = new Set([
  "s-control",
  "s-badge",
  "s-count",
  "s-chip",
  "s-cald",
  "s-kbd",
  "s-img",
  "s-file",
])

// kriedombu-ui 역할과 같은 부품은 그 슬롯 이름을 그대로 단다 — 렌더 검사의 「창 › 경고」 허용(NESTING_ALLOWED)이 우리 부품에도 걸리게
const KUI_SLOTS = /** @type {Record<string, string>} */ ({
  "s-banner": "alert",
})

/** @param {string} tag @param {string} [cls] @param {string | number} [text] @returns {HTMLElement} */
export function el(tag, cls, text) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  const first = cls?.split(" ")[0]
  if (first && SLOTS.has(first)) e.dataset.slot = `sian-${first.slice(2)}`
  else if (first && KUI_SLOTS[first]) e.dataset.slot = KUI_SLOTS[first]
  if (text !== undefined && text !== null) e.textContent = String(text)
  return e
}

/** lucide 아이콘(장식 — aria-hidden) @param {string} name */
export function icon(name) {
  const svg = document.createElementNS(SVG, "svg")
  svg.setAttribute("class", "s-i")
  svg.setAttribute("viewBox", "0 0 24 24")
  svg.setAttribute("aria-hidden", "true")
  svg.dataset.i = name
  const data = ICONS[name]
  if (!data) svg.dataset.missing = ""
  for (const [tag, attrs] of data?.n ?? []) {
    const node = document.createElementNS(SVG, tag)
    for (const [k, v] of Object.entries(attrs))
      if (k !== "key") node.setAttribute(k, v)
    svg.append(node)
  }
  return svg
}

const TONE_ICON = /** @type {Record<string, string>} */ ({
  info: "info",
  success: "circle-check",
  warning: "triangle-alert",
  danger: "circle-alert",
  accent: "sparkles",
  neutral: "info",
})

/** 글 칸(문자열 · 부품 · 부품 목록) @param {any} v @returns {Node} */
function content(v) {
  if (v === undefined || v === null) return document.createTextNode("")
  if (Array.isArray(v)) {
    const wrap = el("span", "s-inl")
    for (const x of v) wrap.append(content(x))
    return wrap
  }
  if (typeof v === "object" && typeof v.k === "string") return part(v)
  return document.createTextNode(String(v))
}

/** @param {Part} p */
function button(p) {
  const b = /** @type {HTMLButtonElement} */ (el("button", "s-btn"))
  b.type = "button"
  b.dataset.v = p.v ?? "secondary"
  if (p.sz) b.dataset.sz = p.sz
  if (p.i) b.append(icon(p.i))
  if (p.t) b.append(el("span", "s-bt", p.t))
  if (p.n !== undefined) b.append(el("span", "s-count", p.n))
  if (p.caret) b.append(icon("chevron-down"))
  if (p.dis) b.disabled = true
  if (p.busy) {
    b.setAttribute("aria-busy", "true")
    b.prepend(el("span", "s-spin"))
  }
  return b
}

/** 아이콘 단추 — 보이는 글이 없어 접근 이름을 단다 @param {Part} p */
function iconButton(p) {
  const b = /** @type {HTMLButtonElement} */ (el("button", "s-ibtn"))
  b.type = "button"
  b.setAttribute("aria-label", p.t ?? p.i ?? "")
  b.title = p.t ?? ""
  if (p.v) b.dataset.v = p.v
  b.append(icon(p.i ?? "circle"))
  if (p.n !== undefined) b.append(el("span", "s-count", p.n))
  if (p.dot) {
    const d = el("span", "s-dot")
    d.dataset.tone = p.dot
    b.append(d)
  }
  if (p.sel) b.setAttribute("aria-pressed", "true")
  if (p.dis) b.disabled = true
  return b
}

/** @param {Part} p */
function badge(p) {
  const s = el("span", "s-badge")
  s.dataset.tone = p.tone ?? "neutral"
  if (p.v) s.dataset.v = p.v
  if (p.i) s.append(icon(p.i))
  else if (p.dot) s.append(el("span", "s-bdot"))
  s.append(el("span", "", p.t))
  return s
}

/** @param {Part} p */
function avatar(p) {
  const s = el("span", "s-av")
  s.dataset.sz = p.sz ?? "m"
  s.dataset.c = String(p.c ?? hue(p.t ?? ""))
  s.setAttribute("aria-hidden", "true")
  if (p.i) s.append(icon(p.i))
  else s.append(el("span", "", (p.t ?? "").slice(0, p.sz === "s" ? 1 : 2)))
  if (p.dot) {
    const d = el("span", "s-pres")
    d.dataset.st = p.dot
    s.append(d)
  }
  return s
}

/** 이름에서 얼굴 바탕색 번호(1 – 6 · 테마 placeholder 색) @param {string} t */
function hue(t) {
  let h = 0
  for (const ch of t) h = (h + (ch.codePointAt(0) ?? 0)) % 6
  return h + 1
}

/** @param {Part} p */
function field(p) {
  const wrap = el("label", "s-field")
  if (p.type === "search") wrap.dataset.type = "search"
  if (p.label) {
    const lab = el("span", "s-label", p.label)
    if (p.req) lab.append(el("span", "s-req", "*"))
    if (p.opt) lab.append(el("span", "s-optl", p.opt))
    wrap.append(lab)
  }
  if (p.d) wrap.append(el("span", "s-hint", p.d))
  const box = el("span", "s-control")
  box.dataset.type = p.type ?? "text"
  if (p.err) box.dataset.err = ""
  if (p.dis) box.dataset.dis = ""
  if (p.focus) box.dataset.focus = ""
  const lead = { search: "search", date: "calendar", time: "clock" }[
    /** @type {"search"} */ (p.type)
  ]
  if (p.i ?? lead) box.append(icon(p.i ?? lead))
  if (p.pre) box.append(el("span", "s-affix", p.pre))
  let input
  if (p.type === "textarea") {
    input = /** @type {HTMLTextAreaElement} */ (el("textarea"))
    input.rows = p.rows ?? 3
    if (p.v) input.value = p.v
  } else {
    input = /** @type {HTMLInputElement} */ (el("input"))
    input.type = p.type === "password" ? "password" : "text"
    if (p.v !== undefined) input.value = String(p.v)
  }
  if (p.ph) input.placeholder = p.ph
  if (p.dis) input.disabled = true
  if (p.err) input.setAttribute("aria-invalid", "true")
  box.append(input)
  if (p.suf) box.append(el("span", "s-affix", p.suf))
  if (p.type === "select") box.append(icon("chevron-down"))
  if (p.kbd) box.append(el("kbd", "s-kbd", p.kbd))
  if (p.count) box.append(el("span", "s-affix", p.count))
  wrap.append(box)
  if (p.err) {
    const e = el("span", "s-err")
    e.append(icon("circle-alert"), el("span", "", p.err))
    wrap.append(e)
  } else if (p.hint) wrap.append(el("span", "s-hint", p.hint))
  return wrap
}

/** @param {Part} p */
function toggle(p) {
  const wrap = el("label", "s-toggle")
  const sw = el("span", "s-switch")
  sw.setAttribute("role", "switch")
  sw.setAttribute("aria-checked", p.on ? "true" : "false")
  sw.tabIndex = 0
  if (p.dis) sw.setAttribute("aria-disabled", "true")
  if (p.t) sw.setAttribute("aria-label", p.t)
  wrap.append(sw)
  if (p.t) wrap.append(el("span", "", p.t))
  if (p.d) wrap.append(el("span", "s-hint", p.d))
  return wrap
}

/** @param {Part} p */
function check(p) {
  const wrap = el("label", "s-check")
  const box = /** @type {HTMLInputElement} */ (el("input"))
  box.type = p.radio ? "radio" : "checkbox"
  box.checked = Boolean(p.on)
  if (p.mixed) box.indeterminate = true
  if (p.dis) box.disabled = true
  if (!p.t) box.setAttribute("aria-label", p.label ?? "")
  wrap.append(box)
  if (p.t) wrap.append(el("span", "", p.t))
  return wrap
}

/** @param {Part} p */
function radios(p) {
  const wrap = el("div", "s-radios")
  wrap.setAttribute("role", "radiogroup")
  if (p.label) wrap.setAttribute("aria-label", p.label)
  wrap.dataset.v = p.v ?? "list"
  if (p.dir) wrap.dataset.dir = p.dir
  for (const it of p.items ?? []) {
    const lab = el("label", "s-radio")
    const box = /** @type {HTMLInputElement} */ (el("input"))
    box.type = "radio"
    box.name = p.label ?? "r"
    box.checked = Boolean(it.sel)
    if (it.dis) box.disabled = true
    const txt = el("span", "s-rt")
    txt.append(el("span", "s-rn", it.t))
    if (it.d) txt.append(el("span", "s-hint", it.d))
    lab.append(box, txt)
    if (it.badge) lab.append(part(it.badge))
    wrap.append(lab)
  }
  return wrap
}

/** @param {Part} p */
function seg(p) {
  const wrap = el("div", "s-seg")
  wrap.setAttribute("role", "group")
  if (p.label) wrap.setAttribute("aria-label", p.label)
  ;(p.items ?? []).forEach((/** @type {any} */ t, /** @type {number} */ i) => {
    const b = /** @type {HTMLButtonElement} */ (el("button", "s-segb"))
    b.type = "button"
    const it = typeof t === "string" ? { t } : t
    if (it.i) b.append(icon(it.i))
    b.append(el("span", "", it.t))
    b.setAttribute("aria-pressed", i === (p.sel ?? 0) ? "true" : "false")
    wrap.append(b)
  })
  return wrap
}

/** @param {Part} p */
function tabs(p) {
  const wrap = el("div", "s-tabs")
  wrap.setAttribute("role", "tablist")
  if (p.label) wrap.setAttribute("aria-label", p.label)
  wrap.dataset.v = p.v ?? "line"
  ;(p.items ?? []).forEach((/** @type {any} */ t, /** @type {number} */ i) => {
    const it = typeof t === "string" ? { t } : t
    const b = el("button", "s-tab")
    b.setAttribute("role", "tab")
    b.setAttribute("aria-selected", i === (p.sel ?? 0) ? "true" : "false")
    if (it.i) b.append(icon(it.i))
    b.append(el("span", "", it.t))
    if (it.n !== undefined) b.append(el("span", "s-count", it.n))
    wrap.append(b)
  })
  return wrap
}

/** @param {Part} p */
function menu(p) {
  const wrap = el("div", "s-menu")
  if (p.title) wrap.append(el("p", "s-mh", p.title))
  const ul = el("ul", "")
  ul.setAttribute("role", "menu")
  for (const it of p.items ?? []) {
    if (it.sep) {
      const li = el("li", "s-msep")
      li.setAttribute("role", "separator")
      ul.append(li)
      if (it.t) li.append(el("span", "", it.t))
      continue
    }
    const li = el("li", "s-mi")
    li.setAttribute("role", it.check ? "menuitemradio" : "menuitem")
    if (it.check) li.setAttribute("aria-checked", it.sel ? "true" : "false")
    li.tabIndex = -1
    if (it.sel) li.dataset.sel = ""
    if (it.dis) li.setAttribute("aria-disabled", "true")
    if (it.tone) li.dataset.tone = it.tone
    if (it.av) li.append(avatar(it.av))
    else if (it.i) li.append(icon(it.i))
    else if (it.dot) {
      const d = el("span", "s-pres")
      d.dataset.st = it.dot
      li.append(d)
    }
    const txt = el("span", "s-mt")
    txt.append(el("span", "s-mn", it.t))
    if (it.d) txt.append(el("span", "s-hint", it.d))
    li.append(txt)
    if (it.n !== undefined) li.append(el("span", "s-count", it.n))
    if (it.kbd) li.append(el("kbd", "s-kbd", it.kbd))
    if (it.sel && it.check !== false) li.append(icon("check"))
    ul.append(li)
  }
  wrap.append(ul)
  return wrap
}

/** 레일 · 옆 메뉴 @param {Part} p */
function nav(p) {
  const wrap = el("nav", "s-nav")
  wrap.dataset.v = p.v ?? "rail"
  if (p.label) wrap.setAttribute("aria-label", p.label)
  if (p.title) wrap.append(el("p", "s-navh", p.title))
  const ul = el("ul", "")
  for (const it of p.items ?? []) {
    const li = el("li", "")
    const a = el("a", "s-navi")
    a.setAttribute("href", "#")
    if (it.sel) a.setAttribute("aria-current", "page")
    if (it.i) a.append(icon(it.i))
    else if (it.dot) {
      const d = el("span", "s-ldot")
      d.dataset.tone = it.dot
      a.append(d)
    }
    a.append(el("span", "s-navt", it.t))
    if (it.n !== undefined) a.append(el("span", "s-count", it.n))
    li.append(a)
    ul.append(li)
  }
  wrap.append(ul)
  return wrap
}

/** 키-값 @param {Part} p */
function kv(p) {
  const wrap = el("section", "s-kv")
  if (p.v) wrap.dataset.v = p.v
  head(wrap, p)
  const dl = el("dl", "")
  for (const row of p.items ?? []) {
    const [k, v, tone] = row
    const div = el("div", "s-kvr")
    div.append(el("dt", "", k))
    const dd = el("dd", "")
    if (tone) dd.dataset.tone = tone
    dd.append(content(v))
    div.append(dd)
    dl.append(div)
  }
  wrap.append(dl)
  foot(wrap, p)
  return wrap
}

/** 칸 머리(제목 · 부제 · 오른쪽 동작) @param {HTMLElement} wrap @param {Part} p */
function head(wrap, p) {
  if (!p.title && !p.tools) return
  const h = el("div", "s-ch")
  const t = el("div", "s-cht")
  if (p.title) {
    const title = el("h3", "s-ctitle")
    if (p.ti) title.append(icon(p.ti))
    title.append(el("span", "", p.title))
    if (p.n !== undefined) title.append(el("span", "s-count", p.n))
    t.append(title)
  }
  if (p.sub) t.append(el("p", "s-hint", p.sub))
  h.append(t)
  if (p.tools) {
    const tools = el("div", "s-tools")
    for (const x of p.tools) tools.append(part(x))
    h.append(tools)
  }
  wrap.append(h)
}

/** 칸 바닥 동작 @param {HTMLElement} wrap @param {Part} p */
function foot(wrap, p) {
  if (!p.act) return
  const f = el("div", "s-cf")
  for (const x of p.act) f.append(part(x))
  wrap.append(f)
}

/** 카드(자식 부품 · 글) @param {Part} p */
function card(p) {
  const wrap = el("section", "s-card")
  if (p.v) wrap.dataset.v = p.v
  if (p.tone) wrap.dataset.tone = p.tone
  head(wrap, p)
  if (p.body) wrap.append(el("p", "s-para", p.body))
  if (p.items) {
    const b = el("div", "s-cb")
    for (const x of p.items) b.append(part(x))
    wrap.append(b)
  }
  foot(wrap, p)
  return wrap
}

/** 줄 목록(일반) @param {Part} p */
function list(p) {
  const wrap = el("div", "s-listw")
  head(wrap, p)
  const ul = el("ul", "s-list")
  if (p.v) ul.dataset.v = p.v
  for (const it of p.items ?? []) {
    const li = el("li", "s-li")
    if (it.sel) li.setAttribute("aria-current", "true")
    if (it.unread) li.dataset.unread = ""
    if (it.tone) li.dataset.tone = it.tone
    if (it.check !== undefined) li.append(check({ k: "check", on: it.check }))
    if (it.av) li.append(avatar(it.av))
    else if (it.i) li.append(icon(it.i))
    const body = el("div", "s-lb")
    const top = el("div", "s-lt")
    top.append(el("span", "s-ln", it.t))
    if (it.meta) top.append(el("span", "s-lm", it.meta))
    body.append(top)
    if (it.d) body.append(el("p", "s-ld", it.d))
    if (it.badges) {
      const row = el("div", "s-pills")
      for (const b of it.badges) row.append(part(b))
      body.append(row)
    }
    li.append(body)
    if (it.end) li.append(part(it.end))
    ul.append(li)
  }
  wrap.append(ul)
  foot(wrap, p)
  return wrap
}

/** 메시지 흐름 — 꼴은 시안마다 sian.css가 바꿈(양쪽 말풍선 · 메일꼴 카드 · 말풍선 없는 줄) @param {Part} p */
function messages(p) {
  const wrap = el("div", "s-msgs")
  wrap.setAttribute("role", "log")
  // widget — 손님이 보는 쪽(위젯 · 미리보기 · 시험 칸): 셋 모두 말풍선 · 손님 오른쪽(위젯 틀 안은 sian.js가 저절로 닮)
  if (p.v) wrap.dataset.v = p.v
  if (p.label) wrap.setAttribute("aria-label", p.label)
  for (const m of p.items ?? []) {
    if (m.who === "day") {
      const d = el("p", "s-day")
      d.append(el("span", "", m.t))
      wrap.append(d)
      continue
    }
    if (m.who === "system") {
      const s = el("p", "s-sys")
      if (m.i) s.append(icon(m.i))
      s.append(el("span", "", m.t))
      if (m.at) s.append(el("time", "s-at", m.at))
      wrap.append(s)
      continue
    }
    const row = el("article", "s-msg")
    row.dataset.who = m.who ?? "guest"
    if (m.st) row.dataset.st = m.st
    row.append(avatar(m.av ?? { k: "avatar", t: m.name ?? "", sz: "s" }))
    const body = el("div", "s-mb")
    const meta = el("p", "s-mm")
    meta.append(el("strong", "", m.name ?? ""))
    if (m.tag) meta.append(badge({ k: "badge", t: m.tag, tone: "accent" }))
    if (m.at) meta.append(el("time", "s-at", m.at))
    const bubble = el("div", "s-bub")
    for (const para of String(m.t ?? "").split("\n"))
      bubble.append(el("p", "", para))
    if (m.items) for (const x of m.items) bubble.append(part(x))
    body.append(meta, bubble)
    if (m.foot) {
      const f = el("p", "s-mf")
      if (m.st === "fail") f.append(icon("circle-alert"))
      else if (m.st === "read") f.append(icon("check-check"))
      else if (m.st === "sent") f.append(icon("check"))
      f.append(content(m.foot))
      body.append(f)
    }
    row.append(body)
    wrap.append(row)
  }
  return wrap
}

/** @param {Part} p */
function timeline(p) {
  const wrap = el("div", "s-tlw")
  head(wrap, p)
  const ol = el("ol", "s-tl")
  for (const it of p.items ?? []) {
    const li = el("li", "")
    if (it.tone) li.dataset.tone = it.tone
    const m = el("span", "s-tlm")
    if (it.i) m.append(icon(it.i))
    li.append(m)
    const b = el("div", "s-tlb")
    b.append(el("p", "s-tlt", it.t))
    if (it.d) b.append(el("p", "s-hint", it.d))
    if (it.at) b.append(el("time", "s-at", it.at))
    li.append(b)
    ol.append(li)
  }
  wrap.append(ol)
  foot(wrap, p)
  return wrap
}

/** @param {Part} p */
function steps(p) {
  const ol = el("ol", "s-steps")
  if (p.label) ol.setAttribute("aria-label", p.label)
  const cur = p.cur ?? 0
  ;(p.items ?? []).forEach((/** @type {any} */ t, /** @type {number} */ i) => {
    const it = typeof t === "string" ? { t } : t
    const li = el("li", "")
    li.dataset.st = it.st ?? (i < cur ? "done" : i === cur ? "now" : "todo")
    if (li.dataset.st === "now") li.setAttribute("aria-current", "step")
    const m = el("span", "s-stm")
    if (li.dataset.st === "done") m.append(icon("check"))
    else if (li.dataset.st === "fail") m.append(icon("x"))
    else m.append(el("span", "", i + 1))
    li.append(m)
    const b = el("span", "s-stt")
    b.append(el("span", "", it.t))
    if (it.d) b.append(el("span", "s-hint", it.d))
    li.append(b)
    ol.append(li)
  })
  return ol
}

/** @param {Part} p */
function stats(p) {
  const wrap = el("div", "s-stats")
  for (const it of p.items ?? []) {
    const s = el("div", "s-stat")
    s.append(el("p", "s-sl", it.label))
    s.append(el("p", "s-sv", it.v))
    if (it.d) {
      const d = el("p", "s-sd", it.d)
      d.dataset.tone = it.tone ?? "neutral"
      s.append(d)
    }
    wrap.append(s)
  }
  return wrap
}

/** 그래프 — 막대 · 줄 · 고리를 CSS 높이 비율로(값은 0 – 100 비율) @param {Part} p */
function chart(p) {
  const fig = el("figure", "s-chart")
  fig.dataset.type = p.type ?? "bars"
  head(fig, p)
  const plot = el("div", "s-plot")
  plot.setAttribute("role", "img")
  plot.setAttribute("aria-label", p.alt ?? p.title ?? "")
  if (p.type === "ring") {
    const ring = el("div", "s-ring")
    let acc = 0
    const stops = (p.data ?? []).map(
      (/** @type {any} */ d, /** @type {number} */ i) => {
        const from = acc
        acc += Number(d.v)
        return `var(--s-c${(i % 6) + 1}) ${from}% ${acc}%`
      },
    )
    ring.style.setProperty("--s-ring", `conic-gradient(${stops.join(", ")})`)
    ring.append(el("span", "s-ringv", p.center ?? ""))
    plot.append(ring)
  } else if (p.type === "hbars") {
    for (const d of p.data ?? []) {
      const r = el("div", "s-hb")
      r.append(el("span", "s-hbl", d.t))
      const bar = el("span", "s-hbb")
      bar.style.setProperty("--s-v", String(d.v))
      r.append(bar, el("span", "s-hbv", d.n ?? ""))
      plot.append(r)
    }
  } else if (p.type === "line") {
    // 꺾은선 — 값 축은 0부터(가장 큰 값이 100을 넘으면 그 값까지) · 선 굵기는 CSS(vector-effect로 늘이지 않음)
    const data = /** @type {number[]} */ (p.data ?? []).map(Number)
    const top = Math.max(100, ...data)
    const n = Math.max(data.length - 1, 1)
    const pts = data.map((v, i) => `${(i / n) * 100},${100 - (v / top) * 100}`)
    const svg = document.createElementNS(SVG, "svg")
    svg.setAttribute("class", "s-line")
    svg.setAttribute("viewBox", "0 0 100 100")
    svg.setAttribute("preserveAspectRatio", "none")
    svg.setAttribute("aria-hidden", "true")
    const area = document.createElementNS(SVG, "polygon")
    area.setAttribute("points", `0,100 ${pts.join(" ")} 100,100`)
    const line = document.createElementNS(SVG, "polyline")
    line.setAttribute("points", pts.join(" "))
    svg.append(area, line)
    plot.append(svg)
    if (p.x) {
      const ax = el("div", "s-axis")
      for (const t of p.x) ax.append(el("span", "", t))
      plot.append(ax)
    }
  } else {
    const cols = el("div", "s-cols")
    for (const v of p.data ?? []) {
      const c = el("span", "s-col")
      const vals = Array.isArray(v) ? v : [v]
      vals.forEach((/** @type {number} */ x, /** @type {number} */ i) => {
        const b = el("i", "")
        b.style.setProperty("--s-v", String(x))
        b.dataset.s = String(i + 1)
        c.append(b)
      })
      cols.append(c)
    }
    plot.append(cols)
    if (p.x) {
      const ax = el("div", "s-axis")
      for (const t of p.x) ax.append(el("span", "", t))
      plot.append(ax)
    }
  }
  fig.append(plot)
  if (p.legend) {
    const lg = el("ul", "s-legend")
    p.legend.forEach((/** @type {string} */ t, /** @type {number} */ i) => {
      const li = el("li", "", t)
      li.dataset.s = String(i + 1)
      lg.append(li)
    })
    fig.append(lg)
  }
  return fig
}

/** @param {Part} p */
function pager(p) {
  const nav = el("nav", "s-pager")
  nav.setAttribute("aria-label", p.label ?? "")
  nav.append(el("span", "s-hint", p.t))
  const btns = el("div", "s-pgb")
  btns.append(iconButton({ k: "icon", i: "chevron-left", t: p.prev ?? "" }))
  for (const n of p.pages ?? []) {
    const b = el("button", "s-pg", n)
    if (String(n) === String(p.cur)) b.setAttribute("aria-current", "page")
    btns.append(b)
  }
  btns.append(iconButton({ k: "icon", i: "chevron-right", t: p.next ?? "" }))
  nav.append(btns)
  return nav
}

/** @param {Part} p */
function empty(p) {
  const wrap = el("div", "s-empty")
  if (p.tone) wrap.dataset.tone = p.tone
  const ic = el("span", "s-emi")
  ic.append(icon(p.i ?? "inbox"))
  wrap.append(ic, el("p", "s-emt", p.t))
  if (p.d) wrap.append(el("p", "s-hint", p.d))
  if (p.act) {
    const f = el("div", "s-cf")
    for (const x of p.act) f.append(part(x))
    wrap.append(f)
  }
  return wrap
}

/** @param {Part} p */
function banner(p) {
  const wrap = el("div", "s-banner")
  wrap.setAttribute("role", p.tone === "danger" ? "alert" : "status")
  wrap.dataset.tone = p.tone ?? "info"
  if (p.v) wrap.dataset.v = p.v
  // 쪽 폭 띠(band)는 카드가 아니라 쪽 머리 줄 — 서피스 슬롯(alert)을 달지 않고 서피스 아닌 이름으로(모서리 0)
  if (p.v === "band") wrap.dataset.slot = "sian-band"
  wrap.append(icon(p.i ?? TONE_ICON[p.tone ?? "info"]))
  const b = el("div", "s-bb")
  b.append(el("p", "s-bt2", p.t))
  if (p.d) b.append(el("p", "s-bd", p.d))
  wrap.append(b)
  if (p.act) {
    const f = el("div", "s-ba")
    for (const x of p.act) f.append(part(x))
    wrap.append(f)
  }
  if (p.close) wrap.append(iconButton({ k: "icon", i: "x", t: p.close }))
  return wrap
}

/** @param {Part} p */
function skeleton(p) {
  const wrap = el("div", "s-skel")
  wrap.setAttribute("aria-hidden", "true")
  if (p.v) wrap.dataset.v = p.v
  for (let i = 0; i < (p.l ?? 3); i++) wrap.append(el("i", ""))
  return wrap
}

/** @param {Part} p */
function product(p) {
  const wrap = el("article", "s-prod")
  if (p.v) wrap.dataset.v = p.v
  const img = el("div", "s-img")
  img.dataset.c = String(p.c ?? hue(p.t ?? ""))
  img.append(icon(p.i ?? "image"))
  img.setAttribute("aria-hidden", "true")
  wrap.append(img)
  const b = el("div", "s-pb")
  b.append(el("p", "s-pn", p.t))
  if (p.opt) b.append(el("p", "s-hint", p.opt))
  if (p.price) b.append(el("p", "s-price", p.price))
  if (p.badge) b.append(part(p.badge))
  if (p.act) for (const x of p.act) b.append(part(x))
  wrap.append(b)
  return wrap
}

/** @param {Part} p */
function calendar(p) {
  const wrap = el("div", "s-cal")
  head(wrap, p)
  const grid = el("div", "s-calg")
  grid.setAttribute("role", "grid")
  for (const d of p.week ?? []) grid.append(el("span", "s-calw", d))
  for (let i = 0; i < (p.lead ?? 0); i++) grid.append(el("span", ""))
  for (let d = 1; d <= (p.days ?? 31); d++) {
    const c = el("span", "s-cald", d)
    const mark = p.marks?.[String(d)]
    if (mark) c.dataset.tone = mark
    if (d === p.today) c.setAttribute("aria-current", "date")
    grid.append(c)
  }
  wrap.append(grid)
  return wrap
}

/** @param {Part} p */
function file(p) {
  const wrap = el("div", "s-file")
  if (p.st) wrap.dataset.st = p.st
  wrap.append(icon(p.i ?? "file"))
  const b = el("div", "s-fb")
  b.append(el("p", "s-fn", p.t))
  const meta = el("p", "s-hint", p.d ?? "")
  b.append(meta)
  if (p.pct !== undefined) {
    const bar = el("span", "s-prog")
    bar.style.setProperty("--s-v", String(p.pct))
    bar.setAttribute("role", "progressbar")
    bar.setAttribute("aria-valuenow", String(p.pct))
    b.append(bar)
  }
  wrap.append(b)
  if (p.x) wrap.append(iconButton({ k: "icon", i: "x", t: p.x }))
  return wrap
}

/** @param {Part} p */
function rating(p) {
  const wrap = el("div", "s-rate")
  wrap.setAttribute("role", "radiogroup")
  if (p.label) wrap.setAttribute("aria-label", p.label)
  ;(p.items ?? []).forEach(
    (/** @type {string} */ t, /** @type {number} */ i) => {
      const b = el("button", "s-rb")
      b.setAttribute("role", "radio")
      b.setAttribute("aria-checked", i === p.sel ? "true" : "false")
      b.append(el("span", "s-rbe", t))
      if (p.labels?.[i]) b.append(el("span", "s-hint", p.labels[i]))
      wrap.append(b)
    },
  )
  return wrap
}

/** @param {Part} p */
function emoji(p) {
  const wrap = el("div", "s-emoji")
  if (p.title) wrap.append(el("p", "s-mh", p.title))
  const g = el("div", "s-emg")
  for (const t of p.items ?? []) {
    const b = el("button", "s-emb", t)
    b.setAttribute("aria-label", t)
    g.append(b)
  }
  wrap.append(g)
  return wrap
}

/** 쓰는 중 점 셋 @param {Part} p */
function typing(p) {
  const wrap = el("p", "s-typing")
  if (p.av) wrap.append(avatar(p.av))
  const dots = el("span", "s-dots")
  dots.setAttribute("aria-hidden", "true")
  dots.append(el("i"), el("i"), el("i"))
  wrap.append(dots, el("span", "", p.t))
  return wrap
}

/** 위 막대 · 머리 같은 가로 줄(자식 부품) @param {Part} p */
function row(p) {
  const wrap = el("div", "s-hrow")
  if (p.v) wrap.dataset.v = p.v
  for (const x of p.items ?? []) wrap.append(part(x))
  return wrap
}

/** 세로로 쌓는 묶음(자식 부품) @param {Part} p */
function stack(p) {
  const wrap = el("div", "s-stack")
  if (p.v) wrap.dataset.v = p.v
  head(wrap, p)
  for (const x of p.items ?? []) wrap.append(part(x))
  foot(wrap, p)
  return wrap
}

/**
 * 꼴 → 그리는 함수. 칸(모두 선택):
 *   title { t, sub, lv(1 쪽 · 2 절 · 3 칸) } · text { t, tone, size(x · s · b), strong } · para { t } · link { t, i }
 *   button { t, v(primary · secondary · ghost · danger · link), i, n, caret, dis, busy, sz(sm) } · icon { t(접근 이름), i, n, dot, sel, dis }
 *   buttons { items } · badge { t, tone(neutral · info · success · warning · danger · accent), i, dot, v(solid · outline) }
 *   chips { items[{ t, tone, sel, x }] } · avatar { t, sz(s · m · l), dot(online · away · off), i, c } · avatars { items, more }
 *   kbd { t } · banner { t, d, tone, act, close, v(inline · band) } · field { label, type(text · select · textarea · search · date · time · money · password),
 *   v, ph, hint, err, req, dis, i, pre, suf, kbd, rows, count, d } · fields { items, cols } · toggle { t, on, d, dis } · check { t, on, mixed, dis, label }
 *   radios { label, items[{ t, d, sel, dis, badge }], v(list · card) } · seg { label, items, sel } · tabs { items[{ t, n, i }], sel, v(line · pill) }
 *   menu { title, items[{ t, i, d, kbd, n, sel, check, tone, dis, sep, av, dot }] } · nav { title, items[{ t, i, n, sel, dot }], v(rail · sub) }
 *   kv { title, sub, tools, items[[키, 값, tone]], act, v(grid · stack) } · card { title, sub, ti, n, tools, body, items, act, v, tone }
 *   list { title, items[{ t, meta, d, av, i, badges, end, sel, unread, check, tone }], v } · messages { items[{ who(guest · agent · bot · ai · note · system · day),
 *   name, t, at, st(sent · read · fail · pending), foot, tag, av, items, i }] } · timeline { title, items[{ t, d, at, tone, i }] }
 *   steps { items, cur, label } · stats { items[{ label, v, d, tone }] } · chart { title, type(bars · line · ring · hbars), data, x, legend, center, alt }
 *   col(표 열 — 가로 묶음 안) { h, v[칸 글 · 부품], num } · pager { t, pages, cur } · empty { t, d, i, act, tone } · skeleton { l, v }
 *   product { t, opt, price, badge, act, i, v } · calendar { title, week, lead, days, marks, today } · code { t } · emoji { title, items }
 *   rating { label, items, labels, sel } · file { t, d, st(up · done · err), pct, x } · progress { t, v } · logo { t, i } · typing { t, av }
 *   sep { t } · row { items, v } · stack { title, items, act, v } · image { t, i } · dot { t(접근 이름), tone } · glyph { t(접근 이름), i, tone } · none
 * @type {Record<string, (p: Part) => Element>}
 */
export const KINDS = {
  title: (p) => {
    const lv = p.lv ?? 1
    const h = el(lv === 1 ? "h1" : lv === 2 ? "h2" : "h3", "s-title")
    h.dataset.lv = String(lv)
    if (p.i) h.append(icon(p.i))
    h.append(el("span", "", p.t))
    if (p.n !== undefined) h.append(el("span", "s-count", p.n))
    if (!p.sub) return h
    const w = el("div", "s-titlew")
    w.append(h, el("p", "s-hint", p.sub))
    return w
  },
  text: (p) => {
    const s = el(p.strong ? "strong" : "span", "s-text")
    if (p.tone) s.dataset.tone = p.tone
    if (p.size) s.dataset.size = p.size
    if (p.i) s.append(icon(p.i))
    s.append(content(p.t))
    return s
  },
  para: (p) => {
    const s = el("p", "s-para", p.t)
    if (p.tone) s.dataset.tone = p.tone
    return s
  },
  link: (p) => {
    const a = el("a", "s-link")
    a.setAttribute("href", "#")
    if (p.i) a.append(icon(p.i))
    a.append(el("span", "", p.t))
    if (p.ext) a.append(icon("arrow-up-right"))
    return a
  },
  button,
  icon: iconButton,
  buttons: (p) => {
    const w = el("div", "s-btns")
    if (p.v) w.dataset.v = p.v
    for (const x of p.items ?? []) w.append(part(x))
    return w
  },
  badge,
  chips: (p) => {
    const w = el("div", "s-chips")
    for (const it of p.items ?? []) {
      const c = el("span", "s-chip")
      if (it.tone) c.dataset.tone = it.tone
      if (it.sel) c.dataset.sel = ""
      if (it.dot) {
        const d = el("span", "s-ldot")
        d.dataset.tone = it.dot
        c.append(d)
      }
      c.append(el("span", "", it.t))
      if (it.x) c.append(iconButton({ k: "icon", i: "x", t: it.x }))
      w.append(c)
    }
    return w
  },
  avatar,
  avatars: (p) => {
    const w = el("span", "s-avs")
    for (const it of p.items ?? []) w.append(avatar(it))
    if (p.more) w.append(el("span", "s-avmore", p.more))
    return w
  },
  kbd: (p) => el("kbd", "s-kbd", p.t),
  banner,
  field,
  fields: (p) => {
    const w = el("div", "s-fields")
    if (p.cols) w.dataset.cols = String(p.cols)
    for (const x of p.items ?? []) w.append(part({ k: "field", ...x }))
    return w
  },
  toggle,
  check,
  radios,
  seg,
  tabs,
  menu,
  nav,
  kv,
  card,
  list,
  messages,
  timeline,
  steps,
  stats,
  chart,
  col: (p) => {
    // 표 밖에 홀로 놓인 열 — 머리 + 칸 목록으로
    const w = el("div", "s-stack")
    w.append(el("p", "s-label", p.h ?? ""))
    for (const v of p.v ?? []) w.append(content(v))
    return w
  },
  pager,
  empty,
  skeleton,
  product,
  calendar,
  code: (p) => {
    const pre = el("pre", "s-code")
    pre.append(el("code", "", p.t))
    return pre
  },
  emoji,
  rating,
  file,
  progress: (p) => {
    const w = el("div", "s-progw")
    if (p.t) w.append(el("p", "s-hint", p.t))
    const bar = el("span", "s-prog")
    bar.style.setProperty("--s-v", String(p.v ?? 0))
    bar.setAttribute("role", "progressbar")
    bar.setAttribute("aria-valuenow", String(p.v ?? 0))
    if (p.t) bar.setAttribute("aria-label", p.t)
    w.append(bar)
    return w
  },
  logo: (p) => {
    const s = el("span", "s-logo")
    s.append(icon(p.i ?? "store"), el("span", "", p.t))
    return s
  },
  typing,
  sep: (p) => {
    const s = el("p", "s-day")
    s.append(el("span", "", p.t ?? ""))
    return s
  },
  row,
  stack,
  // 안 읽음 점 · 상태 점 — 색만으로 뜻을 전하지 않게 접근 이름
  dot: (p) => {
    const s = el("span", "s-ldot")
    s.dataset.tone = p.tone ?? "accent"
    s.setAttribute("role", "img")
    s.setAttribute("aria-label", p.t ?? "")
    return s
  },
  // 글 없는 아이콘 하나(채널 표시 등) — 접근 이름
  glyph: (p) => {
    const s = el("span", "s-glyph")
    if (p.tone) s.dataset.tone = p.tone
    s.setAttribute("role", "img")
    s.setAttribute("aria-label", p.t ?? "")
    s.title = p.t ?? ""
    s.append(icon(p.i ?? "circle"))
    return s
  },
  // 이 줄에는 없음(묶음 줄의 vary · 상태의 as로 끔)
  none: () => {
    const s = el("span", "s-none")
    s.hidden = true
    return s
  },
  image: (p) => {
    const s = el("div", "s-img")
    s.dataset.c = String(p.c ?? hue(p.t ?? ""))
    // hero — 쪽 폭 대표 그림(쇼핑몰 첫 화면)
    if (p.v) s.dataset.v = p.v
    s.setAttribute("role", "img")
    s.setAttribute("aria-label", p.t ?? "")
    s.append(icon(p.i ?? "image"))
    return s
  },
}

/** 부품 하나 그리기 — 모르는 꼴은 표시해 찍기 검사가 막게 @param {Part} p @returns {Element} */
export function part(p) {
  const fn = KINDS[p?.k]
  if (!fn) {
    const e = el("span", "s-unknown", p?.k ?? "?")
    e.dataset.unknown = ""
    return e
  }
  return fn(p)
}
