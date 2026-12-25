// 채팅 위젯 iframe 안 — SC-8 여는 단추 · SC-8.1 대화 창 · SC-8.2 상태(순서 B4 · 시안 C · 계획 3-D)
// 부품은 시안과 같은 파일(src/public/ui — 결정 D-034). 여기서는 바깥 페이지와의 메시지 · 토큰 · 보내기 · 받기(스트림)를 붙인다.
//   바깥 출처: 주소 조각 #o=<출처>가 문서의 허용 목록에 있고 ancestorOrigins 첫 값과 같을 때만 「확인한 바깥 출처」(README N29)
//     — 맞지 않으면 scs:ready를 보내지 않는다(embed.js가 10초 뒤 단추를 숨김 · E20)
//   메시지: 받는 것은 출처 · 보낸 창 · 꼴 { v: 1, type }을 모두 확인 · 보낼 때는 받는 쪽 출처를 정확히(`*` 없음 — T-33 – T-36)
//   크기: 자기 칸을 잰 값(widget.css .a-probe)을 scs:resize로 — 바깥이 더 좁으면 iframe이 화면 전체가 됨(README N31)
//   토큰: localStorage(쇼핑몰 사이트마다 분할) · 막히면 메모리에만 + 「저장소 막힘」(T-52) · 서버가 모르면 되찾기 한 번 → 실패면 「대화가 복구되지 않았습니다」
//   받기(순서 B5): 스트림이 끝남 · 25초 동안 아무것도 안 옴 · 네트워크 오류 → 1 · 2 · 4 · 8 · 15초(최대) ±20%로 다시 붙고
//     마지막으로 받은 ID를 Last-Event-ID 머리글로(T-78) · 「다시 연결하는 중」 → 15초 간격에 닿은 뒤 셋째 실패부터 「연결하지 못했습니다」(README N34)
//     같은 ID · 마지막 순번 이하 · 다른 세대 이벤트는 그리지 않음(E48 · ui/event-id.js) · 반쪽 덩이는 버림(T-79)
import { COPY } from "../../copy.js"
import { isNewer, parseEventId } from "../ui/event-id.js"
import {
  FAIL_AFTER,
  WATCH_MS,
  retryDelay,
  retryScaleOf,
} from "../ui/reconnect.js"
import { el, part, setIcons } from "../ui/parts.js"
import { dayOf, newClientId, sameDay, timeOf } from "../app/lib.js"

const W = COPY.widget
/** 글 상한 — 서버 입력 검사와 같음(api.md) */
const BODY_MAX = 2000
/** scs:resize · scs:unread 값의 범위(api.md 위젯 메시지 표) */
const SIZE_MAX = 4000
const UNREAD_MAX = 99
/** @typedef {{ id: string, author: "customer" | "agent" | "auto", agentName: string | null, body: string, createdAt: string }} Message */
/** @typedef {{ token: string, conversationId: string }} Auth */
/** @typedef {{ status: number, data: any, retry: number }} Reply */
/** @typedef {{ body: string, st: "sending" | "fail", reason: string, row: HTMLElement | null }} Pending */
/** @typedef {"idle" | "connecting" | "live" | "retry" | "failing" | "lost"} Phase */

const root = document.documentElement
const ORIGINS = (root.dataset.origins ?? "").split(" ").filter(Boolean)
const TENANT = root.dataset.tenant ?? ""
const WIDGET_ID = decodeURIComponent(location.pathname.split("/")[2] ?? "")
const KEY = `scs:${WIDGET_ID}`
/** 다시 붙기 간격 배수 — 서버가 문서에 실음(시험 손잡이 · 운영은 1) */
const RETRY_SCALE = retryScaleOf(root)

/** 저장소 — 쓸 수 없으면 null(메모리에만 · 「저장소 막힘」) @returns {Storage | null} */
function openStore() {
  try {
    const probe = `${KEY}:probe`
    localStorage.setItem(probe, "1")
    localStorage.removeItem(probe)
    return localStorage
  } catch {
    return null
  }
}

const store = openStore()

