// SH-1 인박스 껍데기 · SC-2 문의 목록 · SC-3 대화 상세 · SC-3.6 상태 바꾸기(순서 B3 · 시안 C · 계획 3-D)
// 틀 · 부품은 시안과 같은 파일(src/public/ui — 결정 D-034)이고, 여기서는 API 자료를 부품 꼴로 바꿔 그리고 동작을 붙인다.
// 뒤 순서가 더하는 영역(보기 · 라벨 · 태그 · 기한 · 옆 패널 · 메모 · 답변 후보 …)은 그 순서가 그린다(설계 결정 S6)
import { COPY } from "../../copy.js"
import { el, part, setIcons, toastWin } from "../ui/parts.js"
import {
  api,
  clock,
  dayOf,
  messageOf,
  newClientId,
  sameDay,
  timeOf,
} from "./lib.js"

const T = COPY.inbox
/** @typedef {"waiting" | "in_progress" | "done"} Status */
/** @typedef {"web" | "store" | "email"} Channel */
/** @typedef {{ id: string, channel: Channel, status: Status, customer: string, preview: string, lastMessageAt: string, unread: number }} Summary */
/** @typedef {{ id: string, author: "customer" | "agent" | "auto", agentName: string | null, body: string, createdAt: string }} Message */
/** @typedef {Summary & { messages: Message[] }} Conversation */

const STATUSES = /** @type {Status[]} */ (["waiting", "in_progress", "done"])
const TABS = /** @type {const} */ (["waiting", "in_progress", "done", "all"])
const CHANNELS = /** @type {Channel[]} */ (["web", "store", "email"])
const STATUS_TONE = { waiting: "warning", in_progress: "info", done: "success" }
const STATUS_ICON = {
  waiting: "circle-dashed",
  in_progress: "circle-dot",
  done: "circle-check",
}
const CHANNEL_ICON = { web: "message-circle", store: "store", email: "mail" }
/** 알림이 저절로 사라지기까지(ms) — 닫기 단추로도 닫힘 */
const TOAST_MS = 5000
/** 답장 글 상한 — 서버 입력 검사와 같음(api.md) */
const BODY_MAX = 2000

const state = {
  /** @type {(typeof TABS)[number]} */ tab: "waiting",
  /** @type {Channel | null} */ channel: null,
  /** @type {Summary[]} */ items: [],
  /** @type {string | null} */ cursor: null,
  /** @type {string | null} */ openId: null,
  /** @type {Conversation | null} */ conv: null,
  /** 대화마다 쓰던 글 — 서버 상태와 따로(screens.md 「쓰던 글」) @type {Map<string, string>} */
  drafts: new Map(),
  /** 목록 · 대화 요청 차례(늦게 온 옛 응답이 새 화면을 덮지 않게) */
  listSeq: 0,
  convSeq: 0,
}

/** @type {Record<string, HTMLElement>} */
const $ = {}

// ───── 그리기 도우미 ─────

/** 상태 알약 @param {Status} s */
const statusBadge = (s) =>
  part({ k: "badge", tone: STATUS_TONE[s], t: T.status[s] })

/** 채널 아이콘(접근 이름) @param {Channel} c */
const channelGlyph = (c) =>
  part({ k: "glyph", i: CHANNEL_ICON[c], t: T.channel[c] })

/** 안의 요소(꼭 있음) @param {Element} root @param {string} sel */
const sub = (root, sel) => /** @type {HTMLElement} */ (root.querySelector(sel))

/** 띠 글 아래에 동작 단추(kui Alert — 동작은 글 아래) @param {Element} banner @param {Element} act */
function withAct(banner, act) {
  sub(banner, ".s-bb").append(act)
  return banner
}

/** 같은 자리에 하나만 — 띠 · 빈 상태 칸 @param {HTMLElement} slot @param {Element | null} e */
const put = (slot, e) => slot.replaceChildren(...(e ? [e] : []))

/** 알림(아래) — 상태 바꿈 성공 @param {string} t */
function toast(t) {
  $.frame.querySelector(":scope > .w-ov[data-kind='toast']")?.remove()
  const t0 = toastWin(t, undefined, T.close)
  $.frame.append(t0)
  const close = () => t0.remove()
  t0.querySelector(".s-ibtn")?.addEventListener("click", close)
  setTimeout(close, TOAST_MS)
}

