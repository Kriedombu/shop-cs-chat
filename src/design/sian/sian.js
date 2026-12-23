// 시안 그리기 — 승인한 와이어프레임 뼈대(screens.json · 공용 배치 계산)를 그대로 두고, 회색 상자 자리마다 parts.json의 실제 부품을 그린다(디자인 게이트 ④ · 결정 D-029)
// 시안 셋(a · b · c)은 같은 자료에 모양 값 묶음(밀도 · 모서리 · 판 · 메시지 꼴 · 셸 꼴)만 바꾼다 — html의 data-sian · data-density · data-radius
// 상태는 명세 상태 표(docs/spec/screens.md → states.json · pnpm sian:data)에서 화면마다 읽는다. 「—」는 그 상태가 없음(머리 줄에 적고 기본을 그림)
// 주소: sian.html?id=SC-3&s=a&state=로딩&theme=dark&mark=1 — 찍기 도구는 window.sianRender(같은 칸)로 다시 그린다(새로 불러오지 않음)

import { layout } from "../lib/layout.js"
import { el, icon, part, setIcons } from "./parts.js"

/** @typedef {import("../lib/layout.js").Region} Region @typedef {import("../lib/layout.js").Overlay} Overlay
 * @typedef {import("../lib/layout.js").Screen} Screen @typedef {import("../lib/layout.js").Shell} Shell
 * @typedef {import("../lib/layout.js").Data} Data @typedef {import("../lib/layout.js").Layout} Layout
 * @typedef {import("./parts.js").Part} Part
 * @typedef {{ regions: string[], more?: string, n?: number, cur?: string }} Group
 * @typedef {{ labels: Record<string, string>, sian: Record<string, { name: string, density: string, radius: string }>,
 *   states: string[], copy: Record<string, string>, shop?: Part[], here?: { menus: string[], screens: Record<string, string> }, groups: Group[], parts: Record<string, Part> }} Parts
 * @typedef {Record<string, Record<string, string>>} States
 * @typedef {{ id: string, s: string, state: string, theme: string, mark: boolean }} Opts
 */

/** 자료 묶음 @type {{ data: Data, parts: Parts, states: States }} */
let D

/** 상태 이름 — 첫째는 기본 · 마지막 「넘침」은 명세 상태 표 밖(긴 문자열 · 큰 수 — 공통 디자인 규칙 6) */
const STATE_TONE = /** @type {Record<string, string>} */ ({
  error: "danger",
  reject: "warning",
  success: "success",
  warn: "warning",
  perm: "info",
  demo: "info",
})

/** 상태 이름(parts.json states의 차례 — 코드에 화면 글을 두지 않음 · 문구 검사) */
const ST_KEYS = [
  "base",
  "loading",
  "empty",
  "error",
  "reject",
  "success",
  "warn",
  "perm",
  "demo",
  "long",
]
/** @type {Record<string, string>} */
const ST = {}
/** @param {string} name */
const keyOf = (name) => ST_KEYS[D.parts.states.indexOf(name)] ?? ""

/** 받는 중에 자리 표시로 바뀌는 꼴(줄 수) */
const DATA_KINDS = /** @type {Record<string, number>} */ ({
  list: 4,
  messages: 5,
  kv: 4,
  stats: 2,
  chart: 4,
  timeline: 3,
  product: 3,
  calendar: 4,
  col: 5,
})

/** 빈 상태에서 빈 안내 하나로 바뀌는 꼴 */
const EMPTY_KINDS = new Set(["list", "messages", "col", "timeline", "chart"])

/** 상태 칸 글에서 화면 글(「…」)과 데모 상태 이름(**…**) @param {string} cell */
function quotes(cell) {
  return {
    q: [...cell.matchAll(/「([^」]+)」/g)].map((m) => m[1]),
    b: [...cell.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1]),
  }
}

/** 이 화면에서 상태 칸이 「없음」인지 @param {string | undefined} cell */
function absent(cell) {
  return !cell || /^—/.test(cell.trim()) || cell.trim() === "-"
}

/** 바탕 화면 사슬(자기 → 바탕 → …) @param {Screen} s @returns {string[]} */
function chain(s) {
  const out = [s.id]
  let cur = s
  while (cur.base) {
    const b = D.data.screens.find((x) => x.id === cur.base)
    if (!b || out.includes(b.id)) break
    out.push(b.id)
    cur = b
  }
  return out
}