const state = {
  /** 확인한 바깥 출처(없으면 메시지를 주고받지 않음) @type {string | null} */
  outer: null,
  open: false,
  /** @type {Auth | null} */ auth: null,
  /** 지금 화면의 세대(다른 세대 이벤트는 그리지 않음 — api.md 「화면 규칙」) @type {string | null} */
  generation: null,
  /** idle(스트림 없음) · connecting(처음) · live · retry(다시 연결하는 중) · failing(연결하지 못함) · lost(복구 안 됨) */
  phase: /** @type {Phase} */ ("idle"),
  /** 마지막으로 그린 이벤트 ID(다시 붙을 때 Last-Event-ID) @type {string | null} */
  lastId: null,
  /** 거듭 실패한 수(붙으면 0) */
  failures: 0,
  /** @type {ReturnType<typeof setTimeout> | undefined} */ retryTimer:
    undefined,
  /** @type {ReturnType<typeof setTimeout> | undefined} */ watchdog: undefined,
  /** 준비 중(503) 띠 */
  notReady: false,
  /** 창이 닫힌 동안 받은 상담원 · 자동 답 수 */
  unread: 0,
  /** 연 뒤 토큰이 없으면 되찾기를 한 번만 조용히 */
  triedRecover: false,
  /** 서버가 모른 토큰의 되찾기(같은 토큰에 하나 — 스트림 · 보내기가 함께 401을 받아도) @type {{ auth: Auth | null, done: Promise<boolean> } | null} */
  losing: null,
  /** 토큰이 없을 때 토큰을 정하는 일(첫 글로 새 대화 · 창을 열 때의 되찾기) — 하나씩. 그동안 토큰 없이 보내려는 글은 끝나기를 기다림(T-59 · 결정 D-043) @type {Promise<void> | null} */
  settling: null,
  /** @type {Set<string>} */ seen: new Set(),
  /** @type {string | null} */ lastDay: null,
  /** 보내는 중 · 실패한 글(clientId → 글) @type {Map<string, Pending>} */
  pending: new Map(),
  /** @type {AbortController | null} */ stream: null,
}

/** @type {Record<string, HTMLElement>} */
const $ = {}

// ───── 바깥 페이지 ─────