/**
 * 여는 단추에 붙는 말풍선(창 꼴 popover · 안에 메뉴) — Esc · 바깥 누름 · 초점이 나가면 닫고 연 단추로 초점을 돌린다(공통 디자인 규칙 11)
 * 자리는 anchor positioning 없이 감싼 칸 기준(app.css) · 오른쪽으로 넘치면 끝을 맞춤(data-flip)
 * @param {HTMLElement} anchor 감싼 칸(.a-anchor) @param {HTMLButtonElement} opener @param {string} label @param {() => Element[]} build
 */
function popover(anchor, opener, label, build) {
  opener.setAttribute("aria-haspopup", "dialog")
  opener.setAttribute("aria-expanded", "false")
  /** @type {HTMLElement | null} */
  let wrap = null
  const close = (/** @type {boolean} */ back = true) => {
    if (!wrap) return
    // 먼저 비움 — 초점이 든 창을 떼면 focusout이 다시 close를 부름
    const w = wrap
    wrap = null
    w.remove()
    opener.setAttribute("aria-expanded", "false")
    document.removeEventListener("pointerdown", outside, true)
    if (back) opener.focus()
  }
  const outside = (/** @type {Event} */ e) => {
    if (!anchor.contains(/** @type {Node} */ (e.target))) close(false)
  }
  const open = () => {
    wrap = el("div", "w-ov")
    wrap.dataset.kind = "popover"
    wrap.dataset.from = ""
    const win = el("section", "w-win s-win")
    win.setAttribute("role", "dialog")
    win.setAttribute("aria-label", label)
    win.dataset.slot = "popover"
    win.append(...build())
    wrap.append(win)
    anchor.append(wrap)
    opener.setAttribute("aria-expanded", "true")
    // 넘치면 끝 맞춤 — 그린 뒤 한 번 잼
    const box = win.getBoundingClientRect()
    if (box.right > document.documentElement.clientWidth)
      anchor.dataset.flip = ""
    else delete anchor.dataset.flip
    document.addEventListener("pointerdown", outside, true)
    menuKeys(win, close)
    win.addEventListener("focusout", (e) => {
      if (!win.contains(/** @type {Node | null} */ (e.relatedTarget)))
        close(false)
    })
    const first = /** @type {HTMLElement | null} */ (
      win.querySelector("[role^='menuitem']:not([aria-disabled='true'])")
    )
    ;(first ?? win).focus()
  }
  opener.addEventListener("click", () => (wrap ? close() : open()))
  return { close: () => close(), isOpen: () => !!wrap }
}

/** 메뉴 항목 — 위아래 화살표로 옮기고 Enter · Space로 누름 · Esc로 닫음 @param {HTMLElement} win @param {() => void} close */
function menuKeys(win, close) {
  win.addEventListener("keydown", (e) => {
    const items = /** @type {HTMLElement[]} */ ([
      ...win.querySelectorAll("[role^='menuitem']:not([aria-disabled='true'])"),
    ])
    const i = items.indexOf(/** @type {HTMLElement} */ (document.activeElement))
    if (e.key === "Escape") {
      e.preventDefault()
      close()
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      const d = e.key === "ArrowDown" ? 1 : -1
      items[(i + d + items.length) % items.length]?.focus()
    } else if ((e.key === "Enter" || e.key === " ") && i >= 0) {
      e.preventDefault()
      items[i].click()
    }
  })
}

/** 메뉴 항목에 누름 동작 @param {Element} menu @param {(li: HTMLElement, i: number) => void} fn */
function onItems(menu, fn) {
  menu.querySelectorAll("[role^='menuitem']").forEach((li, i) =>
    li.addEventListener("click", () => {
      if (li.getAttribute("aria-disabled") !== "true")
        fn(/** @type {HTMLElement} */ (li), i)
    }),
  )
}

// ───── 껍데기(SH-1) ─────