/** 영역 이름 → 부품(화면 ID로 덮은 것 먼저 · 바탕 사슬 · 전체) @param {string[]} ids @param {string} n @returns {Part | undefined} */
function spec(ids, n) {
  for (const id of ids) {
    const p = D.parts.parts[`${id}/${n}`]
    if (p) return p
  }
  return D.parts.parts[n]
}

/** 상태 · 묶음 줄 번호에 따라 부품 칸을 바꾼 복사 @param {Part} p @param {Ctx} ctx @param {number} [i] @returns {Part | null} */
function variant(p, ctx, i = 0) {
  let out = { ...p }
  // 넘침 값은 첫 줄에만 — 둘째 줄부터는 그 줄 값(vary)이 앞섬
  if (ctx.state === ST.long && p.long) out = { ...out, ...p.long }
  if (i > 0 && p.vary)
    for (const [k, vals] of Object.entries(p.vary)) {
      const arr = /** @type {any[]} */ (vals)
      if (arr.length) out[k] = arr[(i - 1) % arr.length]
    }
  const as = p.as?.[ctx.state]
  if (as === null) return null
  if (as) out = { ...as }
  return out
}

/**
 * @typedef {{ ids: string[], state: string, cell: string, focus: string, emptyDone: boolean, inOverlay: boolean,
 *   marked: Set<string>, added: Set<string>, col: string, oneCol: boolean, emptied: Set<object> }} Ctx
 */

/** 빈 안내를 여기에 둘지 — 빈 상태 · 명세 칸이 있음 · 아직 안 둠 · 초점 자리(창이 초점이면 창 안, 아니면 초점 열 · 열이 하나면 그 열) @param {Ctx} ctx */
function emptyHere(ctx) {
  if (ctx.state !== ST.empty || absent(ctx.cell) || ctx.emptyDone) return false
  if (ctx.focus === "overlay") return ctx.inOverlay
  return !ctx.inOverlay && (ctx.oneCol || ctx.col === ctx.focus)
}

/** 화면이 스스로 넣은 영역 이름(더함 · 바꿈 · 창) — 바탕에서 물려받지 않은 것 @param {Screen} s @returns {Set<string>} */
function addedBy(s) {
  /** @type {Set<string>} */
  const out = new Set()
  const walk = (/** @type {Region} */ r) => {
    if (r.n) out.add(r.n)
    r.row?.forEach(walk)
  }
  s.add?.forEach((a) => walk(a.r))
  s.replace?.forEach((a) => walk(a.r))
  s.overlay?.regions?.forEach(walk)
  return out
}

/** 상태가 부품을 바꾸는 규칙(자리 표시 · 빈 안내) @param {Part} p @param {Ctx} ctx @param {string} n @returns {Part | null} */
function byState(p, ctx, n) {
  const own = D.parts.parts[`${ctx.ids[0]}/${n}`] !== undefined
  const lift = ctx.marked.has(n) && !ctx.added.has(n) && !own
  if (p.when && !p.when.includes(ctx.state) && !lift) return null
  if (ctx.state === ST.loading && DATA_KINDS[p.k] && !p.keep)
    return { k: "skeleton", l: DATA_KINDS[p.k], v: p.k }
  if (EMPTY_KINDS.has(p.k) && !p.keep && emptyHere(ctx)) {
    ctx.emptyDone = true
    const { q } = quotes(ctx.cell)
    return {
      k: "empty",
      t: q[0] ?? D.parts.copy.empty,
      d: q[1],
      act: q[2] ? [{ k: "button", t: q[2], v: "secondary" }] : undefined,
    }
  }
  return p
}

/** 영역 하나 @param {Region} r @param {Ctx} ctx @param {number} [i] @returns {Element | null} */
function region(r, ctx, i = 0) {
  if (r.row) return row(r, ctx, i)
  const base = spec(ctx.ids, r.n)
  if (!base) {
    const miss = el("span", "s-unknown", r.n)
    miss.dataset.missing = r.n
    return miss
  }
  const v = variant(base, ctx, i)
  if (!v) return null
  const p = byState(v, ctx, r.n)
  if (!p) return null
  const e = part(here(p, r.n, ctx))
  if (e instanceof HTMLElement || e instanceof SVGElement) {
    e.dataset.n = r.n
    if (r.m) e.dataset.mark = ""
    if (r.widths) e.dataset.widths = r.widths.join(" ")
  }
  return e
}