/** 확인한 바깥 출처 — 조각 · 허용 목록 · ancestorOrigins가 모두 맞을 때만 @returns {string | null} */
function outerOrigin() {
  if (window.parent === window) return null
  const m = location.hash.match(/^#o=([^&]+)$/)
  if (!m) return null
  /** @type {string} */
  let o
  try {
    o = decodeURIComponent(m[1])
  } catch {
    return null
  }
  if (!ORIGINS.includes(o)) return null
  const anc = location.ancestorOrigins
  if (anc && anc.length > 0 && anc[0] !== o) return null
  return o
}

/** 바깥으로 — 받는 쪽 출처를 정확히(T-36) @param {Record<string, unknown>} msg */
function tell(msg) {
  if (state.outer) window.parent.postMessage({ v: 1, ...msg }, state.outer)
}

/** 받은 메시지 꼴 — { v: 1, type } 둘만 · 평범한 객체(T-35) @param {unknown} d */
function plainCommand(d) {
  if (
    !d ||
    typeof d !== "object" ||
    Object.getPrototypeOf(d) !== Object.prototype
  )
    return null
  const o = /** @type {Record<string, unknown>} */ (d)
  const keys = Object.keys(o)
  if (keys.length !== 2 || o.v !== 1 || typeof o.type !== "string") return null
  return o.type
}

/** @param {MessageEvent} e */
function onOuterMessage(e) {
  if (!state.outer || e.origin !== state.outer || e.source !== window.parent)
    return
  const type = plainCommand(e.data)
  if (type === "scs:open") openWin(false)
  else if (type === "scs:close") closeWin(false)
}

/** 자기 칸을 재어 바깥에 알림(정수 CSS 픽셀 1 – 4000) */
function tellSize() {
  const s = state.open ? "open" : "closed"
  const box = $[`probe-${s}`].getBoundingClientRect()
  const clamp = (/** @type {number} */ n) =>
    Math.min(SIZE_MAX, Math.max(1, Math.round(n)))
  tell({
    type: "scs:resize",
    state: s,
    width: clamp(box.width),
    height: clamp(box.height),
  })
}

/** iframe이 연 창보다 좁으면 화면 전체(바깥이 화면 폭으로 줄였음) */
function fit() {
  const open = Math.round($["probe-open"].getBoundingClientRect().width)
  const closed = Math.round($["probe-closed"].getBoundingClientRect().width)
  // 바깥이 아직 닫힘 폭으로 둔 동안(연 뒤 크기를 받기 전 · 닫은 뒤)은 창 꼴 — 화면 전체로 잘못 보면 단추가 사라졌다 나타남
  $.widget.dataset.fit =
    innerWidth < open && innerWidth > closed ? "full" : "window"
}

// ───── 토큰 ─────

/** @param {unknown} v @returns {v is Auth} */
const isAuth = (v) =>
  !!v &&
  typeof v === "object" &&
  typeof (/** @type {any} */ (v).token) === "string" &&
  typeof (/** @type {any} */ (v).conversationId) === "string"

/** @returns {Auth | null} */
function loadAuth() {
  if (!store) return null
  try {
    const v = JSON.parse(store.getItem(KEY) ?? "null")
    return isAuth(v) ? v : null
  } catch {
    return null
  }
}

/** 토큰은 이 iframe의 저장소 · 메모리에만(바깥 메시지 · 주소 · 로그에 싣지 않음 — T-50) @param {Auth | null} a */
function saveAuth(a) {
  if (a?.conversationId !== state.auth?.conversationId) state.lastId = null
  state.auth = a
  if (!store) return
  try {
    if (a) store.setItem(KEY, JSON.stringify(a))
    else store.removeItem(KEY)
  } catch {
    // 도중에 막힘 — 메모리 값으로 계속
  }
}

// ───── API ─────

/**
 * 위젯 API 한 번 — JSON만 · 토큰은 Authorization 머리글. 네트워크 오류는 status 0
 * @param {string} path @param {{ body?: unknown, bearer?: boolean, headers?: Record<string, string> }} [o] @returns {Promise<Reply>}
 */
async function call(path, o = {}) {
  /** @type {Record<string, string>} */
  const headers = {
    Accept: "application/json",
    "Content-Type": "application/json",
    ...o.headers,
  }
  if (o.bearer !== false && state.auth)
    headers.Authorization = `Bearer ${state.auth.token}`
  /** @type {Response} */
  let r
  try {
    r = await fetch(`/api${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(o.body ?? {}),
      credentials: "same-origin",
      cache: "no-store",
    })
  } catch {
    return { status: 0, data: null, retry: 0 }
  }
  const data = await r.json().catch(() => null)
  return {
    status: r.status,
    data,
    retry: Number(r.headers.get("Retry-After")) || 0,
  }
}

/** 준비 중(503) — 띠를 보이고 Retry-After 뒤 다시(스트림이 있어야 하면 다시 붙음) @param {number} after 초 */
function serverNotReady(after) {
  if (state.notReady) return
  state.notReady = true
  drawBands()
  setTimeout(
    () => {
      state.notReady = false
      drawBands()
      if (state.auth && state.phase !== "live") connect()
    },
    Math.max(1, after) * 1000,
  )
}

/**
 * 되찾기 — 저장소가 지워졌거나 서버가 토큰을 모를 때 한 번(쿠키는 이 요청에만 · 결정 D-004)
 * 받은 토큰은 부른 쪽이 「그사이 토큰이 바뀌지 않았을 때만」 저장한다(api.md 「되찾기」 · 결정 D-043)
 * @returns {Promise<Auth | null>}
 */
async function recover() {
  const r = await call(`/w/${encodeURIComponent(WIDGET_ID)}/recover`, {
    bearer: false,
    headers: { "X-SCS-Recover": "1" },
  })
  if (r.status === 200 && isAuth(r.data))
    return { token: r.data.token, conversationId: r.data.conversationId }
  if (r.status === 503) serverNotReady(r.retry)
  return null
}

/**
 * 서버가 토큰을 모름 — 되찾기 한 번 · 실패면 「대화가 복구되지 않았습니다」(쓰던 글은 남음)
 * 같은 토큰에 하나: 스트림과 보내기가 함께 401을 받아도 되찾기 요청은 하나 · 둘이 같은 결과(T-49 · 결정 D-043)
 * 잃은 토큰은 401을 받은 요청이 실제로 쓴 것 — 되찾은 뒤 늦게 온 401이 새 토큰을 잃은 토큰으로 삼지 않음(T-59)
 * @param {Auth} lost 401을 받은 요청이 쓴 토큰 @returns {Promise<boolean>} 되찾았음(지금 토큰으로 다시 보내도 됨)
 */
function tokenLost(lost) {
  if (state.losing && state.losing.auth === lost) return state.losing.done
  // 그사이 토큰이 이미 바뀜(새 대화로 보내기) — 이 401로 지금 토큰을 건드리지 않음
  if (state.auth !== lost) return Promise.resolve(false)
  const done = lostOnce(lost)
  state.losing = { auth: lost, done }
  return done
}

/** @param {Auth | null} lost 서버가 모른 토큰 @returns {Promise<boolean>} */
async function lostOnce(lost) {
  stopStream()
  const got = await recover()
  // 되찾는 사이 토큰이 바뀜(새 대화로 보내기 · 창을 열 때의 되찾기) — 늦게 온 결과로 지금 토큰을 지우거나 덮지 않음
  if (state.auth !== lost) return false
  if (got) {
    saveAuth(got)
    connect()
    return true
  }
  saveAuth(null)
  state.generation = null
  state.lastId = null
  // 보내지 못한 글은 입력 칸으로 — 「새 대화로 보내기」 한 길로 보냄(UC-5 · 쓰던 글 남음)
  for (const [id, p] of state.pending)
    if (p.st === "fail") {
      restoreDraft(p.body)
      dropPending(id)
    }
  resetLog([])
  setPhase("lost")
  return false
}

// ───── 받기(위젯 스트림 — fetch로 읽음 · 결정 D-004) ─────

function stopStream() {
  clearTimeout(state.retryTimer)
  clearTimeout(state.watchdog)
  state.stream?.abort()
  state.stream = null
}

/** 25초 동안 아무것도 안 오면 끊음(E46) @param {AbortController} ac */
function watch(ac) {
  clearTimeout(state.watchdog)
  state.watchdog = setTimeout(() => {
    if (state.stream === ac) ac.abort()
  }, WATCH_MS)
}

async function connect() {
  stopStream()
  const auth = state.auth
  if (!auth) return
  const ac = new AbortController()
  state.stream = ac
  // 처음 붙을 때만 「연결하는 중」 — 다시 붙는 동안은 「다시 연결하는 중」 · 「연결하지 못했습니다」를 그대로
  if (state.phase === "idle") setPhase("connecting")
  /** @type {Record<string, string>} */
  const headers = {
    Accept: "text/event-stream",
    Authorization: `Bearer ${auth.token}`,
  }
  if (state.lastId) headers["Last-Event-ID"] = state.lastId
  watch(ac)
  /** @type {Response} */
  let r
  try {
    r = await fetch("/api/w/stream", {
      headers,
      credentials: "same-origin",
      cache: "no-store",
      signal: ac.signal,
    })
  } catch {
    if (state.stream === ac) ended(ac)
    return
  }
  if (state.stream !== ac) return
  if (r.status === 401) {
    const d = await r.json().catch(() => null)
    // 본문을 읽는 사이 이 스트림이 물러났으면(다시 붙음 · 되찾음) 이 401은 지난 일
    if (state.stream !== ac) return
    if (d?.error === "token_unknown") tokenLost(auth)
    else ended(ac, false)
    return
  }
  if (r.status === 503) {
    ended(ac, false)
    serverNotReady(Number(r.headers.get("Retry-After")) || 1)
    return
  }
  if (!r.ok || !r.body) return ended(ac)
  // 붙음 — 이어 받기(Last-Event-ID)면 저장분이 없어도 실시간이다. 처음이면 스냅샷을 받아야 live
  state.failures = 0
  if (state.lastId) setPhase("live")
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader()
  let buf = ""
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      watch(ac)
      buf += value
      for (let i = buf.indexOf("\n\n"); i >= 0; i = buf.indexOf("\n\n")) {
        onBlock(buf.slice(0, i))
        buf = buf.slice(i + 2)
      }
    }
  } catch {
    // 끊김 · 멈춤
  }
  if (state.stream === ac) ended(ac)
}

/**
 * 스트림이 끝남 — 늘려 가는 간격으로 다시 붙음(반쪽으로 끝난 덩이는 buf와 함께 버려짐 — T-79)
 * @param {AbortController} ac @param {boolean} [again] 다시 붙을지(준비 중 · 인증 없음은 따로)
 */
function ended(ac, again = true) {
  if (state.stream !== ac) return
  state.stream = null
  clearTimeout(state.watchdog)
  if (state.phase === "lost") return
  if (!again || !state.auth) {
    if (state.phase !== "idle") setPhase("idle")
    return
  }
  state.failures++
  setPhase(state.failures >= FAIL_AFTER ? "failing" : "retry")
  clearTimeout(state.retryTimer)
  state.retryTimer = setTimeout(
    connect,
    retryDelay(state.failures, RETRY_SCALE),
  )
}

/** SSE 덩이 하나(id · event · data · 주석 줄) @param {string} block */
function onBlock(block) {
  let id = ""
  let type = "message"
  let data = ""
  for (const line of block.split("\n")) {
    if (!line || line.startsWith(":")) continue
    const c = line.indexOf(":")
    const field = c < 0 ? line : line.slice(0, c)
    let value = c < 0 ? "" : line.slice(c + 1)
    if (value.startsWith(" ")) value = value.slice(1)
    if (field === "id") id = value
    else if (field === "event") type = value
    else if (field === "data") data = data ? `${data}\n${value}` : value
  }
  if (!data) return
  /** @type {any} */
  let d
  try {
    d = JSON.parse(data)
  } catch {
    return
  }
  const conv = state.auth?.conversationId
  if (type === "snapshot") {
    if (
      !d ||
      d.conversation?.id !== conv ||
      !Array.isArray(d.conversation.messages)
    )
      return
    if (!parseEventId(id)) return
    state.generation = String(d.generation)
    state.lastId = id
    resetLog(d.conversation.messages)
    setPhase("live")
    return
  }
  // 같은 ID · 마지막 순번 이하 · 세대가 다른 이벤트는 그리지 않음(E48 · api.md 「화면 규칙」)
  if (!isNewer(parseEventId(state.lastId), parseEventId(id))) return
  state.lastId = id
  if (type === "message.created" && d?.conversationId === conv && d.message)
    addMessage(d.message, true)
}

// ───── 보내기 ─────

/**
 * 글 하나 보내기 — 대화가 없으면 새 대화(토큰을 받음) · 있으면 토큰으로. 실패면 그 글 옆 「다시 보내기」(같은 clientId — 메시지 하나)
 * @param {string} body @param {string} clientId @returns {Promise<void>}
 */
async function send(body, clientId) {
  const p = state.pending.get(clientId) ?? {
    body,
    st: "sending",
    reason: "",
    row: null,
  }
  p.st = "sending"
  state.pending.set(clientId, p)
  drawPending(clientId)
  // 토큰을 정하는 중(첫 글의 새 대화 · 창을 열 때의 되찾기)이면 끝난 뒤 그 토큰으로 — 첫 글 둘이 대화 둘로 갈리지 않음(T-59)
  while (!state.auth && state.settling) await state.settling
  const auth = state.auth
  if (auth) return sendTo(auth, body, clientId, p)
  /** @type {() => void} */
  let settled = () => {}
  const settling = new Promise((ok) => (settled = () => ok(undefined)))
  state.settling = settling
  try {
    const r = await call(`/w/${encodeURIComponent(WIDGET_ID)}/conversations`, {
      body: { body, clientId },
    })
    return await sent(r, null, body, clientId, p)
  } finally {
    if (state.settling === settling) state.settling = null
    settled()
  }
}

/** 토큰으로 이 대화에 @param {Auth} auth @param {string} body @param {string} clientId @param {Pending} p @returns {Promise<void>} */
async function sendTo(auth, body, clientId, p) {
  const r = await call(
    `/w/conversations/${encodeURIComponent(auth.conversationId)}/messages`,
    {
      body: { body, clientId },
    },
  )
  return sent(r, auth, body, clientId, p)
}

/**
 * 보낸 결과를 그림
 * @param {{ status: number, data: any, retry: number }} r @param {Auth | null} auth 보낼 때 쓴 토큰(없으면 새 대화)
 * @param {string} body @param {string} clientId @param {Pending} p @returns {Promise<void>}
 */
async function sent(r, auth, body, clientId, p) {
  const data = r.data
  if ((r.status === 200 || r.status === 201) && data?.message) {
    dropPending(clientId)
    if (!auth && isAuth(data)) {
      saveAuth({ token: data.token, conversationId: data.conversationId })
      state.generation = null
      resetLog([])
      setPhase("idle")
      addMessage(r.data.message, false)
      connect()
    } else addMessage(data.message, false)
    return
  }
  if (auth && r.status === 401 && r.data?.error === "token_unknown") {
    dropPending(clientId)
    // 되찾으면 그 대화로 같은 clientId를 다시 · 못 찾으면 글을 입력 칸으로 돌려놓고 「새 대화로 보내기」
    if (await tokenLost(auth)) return send(body, clientId)
    restoreDraft(body)
    return
  }
  if (r.status === 503) serverNotReady(r.retry)
  p.st = "fail"
  // 고객사 대화 수 상한(E28)은 그 글 · 빈도 한도(E26) · 그 밖의 실패
  p.reason =
    r.data?.error === "tenant_full"
      ? `${COPY.errors.tenant_full} · `
      : r.status === 429
        ? W.rateLimited
        : W.sendFailed
  drawPending(clientId)
}

/** 입력 칸의 글을 보냄 */
function submit() {
  const ta = /** @type {HTMLTextAreaElement} */ ($.input)
  const body = ta.value.trim()
  if (!body) return
  ta.value = ""
  syncSend()
  send(body, newClientId())
  ta.focus()
}

/** 복구 안 됨 — 보내려던 글을 입력 칸에(이미 쓰는 글이 있으면 앞에 붙임) @param {string} body */
function restoreDraft(body) {
  const ta = /** @type {HTMLTextAreaElement} */ ($.input)
  ta.value = ta.value.trim() ? `${body}\n${ta.value}` : body
  syncSend()
}

function syncSend() {
  const ta = /** @type {HTMLTextAreaElement} */ ($.input)
  const empty = !ta.value.trim()
  const send = /** @type {HTMLButtonElement} */ ($.send)
  send.disabled = empty
  const again = $.lost.querySelector("button")
  if (again) again.disabled = empty
}

// ───── 그리기 ─────

/** 같은 자리에 하나만 — 띠 @param {HTMLElement} slot @param {Element[]} list */
const put = (slot, list) => slot.replaceChildren(...list)

/** 서버 메시지 → 부품 항목 @param {Message} m */
function itemOf(m) {
  const at = timeOf(m.createdAt)
  if (m.author === "customer")
    return { who: "guest", name: W.me, at, t: m.body }
  if (m.author === "agent") {
    const name = m.agentName ?? W.agent
    return {
      who: "agent",
      name,
      av: { k: "avatar", t: name, sz: "s" },
      at,
      t: m.body,
    }
  }
  return {
    who: "bot",
    name: W.auto,
    av: { k: "avatar", i: "bot", sz: "s" },
    at,
    t: m.body,
  }
}

/** 부품 한 항목의 줄(들) — 흐름(role=log)은 하나를 두고 줄만 더해 읽기 프로그램이 새 글을 알림 @param {any} item */
const rowsOf = (item) => [
  ...part({ k: "messages", v: "widget", items: [item] }).children,
]

/** 보내는 중 · 실패한 글보다 앞에 @param {Element[]} rows */
function place(rows) {
  const first = $.log.querySelector(":scope > [data-pending]")
  for (const r of rows) $.log.insertBefore(r, first)
}

/** 서버 메시지 하나 더함(같은 ID는 한 번만) @param {Message} m @param {boolean} live 스트림으로 옴 */
function addMessage(m, live) {
  if (state.seen.has(m.id)) return
  state.seen.add(m.id)
  if (!state.lastDay || !sameDay(state.lastDay, m.createdAt))
    place(rowsOf({ who: "day", t: dayOf(m.createdAt) }))
  state.lastDay = m.createdAt
  place(rowsOf(itemOf(m)))
  if (live && !state.open && m.author !== "customer") {
    state.unread = Math.min(UNREAD_MAX, state.unread + 1)
    tell({ type: "scs:unread", count: state.unread })
  }
  drawEmpty()
  scrollEnd()
}

/** 스냅샷 · 새 대화 — 서버 상태를 통째로 바꿈(보내는 중인 글은 따로 둠) @param {Message[]} list */
function resetLog(list) {
  const kept = [...$.log.querySelectorAll(":scope > [data-pending]")]
  $.log.replaceChildren(...kept)
  state.seen.clear()
  state.lastDay = null
  for (const m of list) addMessage(m, false)
  drawEmpty()
}

/** 보내는 중 · 실패한 글 줄 @param {string} clientId */
function drawPending(clientId) {
  const p = state.pending.get(clientId)
  if (!p) return
  const fail = p.st === "fail"
  const [row] = rowsOf({
    who: "guest",
    name: W.me,
    st: fail ? "fail" : undefined,
    t: p.body,
    foot: fail
      ? [p.reason, { k: "button", v: "link", sz: "sm", t: W.resend }]
      : W.sending,
  })
  const r = /** @type {HTMLElement} */ (row)
  r.dataset.pending = clientId
  r.querySelector(".s-mf button")?.addEventListener("click", () =>
    send(p.body, clientId),
  )
  if (p.row?.isConnected) p.row.replaceWith(r)
  else $.log.append(r)
  p.row = r
  drawEmpty()
  scrollEnd()
}

/** @param {string} clientId */
function dropPending(clientId) {
  state.pending.get(clientId)?.row?.remove()
  state.pending.delete(clientId)
}

/** 첫 방문(글 없음) — 「무엇을 도와드릴까요?」 */
function drawEmpty() {
  const none = !$.log.childElementCount
  $.empty.hidden = !none
  $.log.hidden = none
}

function scrollEnd() {
  $.log.scrollTop = $.log.scrollHeight
}

/** @param {Phase} p */
function setPhase(p) {
  state.phase = p
  drawBands()
}

/** 머리 아래 상태 띠 · 입력 칸 위 복구 안내(판정 W9a-8) */
function drawBands() {
  /** @type {Element[]} */
  const bands = []
  if (state.notReady)
    bands.push(
      part({
        k: "banner",
        v: "band",
        tone: "warning",
        i: "hourglass",
        t: W.notReady,
        d: W.notReadyHint,
      }),
    )
  else if (state.phase === "retry" || state.phase === "failing") {
    const failing = state.phase === "failing"
    bands.push(
      part({
        k: "banner",
        v: "band",
        tone: failing ? "danger" : "warning",
        i: "wifi-off",
        t: failing ? W.failed : W.reconnecting,
        d: failing ? W.failedHint : W.reconnectingHint,
      }),
    )
  } else if (state.phase === "connecting")
    bands.push(
      part({
        k: "banner",
        v: "band",
        tone: "info",
        i: "loader-circle",
        t: W.connecting,
        d: W.connectingHint,
      }),
    )
  if (!store)
    bands.push(
      part({
        k: "banner",
        v: "band",
        tone: "warning",
        i: "triangle-alert",
        t: W.storageBlocked,
        d: W.storageBlockedHint,
      }),
    )
  put($.band, bands)
  if (state.phase !== "lost") return put($.lost, [])
  const lost = part({
    k: "banner",
    tone: "warning",
    i: "history",
    t: W.lost,
    d: W.lostHint,
    act: [
      { k: "button", v: "primary", sz: "sm", i: "send", t: W.newConversation },
    ],
  })
  lost.querySelector("button")?.addEventListener("click", submit)
  put($.lost, [lost])
  syncSend()
}

// ───── 여닫기 ─────

/** @param {boolean} byUser 위젯 안 단추로 열었음(초점을 입력 칸으로) */
function openWin(byUser) {
  if (state.open) return
  state.open = true
  $.widget.dataset.state = "open"
  $.launch.setAttribute("aria-expanded", "true")
  $.launch.setAttribute("aria-label", W.close)
  $.launch.replaceChildren(...part({ k: "icon", i: "x", t: W.close }).children)
  if (state.unread) {
    state.unread = 0
    tell({ type: "scs:unread", count: 0 })
  }
  tellSize()
  scrollEnd()
  if (byUser) $.input.focus()
  if (!state.auth && !state.triedRecover && state.phase !== "lost") {
    state.triedRecover = true
    // 토큰을 정하는 일 — 되찾는 동안 보낸 첫 글은 되찾은 대화로 간다(T-59 · 결정 D-043)
    const settling = recover().then((got) => {
      if (state.settling === settling) state.settling = null
      if (!got || state.auth) return
      saveAuth(got)
      connect()
    })
    state.settling = settling
  }
}

/** @param {boolean} byUser 위젯 안에서 닫았음(초점을 여는 단추로 — 공통 디자인 규칙 11) */
function closeWin(byUser) {
  if (!state.open) return
  const inside = $.win.contains(document.activeElement)
  state.open = false
  $.widget.dataset.state = "closed"
  $.launch.setAttribute("aria-expanded", "false")
  $.launch.setAttribute("aria-label", W.open)
  $.launch.replaceChildren(
    ...part({ k: "icon", i: "message-circle", t: W.open }).children,
  )
  tellSize()
  if (byUser || inside) $.launch.focus()
}

// ───── 껍데기 ─────

function shell() {
  const widget = el("main", "a-widget")
  widget.dataset.state = "closed"
  $.widget = widget

  const win = el("section", "a-win")
  win.id = "scs-win"
  win.setAttribute("aria-label", TENANT)
  $.win = win

  // 머리 — 얼굴(가게) · 고객사 이름(쪽 제목 h1 · 모양은 시안의 3단계 제목) · 닫기
  const head = el("div", "a-head")
  const titleWrap = el("div", "s-titlew")
  const h1 = el("h1", "s-title")
  h1.dataset.lv = "3"
  h1.append(el("span", "", TENANT))
  titleWrap.append(h1)
  const close = part({ k: "icon", i: "x", t: W.close })
  close.addEventListener("click", () => closeWin(true))
  head.append(part({ k: "avatar", i: "store", sz: "s" }), titleWrap, close)

  $.band = el("div", "a-slot")
  $.msgs = el("div", "a-msgs")
  $.empty = /** @type {HTMLElement} */ (
    part({ k: "empty", i: "message-circle", t: W.greeting, d: W.greetingHint })
  )
  $.log = /** @type {HTMLElement} */ (
    part({ k: "messages", v: "widget", label: W.messages, items: [] })
  )
  $.log.tabIndex = 0
  $.msgs.append($.empty, $.log)
  $.lost = el("div", "a-slot")

  const field = part({
    k: "field",
    type: "textarea",
    rows: 2,
    ph: W.placeholder,
  })
  const ta = /** @type {HTMLTextAreaElement} */ (
    field.querySelector("textarea")
  )
  ta.setAttribute("aria-label", W.input)
  ta.maxLength = BODY_MAX
  ta.addEventListener("input", syncSend)
  // Enter로 보냄 · Shift+Enter는 줄바꿈 · 한글 조합 중 Enter는 조합 끝(보내지 않음)
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault()
      submit()
    }
  })
  $.input = ta

  const tools = el("div", "a-tools")
  const sendBtn = part({
    k: "icon",
    v: "primary",
    i: "send",
    t: W.send,
    dis: true,
  })
  sendBtn.addEventListener("click", submit)
  $.send = /** @type {HTMLElement} */ (sendBtn)
  tools.append(sendBtn)

  win.append(
    head,
    part({
      k: "badge",
      tone: "accent",
      i: "flask-conical",
      t: COPY.demo.badge,
    }),
    $.band,
    $.msgs,
    $.lost,
    field,
    tools,
  )
  win.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault()
      closeWin(true)
    }
  })

  // 여는 단추 — 불러오는 동안 꺼 둠(SC-8 로딩) · 열면 같은 자리 단추가 닫기
  const launch = /** @type {HTMLButtonElement} */ (
    el("button", "a-launch s-launch")
  )
  launch.type = "button"
  launch.disabled = true
  launch.setAttribute("aria-label", W.open)
  launch.setAttribute("aria-controls", win.id)
  launch.setAttribute("aria-expanded", "false")
  launch.append(...part({ k: "icon", i: "message-circle", t: W.open }).children)
  launch.addEventListener("click", () =>
    state.open ? closeWin(true) : openWin(true),
  )
  $.launch = launch

  widget.append(win, launch)
  for (const s of ["closed", "open"]) {
    const probe = el("div", "a-probe")
    probe.dataset.state = s
    probe.setAttribute("aria-hidden", "true")
    $[`probe-${s}`] = probe
    widget.append(probe)
  }
  return widget
}

/** @param {HTMLElement} app */
async function main(app) {
  state.outer = outerOrigin()
  const icons = await fetch("/ui/icons.json")
    .then((r) => r.json())
    .catch(() => null)
  if (icons) setIcons(icons)
  // 글꼴을 미리 받음 — 닫힌 동안은 글이 없어 받지 않으므로, 열 때 글이 늦게 뜨지 않게
  const cs = getComputedStyle(document.body)
  await document.fonts
    .load(`${cs.fontSize} ${cs.fontFamily}`)
    .catch(() => undefined)
  app.replaceChildren(shell())
  fit()
  drawBands()
  drawEmpty()
  // 확인한 바깥 출처가 없으면 여기서 멈춤 — 단추는 꺼진 채 · scs:ready 없음(바깥이 단추를 숨김)
  if (!state.outer) return
  addEventListener("message", onOuterMessage)
  addEventListener("resize", fit)
  const launch = /** @type {HTMLButtonElement} */ ($.launch)
  launch.disabled = false
  tell({ type: "scs:ready" })
  tellSize()
  state.auth = loadAuth()
  if (state.auth) connect()
  // 뒤로 · 앞으로(bfcache) — 떠날 때 닫고 돌아오면 마지막 ID로 다시 엶(돌아온 쪽의 열린 스트림은 조용함 — 결정 D-037 · T-80)
  addEventListener("pagehide", () => stopStream())
  addEventListener("pageshow", (e) => {
    if (e.persisted && state.auth && state.phase !== "lost") connect()
  })
}

main(/** @type {HTMLElement} */ (document.getElementById("app")))