/** @param {{ agent: { name: string }, tenant: { name: string } }} session */
function shell(session) {
  const frame = el("div", "w-frame")
  frame.dataset.frame = "inbox"
  frame.dataset.focus = "list"
  $.frame = frame

  const logout = () => {
    const b = /** @type {HTMLButtonElement} */ (
      part({ k: "button", v: "ghost", sz: "sm", i: "log-out", t: T.logout })
    )
    // 768 레일은 아이콘만 — 접근 이름은 남김
    b.setAttribute("aria-label", T.logout)
    b.addEventListener("click", async () => {
      b.disabled = true
      b.setAttribute("aria-busy", "true")
      sub(b, ".s-bt").textContent = T.loggingOut
      await api("/api/session/logout", { method: "POST", body: {} })
      location.assign("/login")
    })
    return b
  }

  // 위 막대 — 데모 표시(모든 폭) · 360은 고객사 · 로그아웃도(레일이 없는 폭)
  const top = el("header", "w-top")
  const narrow = el("div", "s-row")
  narrow.dataset.widths = "360"
  narrow.dataset.v = "between"
  narrow.append(
    part({ k: "text", strong: true, i: "store", t: session.tenant.name }),
    logout(),
  )
  top.append(
    part({
      k: "badge",
      tone: "accent",
      i: "flask-conical",
      t: COPY.demo.badge,
    }),
    narrow,
  )

  // 레일(768 이상) — 고객사 · 구역 메뉴 · 내 이름 · 로그아웃
  // 레일은 옆 칸(aside) — 고객사 · 구역 메뉴 · 내 이름 · 로그아웃(랜드마크 안 · axe region)
  const rail = el("aside", "w-rail")
  rail.setAttribute("aria-label", T.railLabel)
  const nav = part({
    k: "nav",
    v: "rail",
    label: T.sections,
    items: [{ i: "inbox", t: T.inquiries, sel: true }],
  })
  nav.querySelector("a")?.setAttribute("href", "/inbox")
  nav.querySelector("a")?.addEventListener("click", (e) => {
    e.preventDefault()
    go("/inbox")
  })
  // 768(아이콘 레일)에서는 얼굴만 보이고 글은 접근 이름으로 남음(parts.css 「레일 768」 · .s-row 안 글)
  const railRow = (/** @type {any} */ face, /** @type {string} */ t) => {
    const r = el("div", "s-row")
    r.append(
      part({ k: "avatar", sz: "s", ...face }),
      part({ k: "text", strong: true, t }),
    )
    return r
  }
  const me = railRow({ t: session.agent.name }, session.agent.name)
  me.classList.add("a-me")
  rail.append(railRow({ i: "store" }, session.tenant.name), nav, me, logout())

  // 본문(main) 안에 목록 · 대화 칸 — 360에서 한 칸만 보여도 main은 하나(axe landmark-one-main)
  const body = el("main", "w-body")
  body.dataset.cols = "2"
  const list = el("section", "w-col")
  list.dataset.key = "list"
  list.setAttribute("aria-label", T.listLabel)
  const main = el("section", "w-col")
  main.dataset.key = "main"
  main.setAttribute("aria-label", T.convLabel)
  // 쪽 제목(h1) — 눈에는 레일 · 머리가 대신함(axe page-has-heading-one · 칸 흐름 밖 .s-sr)
  body.append(el("h1", "s-sr", T.product), list, main)
  frame.append(top, rail, body)
  $.list = list
  $.main = main
  listColumn()
  return frame
}

// ───── 목록(SC-2) ─────

function listColumn() {
  const head = el("div", "s-row")
  const filterBtn = /** @type {HTMLButtonElement} */ (
    part({ k: "icon", i: "list-filter", t: T.filter })
  )
  const anchor = el("span", "a-anchor")
  anchor.append(filterBtn)
  $.filterBtn = filterBtn
  const pop = popover(anchor, filterBtn, T.filter, () => {
    const opts = [null, ...CHANNELS]
    const m = part({
      k: "menu",
      title: T.filterTitle,
      items: opts.map((c) => ({
        t: c ? T.channel[c] : T.channel.all,
        i: c ? CHANNEL_ICON[c] : "inbox",
        check: true,
        sel: state.channel === c,
      })),
    })
    onItems(m, (_li, i) => {
      pop.close()
      setFilter(state.tab, opts[i])
    })
    return [m]
  })
  head.append(part({ k: "title", lv: 2, t: T.listTitle }), anchor)

  const tabs = part({
    k: "tabs",
    label: T.statusTabs,
    sel: TABS.indexOf(state.tab),
    items: TABS.map((t) => T.status[t]),
  })
  const panel = el("div", "s-items")
  panel.id = "a-list"
  panel.setAttribute("role", "tabpanel")
  panel.tabIndex = -1

  const notice = el("div", "a-slot")
  const more = el("div", "a-slot")
  $.tabs = /** @type {HTMLElement} */ (tabs)
  $.rows = panel
  $.listNotice = notice
  $.more = more
  tabButtons(tabs, panel)
  $.list.append(head, tabs, notice, panel, more)
}