/** 지금 구역 — 구역 메뉴 · 설정 단추에서 이 화면(사슬 첫 항목)의 구역만 고른 항목으로(parts.json here) @param {Part} p @param {string} n @param {Ctx} ctx @returns {Part} */
function here(p, n, ctx) {
  const h = D.parts.here
  if (!h?.menus.includes(n) || !Array.isArray(p.items)) return p
  const id = ctx.ids.find((x) => x in h.screens)
  if (!id) return p
  const t = h.screens[id]
  return {
    ...p,
    items: p.items.map((/** @type {any} */ it) => ({ ...it, sel: it.t === t })),
  }
}

/** 가로 묶음 — 모두 표 열(col)이면 표, 아니면 줄(넘치면 다음 줄) @param {Region} r @param {Ctx} ctx @param {number} i @returns {Element | null} */
function row(r, ctx, i) {
  const kids = /** @type {Region[]} */ (r.row)
  const specs = kids.map((k) => (k.row ? null : spec(ctx.ids, k.n)))
  if (specs.length && specs.every((p) => p?.k === "col"))
    return table(kids, ctx)
  const wrap = el("div", "s-row")
  if (r.n) wrap.dataset.n = r.n
  if (r.m) wrap.dataset.mark = ""
  if (r.widths) wrap.dataset.widths = r.widths.join(" ")
  const head = r.n ? spec(ctx.ids, r.n) : undefined
  if (head?.v) wrap.dataset.v = head.v
  for (const k of kids) {
    const e = region(k, ctx, i)
    if (e) wrap.append(e)
  }
  actsTogether(wrap)
  // 이름 없는 묶음에 하나만 남으면(나머지는 상태 조건으로 빠짐) 묶음 없이 — 뒤 영역과 이을 수 있게
  if (!r.n && wrap.childElementCount === 1) return wrap.firstElementChild
  return wrap.childElementCount ? wrap : null
}

/** 제목 줄 끝의 단추 둘 이상은 한 덩이로 — 좁아지면 덩이째 다음 줄로(주 단추만 홀로 떨어지지 않게) @param {HTMLElement} wrap */
function actsTogether(wrap) {
  const kids = [...wrap.children]
  if (!kids[0]?.matches(".s-title")) return
  let k = kids.length
  while (k > 1 && kids[k - 1].matches(".s-btn, .s-ibtn")) k--
  const run = kids.slice(k)
  if (run.length < 2) return
  const g = el("div", "s-ba")
  g.dataset.v = "end"
  g.append(...run)
  wrap.append(g)
}

/** 표(가로 묶음의 열들) — 360에서는 줄마다 쌓은 카드(sian.css) @param {Region[]} cols @param {Ctx} ctx @returns {Element} */
function table(cols, ctx) {
  const specs = cols.map((c) => {
    const p = /** @type {Part} */ (spec(ctx.ids, c.n))
    return ctx.state === ST.long && p.long ? { ...p, ...p.long } : p
  })
  const wrap = el("div", "s-tablew")
  wrap.dataset.n = cols.map((c) => c.n).join(" · ")
  if (cols.some((c) => c.m)) wrap.dataset.mark = ""
  if (ctx.state === ST.loading) {
    wrap.append(part({ k: "skeleton", l: 6, v: "table" }))
    return wrap
  }
  if (emptyHere(ctx)) {
    ctx.emptyDone = true
    const { q } = quotes(ctx.cell)
    wrap.append(part({ k: "empty", t: q[0] ?? D.parts.copy.empty, d: q[1] }))
    return wrap
  }
  const t = el("table", "s-table")
  const thead = el("thead")
  const tr = el("tr")
  cols.forEach((c, j) => {
    // 칸 이름은 글 또는 부품(예: 모두 고르기 체크)
    const h = specs[j].h ?? c.n
    const th = el("th", "", typeof h === "object" ? undefined : h)
    if (h && typeof h === "object") th.append(part(h))
    th.setAttribute("scope", "col")
    if (specs[j].num) th.dataset.num = ""
    if (specs[j].narrow) th.dataset.narrow = ""
    tr.append(th)
  })
  thead.append(tr)
  const tbody = el("tbody")
  const n = Math.max(...specs.map((p) => (p.v ?? []).length))
  // 고른 줄 — 열 부품의 sel(줄 번호)이 있을 때만
  const sel = specs.find((p) => typeof p.sel === "number")?.sel
  for (let i = 0; i < n; i++) {
    const r = el("tr")
    if (i === sel) r.setAttribute("aria-current", "true")
    cols.forEach((c, j) => {
      const td = el("td")
      // 머리가 부품(모두 고르기 칸)이면 쌓은 카드의 칸 이름은 비움 — 글이 아님
      const h = specs[j].h
      td.dataset.h = h && typeof h === "object" ? "" : (h ?? c.n)
      if (specs[j].num) td.dataset.num = ""
      const v = specs[j].v?.[i]
      if (v && typeof v === "object") td.append(part(v))
      else td.textContent = v ?? ""
      r.append(td)
    })
    tbody.append(r)
  }
  t.append(thead, tbody)
  wrap.append(t)
  return wrap
}

