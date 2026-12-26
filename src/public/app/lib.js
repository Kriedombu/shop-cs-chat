// 쪽 스크립트 공용 — API 부르기 · 로그인으로 보내기 · 시각 꼴(한국 시각 · screens.md 공통 기준)
// ../../copy.js — 디스크에서는 src/copy.js · 주소에서는 /app/에서 두 칸 위가 뿌리라 /copy.js(서버가 그 파일을 줌) — 타입 검사와 쪽이 같은 파일을 봄
import { COPY } from "../../copy.js"

/** @typedef {{ status: number, data: any }} Reply */

/** 돌아올 주소 — 인박스 쪽만(서버 safeNext와 같은 꼴 · 열린 이동 막음) @param {string | null} path */
export const safeNext = (path) =>
  path &&
  /^\/inbox(\/c\/[A-Za-z0-9_-]+|\/mock-channel|\/returns(\/[A-Za-z0-9_-]+)?|\/deposits)?(\?[A-Za-z0-9_=&-]*)?$/.test(
    path,
  )
    ? path
    : "/inbox"

/** 세션이 끝났거나 서버가 다시 떴음 → 로그인으로(지금 주소를 돌아올 곳으로 · 「세션이 끝났습니다」 띠) */
export function toLogin() {
  const next = safeNext(location.pathname + location.search)
  location.assign(`/login?next=${encodeURIComponent(next)}&ended=1`)
}

/**
 * API 한 번 — JSON만 · 같은 출처 쿠키. 401이면 로그인으로 보내고 끝나지 않는 약속을 돌려준다(뒤 코드가 그리지 않게)
 * 네트워크 오류는 status 0
 * @param {string} path @param {{ method?: string, body?: unknown }} [o] @returns {Promise<Reply>}
 */
export async function api(path, o = {}) {
  /** @type {RequestInit} */
  const init = {
    method: o.method ?? "GET",
    credentials: "same-origin",
    headers: { Accept: "application/json" },
  }
  if (o.body !== undefined) {
    init.headers = { ...init.headers, "Content-Type": "application/json" }
    init.body = JSON.stringify(o.body)
  }
  /** @type {Response} */
  let r
  try {
    r = await fetch(path, init)
  } catch {
    return { status: 0, data: null }
  }
  if (r.status === 401 && !path.startsWith("/api/session")) {
    toLogin()
    return new Promise(() => {})
  }
  const data =
    r.status === 204
      ? null
      : await r.json().catch(() => /** @type {any} */ (null))
  return { status: r.status, data }
}

/** 오류 응답의 글 — 서버가 준 message(문구 파일의 글) 또는 기본 글 @param {Reply} r @param {string} fallback */
export const messageOf = (r, fallback) =>
  r.status === 429 ? COPY.errors.rate_limited : (r.data?.message ?? fallback)

const ZONE = "Asia/Seoul"
const dayKey = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
})
const hm = new Intl.DateTimeFormat("en-GB", {
  timeZone: ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
})
const md = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZONE,
  month: "2-digit",
  day: "2-digit",
})
const longDay = new Intl.DateTimeFormat("ko-KR", {
  timeZone: ZONE,
  month: "long",
  day: "numeric",
  weekday: "long",
})

/** 같은 날(한국 시각)인지 @param {string | number | Date} a @param {string | number | Date} b */
export const sameDay = (a, b) =>
  dayKey.format(new Date(a)) === dayKey.format(new Date(b))

/** 시각 꼴 — 오늘이면 `14:05` · 아니면 `12-23 14:05`(한국 시각) @param {string} iso @param {number} [now] */
export function clock(iso, now = Date.now()) {
  const t = hm.format(new Date(iso))
  return sameDay(iso, now) ? t : `${md.format(new Date(iso))} ${t}`
}

/** 날짜와 시각 `12-23 14:05`(오늘이어도 날짜까지 — 원래 대화 시작 시각) @param {string} iso */
export const stamp = (iso) =>
  `${md.format(new Date(iso))} ${hm.format(new Date(iso))}`

/** 시각만 `14:05` @param {string} iso */
export const timeOf = (iso) => hm.format(new Date(iso))

/** 메시지 줄의 날 구분 「12월 24일 목요일」 @param {string} iso */
export const dayOf = (iso) => longDay.format(new Date(iso))

/** 이 탭의 답장 번호(같은 글을 두 번 보내도 메시지 하나 — T-22) */
export const newClientId = () => crypto.randomUUID()

/**
 * 기다린 뒤(서버 응답 · 다시 그림) 초점을 옮길 때 — 그사이 사용자가 다른 곳으로 옮겼으면 빼앗지 않음(T-142 · 결정 D-046)
 * 초점이 없거나(body) 아직 scope 안에 있을 때만 to로 옮김. 기다린 뒤 `.focus()`는 이 함수로만(정적 검사)
 * @param {Element | null | undefined} scope @param {HTMLElement | null | undefined} to
 */
export function focusIfStill(scope, to) {
  if (!to?.isConnected) return
  const at = document.activeElement
  if (!at || at === document.body || (scope?.contains(at) ?? false)) to.focus()
}