/** 상태 탭 — 고르면 바로 거름 · 좌우 화살표로 옮김(roving tabindex) @param {Element} tabs @param {HTMLElement} panel */
function tabButtons(tabs, panel) {
  const all = /** @type {HTMLButtonElement[]} */ ([
    ...tabs.querySelectorAll("[role='tab']"),
  ])
  all.forEach((b, i) => {
    b.type = "button"
    b.id = `a-tab-${TABS[i]}`
    b.setAttribute("aria-controls", panel.id)
    b.addEventListener("click", () => setFilter(TABS[i], state.channel))
    b.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return
      e.preventDefault()
      const j =
        (i + (e.key === "ArrowRight" ? 1 : -1) + all.length) % all.length
      all[j].focus()
      setFilter(TABS[j], state.channel)
    })
  })
  markTab()
}

function markTab() {
  const all = /** @type {HTMLButtonElement[]} */ ([
    ...$.tabs.querySelectorAll("[role='tab']"),
  ])
  all.forEach((b, i) => {
    const on = TABS[i] === state.tab
    b.setAttribute("aria-selected", on ? "true" : "false")
    b.tabIndex = on ? 0 : -1
    if (on) $.rows.setAttribute("aria-labelledby", b.id)
  })
  // 거른 채널은 단추 이름에(눈으로는 점)
  const name = state.channel
    ? `${T.filter} · ${T.channel[state.channel]}`
    : T.filter
  $.filterBtn.setAttribute("aria-label", name)
  $.filterBtn.title = name
  $.filterBtn.querySelector(".s-dot")?.remove()
  if (state.channel) {
    const d = el("span", "s-dot")
    d.dataset.tone = "accent"
    $.filterBtn.append(d)
  }
}

/** @param {(typeof TABS)[number]} tab @param {Channel | null} channel */
function setFilter(tab, channel) {
  state.tab = tab
  state.channel = channel
  markTab()
  loadList(false)
}

/** 목록 받기 — 처음이면 자리 표시 · 더 보기면 뒤에 붙임 @param {boolean} append */
async function loadList(append) {
  const seq = ++state.listSeq
  const q = new URLSearchParams()
  if (state.tab !== "all") q.set("status", state.tab)
  if (state.channel) q.set("channel", state.channel)
  if (append && state.cursor) q.set("cursor", state.cursor)
  put($.listNotice, null)
  if (!append) {
    $.rows.setAttribute("aria-busy", "true")
    $.rows.replaceChildren(part({ k: "skeleton", v: "items", l: 4 }))
    put($.more, null)
  } else moreBusy(true)
  const r = await api(`/api/inbox/conversations?${q}`)
  if (seq !== state.listSeq) return
  $.rows.removeAttribute("aria-busy")
  if (r.status !== 200) {
    if (!append) $.rows.replaceChildren()
    else moreBusy(false)
    const retry = /** @type {HTMLButtonElement} */ (
      part({ k: "button", v: "secondary", sz: "sm", t: T.retry })
    )
    retry.addEventListener("click", () => loadList(append))
    put(
      $.listNotice,
      withAct(part({ k: "banner", tone: "danger", t: T.listFailed }), retry),
    )
    return
  }
  /** @type {Summary[]} */
  const items = r.data.items
  state.items = append ? [...state.items, ...items] : items
  state.cursor = r.data.nextCursor
  drawRows()
}

/** @param {boolean} busy */
function moreBusy(busy) {
  const b = /** @type {HTMLButtonElement | null} */ (
    $.more.querySelector("button")
  )
  if (!b) return
  b.disabled = busy
  b.toggleAttribute("aria-busy", busy)
  sub(b, ".s-bt").textContent = busy ? T.loadingMore : T.more
}