/** 지금 그리는 틀 — frames가 있는 영역은 그 틀에서만 그림 */
let frameName = ""

/** 영역 목록 — 묶음 줄(groups)은 줄 하나로 감싸고 「나머지」 자리에서 더 그린다 @param {Region[]} list @param {Ctx} ctx @param {HTMLElement} into */
function regions(list, ctx, into) {
  const shown = list.filter((r) => !r.frames || r.frames.includes(frameName))
  for (let i = 0; i < shown.length; i++) {
    const r = shown[i]
    const g = D.parts.groups.find((x) => x.regions[0] === r.n)
    if (g) {
      const members = []
      let j = i
      while (j < shown.length && g.regions.includes(shown[j].n))
        members.push(shown[j++])
      i = j - 1
      if (ctx.state === ST.loading) {
        into.append(part({ k: "skeleton", l: 4, v: "items" }))
        continue
      }
      if (emptyHere(ctx)) {
        ctx.emptyDone = true
        ctx.emptied.add(g)
        const { q } = quotes(ctx.cell)
        into.append(
          part({ k: "empty", t: q[0] ?? D.parts.copy.empty, d: q[1] }),
        )
        continue
      }
      into.append(item(members, ctx, 0, g))
      continue
    }
    const owner = D.parts.groups.find((x) => x.more === r.n)
    if (owner) {
      if (ctx.state === ST.loading || ctx.emptied.has(owner)) continue
      const members = owner.regions
        .map((n) => findRegion(list, n))
        .filter((x) => x !== null)
      const count = owner.n ?? r.l ?? 3
      const extra = ctx.state === ST.long ? count * 2 : count
      const wrap = el("div", "s-items")
      wrap.dataset.n = r.n
      if (r.m) wrap.dataset.mark = ""
      for (let k = 1; k <= extra; k++) wrap.append(item(members, ctx, k, owner))
      into.append(wrap)
      continue
    }
    const e = region(r, ctx)
    if (
      e &&
      !joinNav(into.lastElementChild, e) &&
      !joinList(into.lastElementChild, e)
    )
      into.append(e)
  }
  return into
}

/** 머리 없는 목록 영역이 같은 꼴 목록 바로 뒤면 한 목록으로 잇는다(SH-2 첫 줄 + 다음 줄들) @param {Element | null} prev @param {Element} e */
function joinList(prev, e) {
  if (!prev?.matches("div.s-listw") || !e.matches("div.s-listw")) return false
  if (e.querySelector(":scope > .s-ch, :scope > h2, :scope > h3")) return false
  const ul = prev.querySelector(":scope > ul.s-list")
  const add = e.querySelector(":scope > ul.s-list")
  if (!ul || !add || ul.getAttribute("data-v") !== add.getAttribute("data-v"))
    return false
  ul.append(...add.children)
  return true
}

/** 머리 없는 하위 메뉴(sub) 영역이 하위 메뉴 바로 뒤면 한 메뉴로 잇는다(와이어프레임 영역 여럿 = 한 메뉴의 줄들) @param {Element | null} prev @param {Element} e */
function joinNav(prev, e) {
  if (!prev?.matches("nav.s-nav") || !e.matches("nav.s-nav")) return false
  if (
    e.getAttribute("data-v") !== "sub" ||
    prev.getAttribute("data-v") !== "sub"
  )
    return false
  if (e.querySelector(".s-navh")) return false
  const ul = prev.querySelector(":scope > ul")
  const add = e.querySelector(":scope > ul")
  if (!ul || !add) return false
  ul.append(...add.children)
  return true
}

/** @param {Region[]} list @param {string} n @returns {Region | null} */
function findRegion(list, n) {
  for (const r of list) if (r.n === n) return r
  return null
}

/** 묶음 줄 하나(목록 줄) — 첫 줄은 묶음의 cur 화면(예: 대화를 연 화면) 사슬에서만 고른 줄 @param {Region[]} members @param {Ctx} ctx @param {number} i @param {Group} g */
function item(members, ctx, i, g) {
  const wrap = el("div", "s-item")
  if (i === 0 && g.cur && ctx.ids.includes(g.cur))
    wrap.setAttribute("aria-current", "true")
  if (i === 0 && members.some((m) => m.m || m.row?.some((x) => x.m)))
    wrap.dataset.mark = ""
  for (const m of members) {
    const e = region(m, ctx, i)
    if (e) wrap.append(e)
  }
  return wrap
}

/** 상태 안내 띠(오류 · 거절 · 경고 · 데모 등) @param {Ctx} ctx @returns {Element | null} */
function stateBanner(ctx) {
  if (ctx.state === ST.base || ctx.state === ST.long || absent(ctx.cell))
    return null
  const { q, b } = quotes(ctx.cell)
  if (ctx.state === ST.loading) {
    if (!q.length) return null
    const p = el("p", "s-busyline")
    p.setAttribute("role", "status")
    p.append(el("span", "s-spin"), el("span", "", q[0]))
    return p
  }
  if (ctx.state === ST.empty) return null
  if (ctx.state === ST.success) return null
  const tone = STATE_TONE[keyOf(ctx.state)] ?? "info"
  const t = ctx.state === ST.demo ? (b[0] ?? q[0]) : (q[0] ?? b[0])
  if (!t) return null
  const rest = ctx.state === ST.demo ? q.filter((x) => x !== t) : q.slice(1)
  /** @type {Part[] | undefined} */
  let act
  if (ctx.state === ST.error)
    act = [{ k: "button", t: D.parts.copy.retry, v: "secondary", sz: "sm" }]
  const e = part({
    k: "banner",
    tone,
    t,
    d: rest.join(" · ") || undefined,
    act,
    v: ctx.state === ST.demo ? "band" : undefined,
  })
  if (e instanceof HTMLElement) e.dataset.auto = ""
  return e
}

/** 명세 칸에서 만든 상태 띠와 같은 글의 띠가 영역(상태 조건 · 덮음)으로도 그려졌으면 만든 쪽을 뺀다 — 화면 자료가 더 자세함 @param {HTMLElement} frame */
function dropTwice(frame) {
  const text = (/** @type {Element} */ b) =>
    (b.querySelector(".s-bt2")?.textContent ?? "").trim()
  const drawn = new Set(
    [...frame.querySelectorAll(".s-banner:not([data-auto])")].map(text),
  )
  for (const b of frame.querySelectorAll(".s-banner[data-auto]"))
    if (drawn.has(text(b))) b.remove()
}

/** 성공 알림(화면 아래 · 창이 있으면 창 안 띠) @param {Ctx} ctx @returns {string | null} */
function successText(ctx) {
  if (ctx.state !== ST.success || absent(ctx.cell)) return null
  const { q } = quotes(ctx.cell)
  return q[0] ?? null
}

/** 셸(위 막대 · 레일 · 아래 탭) @param {Shell} shell @param {HTMLElement} frame @param {Ctx} ctx */
function chrome(shell, frame, ctx) {
  if (shell.top.length) {
    const top = el("header", "w-top")
    frame.append(top)
    regions(shell.top, ctx, top)
    if (!top.childElementCount) top.dataset.empty = ""
  }
  if (shell.rail.length) {
    const rail = el("nav", "w-rail")
    frame.append(rail)
    regions(shell.rail, ctx, rail)
  }
  if (shell.tabs?.length) {
    const tabs = el("nav", "w-tabs")
    frame.append(tabs)
    regions(shell.tabs, ctx, tabs)
  }
}