function drawRows() {
  if (!state.items.length) {
    const filtered = state.tab !== "all" || state.channel !== null
    /** @type {any[]} */
    const act = []
    const e = part({
      k: "empty",
      i: filtered ? "list-filter" : "inbox",
      t: filtered ? T.emptyFiltered : T.emptyAll,
      act: filtered
        ? [{ k: "button", v: "secondary", sz: "sm", t: T.clearFilter }]
        : act,
    })
    e.querySelector("button")?.addEventListener("click", () =>
      setFilter("all", null),
    )
    $.rows.replaceChildren(e)
    put($.more, null)
    return
  }
  $.rows.replaceChildren(...state.items.map(rowOf))
  if (state.cursor) {
    const b = /** @type {HTMLButtonElement} */ (
      part({ k: "button", v: "secondary", t: T.more })
    )
    b.addEventListener("click", () => loadList(true))
    put($.more, b)
  } else put($.more, null)
}

/** 대화 줄 하나 — 누르면 그 대화(주소가 바뀜) @param {Summary} c */
function rowOf(c) {
  const a = el("a", "s-item")
  a.setAttribute("href", `/inbox/c/${c.id}`)
  a.dataset.id = c.id
  if (c.id === state.openId) a.setAttribute("aria-current", "true")
  const first = el("div", "s-row")
  first.append(part({ k: "avatar", t: c.customer, sz: "s" }))
  if (c.unread > 0)
    first.append(part({ k: "dot", tone: "accent", t: T.unread }))
  first.append(
    channelGlyph(c.channel),
    part({ k: "text", strong: true, t: c.customer }),
    part({ k: "text", tone: "muted", size: "x", t: clock(c.lastMessageAt) }),
  )
  const pills = el("div", "s-row")
  pills.append(statusBadge(c.status))
  a.append(first, part({ k: "text", t: c.preview }), pills)
  a.addEventListener("click", (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    go(`/inbox/c/${c.id}`)
  })
  return a
}

/** 목록 줄 하나만 다시(상태 · 안 읽음이 바뀜) @param {Summary} c */
function redrawRow(c) {
  const i = state.items.findIndex((x) => x.id === c.id)
  if (i < 0) return
  state.items[i] = { ...state.items[i], ...c }
  const old = $.rows.querySelector(`[data-id="${c.id}"]`)
  old?.replaceWith(rowOf(state.items[i]))
}

// ───── 대화(SC-3) ─────

function noneSelected() {
  put(
    $.main,
    part({ k: "empty", i: "messages-square", t: T.noneTitle, d: T.noneHint }),
  )
}

/** 대화 열기 — 머리는 목록 줄로 먼저 · 메시지는 자리 표시 · 답장 칸은 바로 씀 @param {string} id @param {boolean} focus */
async function openConversation(id, focus) {
  const seq = ++state.convSeq
  state.openId = id
  state.conv = null
  markRow(id)
  const known = state.items.find((x) => x.id === id) ?? null
  drawConversation(id, known)
  if (focus)
    /** @type {HTMLElement | null} */ ($.main.querySelector("h2"))?.focus()
  const r = await api(`/api/inbox/conversations/${encodeURIComponent(id)}`)
  if (seq !== state.convSeq) return
  if (r.status === 404 || r.status === 400) {
    drawMissing()
    return
  }
  if (r.status !== 200) {
    const retry = /** @type {HTMLButtonElement} */ (
      part({ k: "button", v: "secondary", sz: "sm", t: T.retry })
    )
    retry.addEventListener("click", () => openConversation(id, false))
    put(
      $.convNotice,
      withAct(part({ k: "banner", tone: "danger", t: T.convFailed }), retry),
    )
    $.msgs.replaceChildren()
    return
  }
  /** @type {Conversation} */
  const conv = r.data
  state.conv = conv
  $.reply
    .querySelector("textarea")
    ?.setAttribute("placeholder", T.replyHint(conv.customer))
  const hadFocus = $.main.contains(document.activeElement)
  drawHead(conv)
  drawMessages(conv)
  redrawRow({ ...conv, unread: 0 })
  if (hadFocus && document.activeElement === document.body)
    /** @type {HTMLElement | null} */ ($.main.querySelector("h2"))?.focus()
}