/** 위에 뜨는 창 @param {Overlay} o @param {Ctx} ctx @param {string | null} ok */
function overlay(o, ctx, ok) {
  const wrap = el("div", "w-ov")
  wrap.dataset.kind = o.kind
  if (o.from) wrap.dataset.from = ""
  if (o.at) wrap.dataset.at = o.at
  if (o.size) wrap.dataset.size = o.size
  const win = el("section", "w-win s-win")
  win.setAttribute("role", o.kind === "toast" ? "status" : "dialog")
  win.setAttribute("aria-label", o.name)
  const inner = { ...ctx, inOverlay: true }
  const banner = stateBanner(inner)
  if (banner && ctx.focus === "overlay") win.append(banner)
  if (ok && ctx.focus === "overlay")
    win.append(part({ k: "banner", tone: "success", t: ok }))
  regions(o.regions, inner, win)
  // kriedombu-ui 창 슬롯 이름 — 창 · 서랍은 서피스 아닌 겉(「창 › 경고」만 허용 — KUI_OVERLAYS) · 말풍선 · 명령 메뉴 · 알림은 서피스가 아닌 kui 슬롯(popover · toast)
  const slot = /** @type {Record<string, string>} */ ({
    drawer: "drawer",
    sheet: "bottom-sheet",
    popover: "popover",
    palette: "popover",
    toast: "toast",
  })[o.kind]
  if (slot) win.dataset.slot = slot
  else if (o.kind === "dialog")
    win.dataset.slot = win.querySelector(
      ".s-field, .s-fields, .s-radios, .s-check",
    )
      ? "form-dialog"
      : "confirm-dialog"
  wrap.append(win)
  return wrap
}

/** 성공 알림 창(아래) @param {string} t */
function toast(t) {
  const wrap = el("div", "w-ov")
  wrap.dataset.kind = "toast"
  const win = el("section", "w-win s-win s-toast")
  win.setAttribute("role", "status")
  win.setAttribute("aria-label", t)
  win.dataset.slot = "toast"
  win.append(icon("circle-check"), el("p", "", t))
  wrap.append(win)
  return wrap
}

/** @param {Opts} o */
function render(o) {
  const root = /** @type {HTMLElement} */ (document.getElementById("sian"))
  root.replaceChildren()
  delete root.dataset.errors
  const s = D.data.screens.find((x) => x.id === o.id)
  if (!s) {
    root.append(el("p", "s-hint", `${D.parts.labels.missing} ${o.id}`))
    root.dataset.missing = ""
    return
  }
  const look = D.parts.sian[o.s] ?? D.parts.sian.a
  const html = document.documentElement
  html.dataset.theme = o.theme
  html.dataset.sian = o.s
  html.dataset.density = look.density
  html.dataset.radius = look.radius
  if (o.mark) html.dataset.mark = ""
  else delete html.dataset.mark
  document.title = `${o.s.toUpperCase()} · ${s.id} ${s.name} · ${o.state}`

  /** @type {string[]} */
  const errors = []
  const lay = layout(D.data, s, errors)
  const cell = (D.states[s.id] ?? {})[o.state] ?? ""
  // 상태 조건(when)을 넘어 늘 보이는 영역 — 하위 화면이 짚은 부분(marks · 더함 · 바꿈)만. 바탕 화면의 강조(m)는 조건을 따름
  /** @type {Set<string>} */
  const marked = new Set(s.marks ?? [])
  const walkMark = (/** @type {Region} */ r) => {
    if (r.n) marked.add(r.n)
    r.row?.forEach(walkMark)
  }
  s.add?.forEach((a) => walkMark(a.r))
  s.replace?.forEach((a) => walkMark(a.r))
  /** @type {Ctx} */
  const ctx = {
    ids: chain(s),
    state: o.state,
    cell: o.state === ST.base || o.state === ST.long ? "" : cell,
    focus: s.overlay && s.overlay.kind !== "toast" ? "overlay" : lay.focus,
    emptyDone: false,
    inOverlay: false,
    marked,
    // 강조(marked)가 상태 조건을 넘는 것은 바탕에서 물려받은 영역뿐 — 스스로 넣은 영역 · 그 화면 ID로 덮은 부품은 when을 따른다
    added: addedBy(s),
    col: "",
    oneCol: lay.cols.length === 1,
    emptied: new Set(),
  }

  // 머리 줄 — 화면 · 시안 · 상태 · 명세 칸 글(판정용 · 실제 화면에는 없음)
  const cap = el("header", "w-cap s-cap")
  cap.append(
    el("strong", "", `${look.name} · ${s.id} · ${s.name} · ${o.state}`),
  )
  if (o.state !== ST.base && o.state !== ST.long)
    cap.append(
      el("p", "w-b", absent(cell) ? `${D.parts.labels.absent} ${cell}` : cell),
    )
  if (o.state === ST.long) cap.append(el("p", "w-b", D.parts.labels.long))

  // 로그인으로 보내는 상태(세션 없음 · 만료)는 로그인 화면을 그린다
  if (ctx.cell.includes(D.parts.copy.toLogin) && s.id !== "SC-1") {
    const login = /** @type {Screen} */ (
      D.data.screens.find((x) => x.id === "SC-1")
    )
    root.append(
      cap,
      frameOf(
        login,
        { ...ctx, ids: ["SC-1"], cell: "", state: ST.base },
        errors,
        D.parts.copy.login,
      ),
    )
  } else root.append(cap, frameOf(s, ctx, errors, null))
  fitOverlay(root)

  // 모르는 꼴 · 없는 부품 · 없는 아이콘은 찍기 검사가 막는다
  for (const e of root.querySelectorAll(
    ":is([data-missing], [data-unknown]):not(svg)",
  ))
    errors.push(
      `${D.parts.labels.part} ${e instanceof HTMLElement ? (e.dataset.missing ?? e.textContent) : ""}`,
    )
  for (const e of root.querySelectorAll("svg[data-missing]"))
    errors.push(
      `${D.parts.labels.icon} ${e instanceof SVGElement ? e.dataset.i : ""}`,
    )
  if (errors.length) {
    root.dataset.errors = errors.join(" · ")
    cap.append(
      el("p", "w-split", `${D.parts.labels.errors} ${errors.join(" · ")}`),
    )
  }
}