/** 없는 대화 · 다른 고객사 대화(404) */
function drawMissing() {
  const back = backButton()
  const e = part({ k: "empty", i: "search", t: T.notFound, d: T.notFoundHint })
  $.main.replaceChildren(back, e)
}

function backButton() {
  const b = /** @type {HTMLButtonElement} */ (
    part({ k: "icon", i: "arrow-left", t: T.back })
  )
  b.dataset.widths = "360"
  b.addEventListener("click", () => go("/inbox"))
  return b
}

/**
 * 대화 칸 뼈대 — 머리 · 알림 칸 · 메시지 줄 · 답장 칸. 답장 칸은 한 번만 만들어 쓰던 글을 지킴
 * @param {string} id @param {Summary | null} known
 */
function drawConversation(id, known) {
  const head = el("div", "a-head")
  const notice = el("div", "a-slot")
  const msgs = el("div", "a-msgs")
  // 768 이상은 메시지 줄만 스크롤하는 칸 — 키보드로 닿아 화살표로 스크롤(axe scrollable-region-focusable)
  msgs.tabIndex = 0
  msgs.append(part({ k: "skeleton", l: 4 }))
  msgs.setAttribute("aria-busy", "true")
  $.head = head
  $.convNotice = notice
  $.msgs = msgs
  $.reply = replyBox(id, known)
  $.main.replaceChildren(head, notice, msgs, $.reply)
  drawHead(known)
}

/** 머리 — 뒤로(360) · 손님 이름 · 상태 단추 · 채널 @param {Summary | null} c */
function drawHead(c) {
  const row1 = el("div", "s-row")
  const h = part({
    k: "title",
    lv: 2,
    i: c ? CHANNEL_ICON[c.channel] : "message-circle",
    t: c?.customer ?? "",
  })
  h.setAttribute("tabindex", "-1")
  row1.append(backButton(), h)
  if (c) row1.append(statusControl(c))
  const meta = el("div", "s-row")
  if (c)
    meta.append(
      part({ k: "text", tone: "muted", size: "x", t: T.channel[c.channel] }),
      statusBadge(c.status),
    )
  $.head.replaceChildren(row1, meta)
}

/**
 * 상태 단추(SC-3.6) — 나뉜 단추: 앞은 「완료」(완료면 「다시 열기」) · 뒤 ▾는 상태 고르기 말풍선
 * @param {Summary} c
 */
function statusControl(c) {
  const anchor = el("div", "a-anchor")
  const wrap = el("div", "s-btns")
  wrap.dataset.v = "attached"
  const quickTo = /** @type {Status} */ (
    c.status === "done" ? "waiting" : "done"
  )
  const quick = /** @type {HTMLButtonElement} */ (
    part({
      k: "button",
      v: "secondary",
      sz: "sm",
      i: STATUS_ICON[quickTo],
      t: c.status === "done" ? T.reopen : T.status.done,
    })
  )
  quick.addEventListener("click", () => changeStatus(c.id, quickTo, quick, 0))
  const caret = /** @type {HTMLButtonElement} */ (
    part({ k: "button", v: "secondary", sz: "sm", i: "chevron-down" })
  )
  caret.setAttribute("aria-label", T.changeStatus)
  caret.title = T.changeStatus
  wrap.append(quick, caret)
  anchor.append(wrap)
  const pop = popover(anchor, caret, T.statusMenu, () => {
    const now = part({
      k: "row",
      items: [
        { k: "text", tone: "muted", size: "x", t: T.statusNow },
        { k: "badge", tone: STATUS_TONE[c.status], t: T.status[c.status] },
      ],
    })
    const m = part({
      k: "menu",
      items: STATUSES.map((s) => ({
        i: STATUS_ICON[s],
        t: T.status[s],
        d: s === c.status ? T.statusNow : undefined,
        dis: s === c.status,
      })),
    })
    const err = el("div", "a-slot")
    onItems(m, async (li, i) => {
      const name = /** @type {HTMLElement} */ (li.querySelector(".s-mn"))
      const before = name.textContent
      name.textContent = T.changing
      li.setAttribute("aria-busy", "true")
      const ok = await changeStatus(c.id, STATUSES[i], null, 1)
      if (ok) {
        pop.close()
        return
      }
      li.removeAttribute("aria-busy")
      name.textContent = before
      put(err, part({ k: "banner", tone: "danger", t: T.statusFailed }))
    })
    return [now, m, err]
  })
  return anchor
}

/**
 * 상태 바꾸기 — 성공이면 머리 · 목록 줄을 서버 값으로 다시 · 알림. 실패면 false
 * 다시 그린 뒤 초점은 같은 자리 단추로(0 앞 단추 · 1 ▾ — 말풍선을 연 단추로 돌아옴)
 * @param {string} id @param {Status} to @param {HTMLButtonElement | null} busy 누른 단추(앞 단추일 때) @param {0 | 1} back
 */
async function changeStatus(id, to, busy, back) {
  const label = busy?.querySelector(".s-bt")
  const before = label?.textContent
  if (busy && label) {
    busy.disabled = true
    busy.setAttribute("aria-busy", "true")
    label.textContent = T.changing
  }
  const r = await api(
    `/api/inbox/conversations/${encodeURIComponent(id)}/status`,
    {
      method: "POST",
      body: { status: to },
    },
  )
  if (r.status !== 200) {
    if (busy && label) {
      busy.disabled = false
      busy.removeAttribute("aria-busy")
      label.textContent = before ?? ""
      put(
        $.convNotice,
        part({ k: "banner", tone: "danger", t: T.statusFailed }),
      )
    }
    return false
  }
  put($.convNotice, null)
  if (state.conv?.id === id) {
    state.conv.status = to
    drawHead(state.conv)
    const btns = $.head.querySelectorAll(".a-anchor .s-btn")
    if (btns[back] instanceof HTMLElement) btns[back].focus()
  }
  const row = state.items.find((x) => x.id === id)
  if (row) redrawRow({ ...row, status: to })
  if (r.data?.changed !== false) toast(T.statusChanged(T.status[to]))
  return true
}

/** 메시지 줄 — 날이 바뀌면 날 구분 · 작성자 · 시각 @param {Conversation} c */
function drawMessages(c) {
  /** @type {any[]} */
  const items = []
  /** @type {string | null} */
  let last = null
  for (const m of c.messages) {
    if (!last || !sameDay(last, m.createdAt))
      items.push({ who: "day", t: dayOf(m.createdAt) })
    last = m.createdAt
    if (m.author === "customer")
      items.push({
        who: "guest",
        name: c.customer,
        at: timeOf(m.createdAt),
        t: m.body,
      })
    else if (m.author === "agent")
      items.push({
        who: "agent",
        name: m.agentName ?? T.agent,
        at: timeOf(m.createdAt),
        t: m.body,
      })
    else
      items.push({
        who: "bot",
        name: T.auto,
        av: { k: "avatar", i: "bot", sz: "s" },
        at: timeOf(m.createdAt),
        t: m.body,
      })
  }
  const log = part({ k: "messages", label: T.messages, items })
  $.msgs.removeAttribute("aria-busy")
  $.msgs.replaceChildren(log)
  $.msgs.scrollTop = $.msgs.scrollHeight
}

/**
 * 답장 칸 — 쓰던 글은 대화마다 남김 · Ctrl+Enter(맥 Cmd+Enter)로 보냄 · 실패면 글을 칸에 두고 「다시 보내기」(같은 clientId — 메시지 하나)
 * @param {string} id @param {Summary | null} known
 */