/** 틀 하나 @param {Screen} s @param {Ctx} ctx @param {string[]} errors @param {string | null} notice @returns {HTMLElement} */
function frameOf(s, ctx, errors, notice) {
  const lay = layout(D.data, s, errors)
  const frame = el("div", "w-frame")
  frameName = lay.frame
  frame.dataset.frame = lay.frame
  frame.dataset.focus = lay.focus
  if (lay.width) frame.dataset.width = lay.width
  if (lay.closed) frame.dataset.closed = ""
  if (lay.shell) chrome(lay.shell, frame, ctx)
  const body = el("div", "w-body")
  body.dataset.cols = String(lay.cols.length)
  frame.append(body)
  const ok = successText(ctx)
  const banner = notice
    ? part({ k: "banner", tone: "warning", t: notice })
    : ctx.focus !== "overlay"
      ? stateBanner(ctx)
      : null
  for (const c of lay.cols) {
    const col = el("div", "w-col")
    col.dataset.key = c.key
    if (c.name) col.setAttribute("aria-label", c.name)
    if (c.w) col.style.setProperty("--w", String(Math.max(1, Math.round(c.w))))
    body.append(col)
    if (banner && (c.key === lay.focus || lay.cols.length === 1))
      col.append(banner)
    ctx.col = c.key
    // 닫힌 위젯은 창을 그리지 않는다(영역은 여는 단추 — 아래)
    if (!(lay.frame === "widget" && lay.closed)) regions(c.regions, ctx, col)
    // 위젯 · 모바일의 상태 띠는 머리(첫 영역) 아래(판정 W9a-8)
    if (
      banner &&
      (lay.frame === "widget" || lay.frame === "mobile") &&
      banner.parentElement === col &&
      banner.nextElementSibling
    )
      banner.nextElementSibling.after(banner)
  }
  if (lay.frame === "widget") {
    const shop = el("div", "w-shop s-shop")
    shop.setAttribute("aria-hidden", "true")
    for (const p of D.parts.shop ?? []) shop.append(part(p))
    frame.insertBefore(shop, body)
  }
  if (lay.launcher) {
    frame.dataset.launcher = ""
    const launch = /** @type {HTMLButtonElement} */ (
      el("button", "w-launch s-launch")
    )
    launch.type = "button"
    launch.setAttribute("aria-label", D.parts.copy.launcher)
    // 창이 열린 위젯만 × — 닫힌 위젯 · 쇼핑몰 쪽(창 없음)은 말풍선
    const open = lay.frame === "widget" && !lay.closed
    launch.append(icon(open ? "x" : "message-circle"))
    // 닫힌 위젯의 영역(여는 단추)은 이 단추 자체 — 그 부품의 상태(로딩 끔 · 오류 숨김)를 단추에 건다
    if (lay.frame === "widget" && lay.closed) {
      const r = lay.cols[0]?.regions[0]
      const p = r?.n ? spec(ctx.ids, r.n) : undefined
      const v = p ? variant(p, ctx) : undefined
      if (v === null) launch.hidden = true
      else if (v?.dis) launch.disabled = true
    }
    frame.append(launch)
  }
  const flat = lay.frame === "widget" || lay.frame === "mobile"
  if (s.overlay) (flat ? body : frame).append(overlay(s.overlay, ctx, ok))
  else if (ok) (flat ? body : frame).append(toast(ok))
  if (s.overlay?.from) {
    const name = s.overlay.from
    const hit = [...frame.querySelectorAll("[data-n]")].find(
      (e) => e instanceof HTMLElement && e.dataset.n === name,
    )
    if (hit instanceof HTMLElement)
      hit.style.setProperty("anchor-name", "--w-from")
    else errors.push(`from ${name}`)
  }
  dropTwice(frame)
  // 위젯 틀 안 메시지는 손님이 보는 쪽(sian.css의 data-v="widget")
  if (lay.frame === "widget")
    for (const m of frame.querySelectorAll(".s-msgs"))
      if (m instanceof HTMLElement) m.dataset.v = "widget"
  return frame
}

/** 틀(뒤 화면)이 창보다 짧으면(로딩 뼈대 등) 틀을 창 끝까지 늘인다 — 창이 틀 밖으로 나가 잘려 보이지 않게. 길이는 1px 토큰 배수(--s-ovh) @param {HTMLElement} root */
function fitOverlay(root) {
  const frame = root.querySelector(".w-frame")
  if (!(frame instanceof HTMLElement)) return
  const top = frame.getBoundingClientRect().top
  let need = 0
  for (const w of frame.querySelectorAll(".w-ov:not([data-kind=toast]) .w-win"))
    need = Math.max(need, w.getBoundingClientRect().bottom - top)
  if (need > frame.getBoundingClientRect().height)
    frame.style.setProperty("--s-ovh", String(Math.ceil(need)))
}

/** 주소 칸 → 그리기 칸 @returns {Opts} */
function opts() {
  const q = new URLSearchParams(location.search)
  return {
    id: q.get("id") ?? "SH-1",
    s: q.get("s") ?? "a",
    state: q.get("state") ?? D.parts.states[0],
    theme: q.get("theme") ?? "light",
    mark: q.get("mark") === "1",
  }
}

/** 목록 쪽 @param {HTMLElement} root */
function index(root) {
  document.title = D.parts.labels.index
  root.append(el("h1", "w-cap", D.parts.labels.index))
  const list = el("ol", "w-list")
  for (const s of D.data.screens) {
    const li = el("li")
    for (const k of Object.keys(D.parts.sian)) {
      const a = el("a", "", `${k.toUpperCase()} `)
      a.setAttribute("href", `sian.html?id=${encodeURIComponent(s.id)}&s=${k}`)
      li.append(a)
    }
    li.append(el("span", "", `${s.id} · ${s.name}`))
    list.append(li)
  }
  root.append(list)
}

async function main() {
  const base = new URL(".", import.meta.url)
  const [data, parts, states, icons] = await Promise.all(
    ["../wire/screens.json", "parts.json", "states.json", "icons.json"].map(
      (f) =>
        fetch(new URL(f, base), { cache: "no-store" }).then((r) => r.json()),
    ),
  )
  D = { data, parts, states }
  ST_KEYS.forEach((k, i) => (ST[k] = parts.states[i]))
  setIcons(icons)
  const root = /** @type {HTMLElement} */ (
    document.getElementById("sian") ?? document.getElementById("sian-index")
  )
  if (root.id === "sian-index") index(root)
  else {
    render(opts())
    // 찍기 도구가 새로 불러오지 않고 다시 그린다
    Object.assign(window, {
      sianRender: (/** @type {Partial<Opts>} */ o) =>
        render({ ...opts(), ...o }),
    })
  }
  root.removeAttribute("aria-busy")
}

main()