function replyBox(id, known) {
  const box = el("div", "a-reply")
  const field = part({
    k: "field",
    type: "textarea",
    rows: 3,
    ph: known ? T.replyHint(known.customer) : "",
  })
  const ta = /** @type {HTMLTextAreaElement} */ (
    field.querySelector("textarea")
  )
  ta.setAttribute("aria-label", T.reply)
  ta.maxLength = BODY_MAX
  ta.value = state.drafts.get(id) ?? ""
  const err = el("div", "a-slot")
  const send = /** @type {HTMLButtonElement} */ (
    part({ k: "button", v: "primary", i: "send", t: T.send })
  )
  const foot = el("div", "s-row")
  foot.dataset.v = "end"
  foot.append(send)
  /** @type {string | null} */
  let clientId = null
  let busy = false
  const sync = () => {
    send.disabled = busy || !ta.value.trim()
  }
  ta.addEventListener("input", () => {
    state.drafts.set(id, ta.value)
    clientId = null
    sync()
  })
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      if (!send.disabled) submit()
    }
  })
  send.addEventListener("click", () => submit())
  sync()

  async function submit() {
    const body = ta.value.trim()
    if (!body || busy) return
    busy = true
    clientId ??= newClientId()
    const label = /** @type {HTMLElement} */ (send.querySelector(".s-bt"))
    send.setAttribute("aria-busy", "true")
    label.textContent = T.sending
    sync()
    put(err, null)
    const r = await api(
      `/api/inbox/conversations/${encodeURIComponent(id)}/messages`,
      {
        method: "POST",
        body: { body, clientId },
      },
    )
    busy = false
    send.removeAttribute("aria-busy")
    label.textContent = T.send
    if (r.status === 200 || r.status === 201) {
      ta.value = ""
      state.drafts.delete(id)
      clientId = null
      sync()
      ta.focus()
      if (state.conv?.id === id) {
        /** @type {Message} */
        const m = r.data.message
        if (!state.conv.messages.some((x) => x.id === m.id))
          state.conv.messages.push(m)
        // 대기에 답하면 처리 중(서버 규칙 — inbox.js reply)
        if (state.conv.status === "waiting") state.conv.status = "in_progress"
        state.conv.lastMessageAt = m.createdAt
        drawMessages(state.conv)
        drawHead(state.conv)
        redrawRow({
          ...state.conv,
          preview: [...m.body.replace(/\s+/g, " ")].slice(0, 40).join(""),
          unread: 0,
        })
      }
      return
    }
    sync()
    const again = /** @type {HTMLButtonElement} */ (
      part({ k: "button", v: "secondary", sz: "sm", t: T.resend })
    )
    again.addEventListener("click", () => submit())
    put(
      err,
      withAct(
        part({ k: "banner", tone: "danger", t: messageOf(r, T.sendFailed) }),
        again,
      ),
    )
  }

  box.append(field, err, foot)
  return box
}

// ───── 주소 ─────

/** 주소 바꾸기(목록 ↔ 대화) @param {string} path */
function go(path) {
  if (location.pathname !== path) history.pushState(null, "", path)
  route(true)
}

/** 주소대로 — /inbox(고른 대화 없음) · /inbox/c/<ID> @param {boolean} focus */
function route(focus) {
  const m = location.pathname.match(/^\/inbox\/c\/([A-Za-z0-9_-]+)$/)
  if (m) {
    $.frame.dataset.focus = "main"
    document.title = `${T.convLabel} · ${T.product}`
    openConversation(m[1], focus)
    return
  }
  const was = state.openId
  state.openId = null
  state.conv = null
  state.convSeq++
  $.frame.dataset.focus = "list"
  document.title = `${T.listTitle} · ${T.product}`
  markRow(null)
  noneSelected()
  // 360에서 목록으로 돌아오면 보던 줄로 초점
  if (focus && was)
    /** @type {HTMLElement | null} */ (
      $.rows.querySelector(`[data-id="${was}"]`)
    )?.focus()
}

/** @param {HTMLElement} root */
async function main(root) {
  const [icons, s] = await Promise.all([
    fetch("/ui/icons.json").then((r) => r.json()),
    api("/api/session"),
  ])
  setIcons(icons)
  if (s.status !== 200) {
    location.assign("/login")
    return
  }
  root.replaceChildren(shell(s.data))
  root.removeAttribute("aria-busy")
  addEventListener("popstate", () => route(true))
  route(false)
  await loadList(false)
}

/** 고른 줄 표시 @param {string | null} id */
function markRow(id) {
  for (const r of $.rows.querySelectorAll(".s-item")) {
    if (/** @type {HTMLElement} */ (r).dataset.id === id)
      r.setAttribute("aria-current", "true")
    else r.removeAttribute("aria-current")
  }
}

main(/** @type {HTMLElement} */ (document.getElementById("app")))
