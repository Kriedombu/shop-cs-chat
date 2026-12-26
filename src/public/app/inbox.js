// SH-1 인박스 껍데기 · SC-2 문의 목록 · SC-3 대화 상세 · SC-3.6 상태 바꾸기(순서 B3 · 시안 C · 계획 3-D) · 실시간 반영(순서 B5 · 계획 3-D)
// 틀 · 부품은 시안과 같은 파일(src/public/ui — 결정 D-034)이고, 여기서는 서버 상태를 부품 꼴로 바꿔 그리고 동작을 붙인다.
// 뒤 순서가 더하는 영역(보기 · 라벨 · 태그 · 기한 · 옆 패널 · 메모 · 답변 후보 …)은 그 순서가 그린다(설계 결정 S6)
//   서버 상태의 근원은 인박스 스트림의 스냅샷 하나(README N4 · N32 · 계획 R3): 목록 · 거르기 · 50줄씩 「더 보기」 · 대화 메시지를 모두 그 상태에서 그린다.
//     대화 상세 API는 열 때 읽음 처리로만 부른다(응답으로 그리지 않음 — 스트림과 엇갈리지 않게)
//   스트림: EventSource 하나(`retry: 2000` · 브라우저가 Last-Event-ID를 실어 다시 붙음). 같은 ID · 마지막 순번 이하 · 다른 세대 이벤트는 버림(E48 · ui/event-id.js)
//     닫힌 실패(200이 아닌 응답)는 세션을 물어 401 → 로그인 · 503 → 「서버를 준비하고 있습니다」 · 그 밖 → 늘려 가는 간격으로 새로 엶(ui/reconnect.js)
//     25초 동안 아무것도 안 옴(핑 포함 — 인박스 핑은 이름 붙은 이벤트 · api.md 「SSE 공통」) · bfcache에서 돌아옴 → 닫고 새로 엶(새 연결은 스냅샷)
//   쓰던 글은 대화마다 서버 상태와 따로 — 탭 저장소(sessionStorage)에 두어 서버가 다시 떠 로그인을 거쳐 돌아와도 남는다(T-77 · E49)
// SC-3.1 답변 후보 판(순서 B6 · 계획 3-D · 결정 D-038): 입력 칸 바로 위 카드 · 받기 단추는 입력 칸 아래 줄 맨 앞(와이어프레임 판정 W3b-1 · 시안 C)
//   고른 후보 참조(runId · index)는 쓰던 글과 함께 탭 저장소에 — 보낼 때 실어 보내고 「고쳐 보냄」 · 「그대로 보냄」은 서버가 정함(A7)
//   받는 도중 다른 대화로 가면(답장 칸을 새로 만듦) 늦게 온 응답은 버림(A12) · 실패는 실패로 보이고 모의 후보로 바꾸지 않음
// SC-3.2 라벨 달기 · SC-2.1 라벨 거르기(순서 B7 · 결정 D-039): 고객사 라벨은 스냅샷 `labels` + 이벤트 label.created(README N47)
//   대화 머리 라벨 칸 → 고르기 말풍선(체크하면 바로 바꿀 것만 보냄 · 한 대화에 요청 하나씩 · 말풍선은 열린 채 — N51)
//   1280 레일 「라벨 묶음」 · 768 · 360은 목록 머리 보기 이름 단추 → 서랍(N49) · 거르기는 상태 탭 · 채널과 함께 · 주소 ?label=(N50)
//   색 점은 만든 차례로 역할 색 넷을 돌림(N48)
// SC-3.5 웹훅 충돌 표시 · SC-7 모의 채널 보내기(순서 B8 · 결정 D-041): 충돌은 스냅샷 review + 이벤트 conversation.review(README N56)
//   띠는 답장 칸 바로 위 · 「풀림」은 그 대화를 열어 둔 동안만 · 목록 줄 「확인 필요」 알약 · 목록 위 요약 · 셸 사고 띠(N60 · N61)
//   웹훅 기록은 스냅샷 webhookLog + 이벤트 webhook.logged — 메시지 흐름 끝 접힌 칸(details · 최근 20)
//   SC-7은 같은 셸 안 쪽 틀(page · 한 열 column) — 복사본 목록은 열 때 · 보낸 뒤 · 「다시 불러오기」로만 받음(실시간 아님 · N58)
// SC-3.3 주문 정보 패널(순서 B11 · 결정 D-048): 옆 칸(1280 셋째 열 · 768 서랍 · 360 한 칸 — 머리 「옆 패널 열기」 · 열림은 주소에 남기지 않음 O6)
//   주문은 스냅샷 order + 이벤트 conversation.order · conversation.created(웹훅이 이은 주문)에서 그림(따로 불러오지 않음 — O9)
//   웹 채팅 · 이메일은 주문 번호로 연결 · 다시 이음 — 칸은 대화를 열 때 한 번만 만들어 쓰던 번호를 지킴 · 스토어는 칸 없음(O3)
// SC-4 · SC-4.1 · SC-4.2 교환 · 환불 · 입금 대조(순서 B13 · 결정 D-050): 같은 셸 안 쪽 틀 — 그리기는 returns.js · 길은 레일 메뉴 · 360 위 막대 아이콘(R12)
//   옆 칸 「처리 건」 카드 · 접수 창(SC-4.3)은 스냅샷 returns + 이벤트 return.updated에서 · 쪽은 이벤트 return.updated · deposit.updated · 새 스냅샷에 다시 받음(R7)
import { COPY } from "../../copy.js"
import { isNewer, parseEventId } from "../ui/event-id.js"
import { cleanLabelName, labelKey } from "../ui/label-name.js"
import { TAGS } from "../ui/tags.js"
import { createReturns } from "./returns.js"
import { el, icon, part, setIcons, toastWin, winSlot } from "../ui/parts.js"
import {
  FAIL_AFTER,
  WATCH_MS,
  retryDelay,
  retryScaleOf,
} from "../ui/reconnect.js"
import {
  api,
  clock,
  dayOf,
  focusIfStill,
  messageOf,
  newClientId,
  sameDay,
  stamp,
  timeOf,
  toLogin,
} from "./lib.js"

const T = COPY.inbox
const S = COPY.suggest
const L = COPY.labels
const W = COPY.webhook
const M = COPY.mockChannel
const O = COPY.orders
const TG = COPY.tags
const RT = COPY.returns
/** @typedef {"waiting" | "in_progress" | "done"} Status */
/** @typedef {"web" | "store" | "email"} Channel */
/** @typedef {import("../ui/tags.js").Tag} Tag */
/** @typedef {{ id: string, name: string }} Label */
/** @typedef {{ id: string, channel: Channel, status: Status, customer: string, preview: string, lastMessageAt: string, unread: number, labels: Label[], needsReview: boolean, tag: string | null }} Summary */
/** 풀리지 않은 웹훅 충돌(api.md 대화 상세 review) @typedef {{ currentStatus: Status, incomingStatus: Status, version: number, receivedAt: string }} Review */
/** 웹훅 기록 한 줄 @typedef {"applied" | "stale" | "same" | "conflict" | "not_allowed"} HookResult */
/** @typedef {{ eventId: string, version: number, status: Status, result: HookResult, receivedAt: string }} HookLog */
/** @typedef {{ id: string, author: "customer" | "agent" | "auto", agentName: string | null, body: string, createdAt: string, viaSuggestion?: "as_is" | "edited" | null }} Message */
/** 연결된 주문(api.md 「주문 정보」) @typedef {{ orderNo: string, items: { name: string, qty: number }[], amount: number, paymentStatus: "paid" | "awaiting_deposit" | "refunded", shippingStatus: "preparing" | "shipping" | "delivered" | "returning" | null, orderedAt: string }} Order */
/** 처리 건 요약(api.md 「처리 건」 — returns.js Case) @typedef {import("./returns.js").Case} ReturnCase */
/** @typedef {Summary & { messages: Message[], order: Order | null, review: Review | null, webhookLog: HookLog[], returns: ReturnCase[] }} Conversation */
/** @typedef {{ runId: string, index: number }} SuggestionRef */
/** @typedef {{ body: string, customer: string, startedAt: string, ref?: SuggestionRef }} Draft */
/** @typedef {"direct" | "empathy" | "clarify"} Approach */
/** @typedef {{ runId: string, mode: "mock" | "live", items: { index: number, approach: Approach, body: string }[], partial: boolean }} Suggestions */
/** @typedef {"connecting" | "live" | "reconnecting" | "resync" | "notReady" | "failing"} Phase */
/** @typedef {"inbox" | "mock" | "returns" | "returnDetail" | "deposits"} Page */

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
/** 주문 알약 색(결정 D-048 O7) */
const PAYMENT_TONE = {
  paid: "success",
  awaiting_deposit: "warning",
  refunded: "neutral",
}
const SHIPPING_TONE = {
  preparing: "neutral",
  shipping: "info",
  delivered: "success",
  returning: "warning",
}
/** 주문 번호 꼴 — 서버 입력 검사와 같음(api.md 「주문 정보」) */
const ORDER_NO = /^[A-Za-z0-9-]{1,32}$/
/** 라벨 색 점 — 만든 차례로 돌림(위험은 오류와 헷갈려 뺌 · README N48) */
const LABEL_TONES = /** @type {const} */ ([
  "accent",
  "info",
  "success",
  "warning",
])
/** 대화마다 · 고객사마다 라벨 상한(README 정한 값 「라벨」 — 서버가 다시 검사) */
const CONVERSATION_LABEL_MAX = 5
const LABEL_MAX = 30
/** 알림이 저절로 사라지기까지(ms) — 닫기 단추로도 닫힘 */
const TOAST_MS = 5000
/** 답장 글 상한 — 서버 입력 검사와 같음(api.md) */
const BODY_MAX = 2000
/** 목록 한 쪽(SC-2 — 「더 보기」마다 이만큼 더) */
const PAGE = 50
/** 줄 미리보기 글자 수(api.md 「문의 목록」 preview) */
const PREVIEW_MAX = 40
/** 맨 아래로 보는 여유(px — 반 줄 안쪽이면 맨 아래) */
const BOTTOM_SLACK = 8
/** 쓰던 글을 두는 탭 저장소 열쇠 */
const DRAFT_KEY = "scs:inbox:drafts"
/** 스트림이 실어 보내는 이벤트 종류(이 순서까지 — 뒤 순서가 더함) */
const EVENTS = /** @type {const} */ ([
  "conversation.created",
  "message.created",
  "conversation.status",
  "conversation.read",
  "conversation.labels",
  "label.created",
  "conversation.review",
  "webhook.logged",
  "conversation.order",
  "conversation.tag",
  "return.updated",
  "deposit.updated",
])
/** 대화마다 들고 있는 웹훅 기록 수(api.md — 최근 20) */
const HOOK_LOG_MAX = 20
/** 이벤트 ID를 줄여 보이는 글자 수(screens.md SC-3.5 · SC-7) */
const EVENT_ID_SHOWN = 8
/** 레일 구역 메뉴 차례(쪽마다 이 차례의 칸에 aria-current) */
const NAV_PATHS = [
  "/inbox",
  "/inbox/returns",
  "/inbox/deposits",
  "/inbox/mock-channel",
]
/** @type {Record<Page, number>} */
const NAV_OF = { inbox: 0, returns: 1, returnDetail: 1, deposits: 2, mock: 3 }
/** 다시 붙기 간격 배수 — 서버가 문서에 실음(시험 손잡이 · 운영은 1) */
const RETRY_SCALE = retryScaleOf(document.documentElement)

const state = {
  /** 그릴 때 본 상담원(GET /api/session agent.id) — 스트림에 실어 세션이 바뀐 것을 서버가 가림(E17 · T-206) @type {string | null} */
  agentId: /** @type {string | null} */ (null),
  /** @type {(typeof TABS)[number]} */ tab: "waiting",
  /** @type {Channel | null} */ channel: null,
  /** 거르는 라벨 ID(주소 ?label= — 이 고객사에 없으면 「찾을 수 없습니다」) @type {string | null} */
  label: /** @type {string | null} */ (null),
  /** 거르는 자동 분류 태그(주소 ?tag= — 태그 값 열만 · 결정 D-049 P9) @type {Tag | null} */
  tag: /** @type {Tag | null} */ (null),
  /** 서버 AI 모드(스냅샷 aiMode — 모의면 대화 머리에 「모의 분류」 · P7) @type {"mock" | "live"} */
  aiMode: /** @type {"mock" | "live"} */ ("mock"),
  /** 고객사 라벨 전부 — 만든 차례(스냅샷 labels + label.created · README N47) @type {Label[]} */
  labels: /** @type {Label[]} */ ([]),
  /** 스냅샷 + 이벤트로 맞춘 서버 상태(그 고객사 대화 전부) @type {Map<string, Conversation>} */
  convs: new Map(),
  /** 스냅샷을 한 번이라도 받았는지 */
  ready: false,
  /** 화면이 들고 있는 세대 @type {string | null} */
  generation: /** @type {string | null} */ (null),
  /** 마지막으로 그린 이벤트 ID(풀어 둔 것) @type {{ generation: string, seq: string } | null} */
  lastId: /** @type {{ generation: string, seq: string } | null} */ (null),
  /** 목록에 보이는 줄 수(「더 보기」마다 PAGE씩) */
  limit: PAGE,
  /** @type {string | null} */ openId: null,
  /** 거르기에 맞지 않게 되어도 목록에 남기는 줄(마지막으로 연 대화 — 거르기를 바꾸면 풂) @type {string | null} */
  stick: /** @type {string | null} */ (null),
  /** 말풍선이 열려 미룬 대화 머리(닫히면 그림 · 없으면 undefined) @type {Summary | null | undefined} */
  headLater: /** @type {Summary | null | undefined} */ (undefined),
  /** 대화 칸에 뼈대를 그려 둔 대화(같으면 답장 칸을 다시 만들지 않음) @type {string | null} */
  drawnId: /** @type {string | null} */ (null),
  /** 대화 칸이 「복구되지 않았습니다」를 보이는지 */
  lost: false,
  /** 열린 대화에 그린 충돌(풀리면 「풀림」 띠의 기준 — 다른 대화를 열면 비움 · README N61) @type {Review | null} */
  shownReview: /** @type {Review | null} */ (null),
  /** 열어 둔 동안 풀린 충돌 @type {Review | null} */
  resolved: /** @type {Review | null} */ (null),
  /** 셸이 보이는 쪽 — 문의(목록 · 대화) · SC-7 모의 채널 · SC-4 처리 목록 · SC-4.1 상세 · SC-4.2 입금 대조 @type {Page} */
  page: /** @type {Page} */ ("inbox"),
  /** 메시지 줄에 그린 메시지 ID(차례대로) @type {string[]} */
  drawnMsgs: /** @type {string[]} */ ([]),
  /** 메시지 줄 마지막 날(날 구분) @type {string | null} */
  lastDay: /** @type {string | null} */ (null),
  /** 위를 보는 동안 온 새 글 수 */
  newCount: 0,
  /** 맨 아래에 붙어 있음 — 맨 아래에 닿으면 붙고, 위로 스크롤하면 떨어짐(늦게 자리 잡는 크기가 밀어낸 것은 떨어짐이 아님 · ResizeObserver가 다시 맨 아래로) */
  pinned: true,
  /** 마지막으로 본 스크롤 자리(위로 갔는지 가림) */
  lastTop: 0,
  /** 스트림 */
  /** @type {EventSource | null} */ es: /** @type {EventSource | null} */ (
    null
  ),
  /** 지금 연결이 스냅샷을 줄 연결인지(새로 엶 — Last-Event-ID 없음) */
  expectSnap: true,
  /** @type {Phase} */ phase: /** @type {Phase} */ ("connecting"),
  failures: 0,
  /** @type {ReturnType<typeof setTimeout> | undefined} */ retryTimer:
    /** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined),
  /** @type {ReturnType<typeof setTimeout> | undefined} */ watchdog:
    /** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined),
}

/** @type {Record<string, HTMLElement>} */
const $ = {}
/** 처리 건 · 입금 대조 쪽(returns.js — 셸 함수는 아래에 있어 부를 때 찾음) */
const returnsUi = createReturns({
  frame: () => $.frame,
  go: (path) => go(path),
  toast: (t) => toast(t),
  sectionTitle: (box) => sectionTitle(box),
})
/** 답장 칸 손잡이(막기 · 글) */
const reply = {
  /** @type {(on: boolean) => void} */ block: () => {},
}

// ───── 쓰던 글(탭 저장소) ─────

/** @returns {Map<string, Draft>} */
function loadDrafts() {
  /** @type {Map<string, Draft>} */
  const out = new Map()
  try {
    const raw = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? "{}")
    for (const [id, d] of Object.entries(raw ?? {}))
      if (
        typeof d?.body === "string" &&
        typeof d?.customer === "string" &&
        typeof d?.startedAt === "string"
      ) {
        // 고른 후보 참조는 꼴이 맞을 때만(깨지면 참조 없이 — 서버가 검사하므로 꾸민 값도 400)
        const ref = d.ref
        const okRef =
          typeof ref?.runId === "string" &&
          Number.isInteger(ref?.index) &&
          ref.index >= 0 &&
          ref.index <= 2
        out.set(id, {
          body: d.body,
          customer: d.customer,
          startedAt: d.startedAt,
          ...(okRef ? { ref: { runId: ref.runId, index: ref.index } } : {}),
        })
      }
  } catch {
    // 저장소를 쓸 수 없음 · 깨진 값 — 메모리에만
  }
  return out
}

const drafts = loadDrafts()

/**
 * 차례 번호 — 대화의 같은 값(상태 · 라벨)을 바꾸는 요청을 보낼 때와 그 값의 이벤트가 올 때 올림. 응답은 번호가 그대로일 때만 그 값을 씀:
 * 그사이 다시 눌렀거나 이벤트(내 것 · 동료 것)가 왔으면 늦게 온 응답이 더 새 값을 덮지 않음. 스냅샷은 모두 지움(screens.md 공통 기준 「늦게 온 응답」 · T-88 · 결정 D-043)
 * @type {Map<string, number>}
 */
const turns = new Map()
/** @param {string} key @returns {number} */
function nextTurn(key) {
  const n = (turns.get(key) ?? 0) + 1
  turns.set(key, n)
  return n
}
/** @param {string} key @param {number | undefined} n */
const isTurn = (key, n) => turns.get(key) === n

/**
 * 보내는 중인 답장 — 대화마다 하나. 답장 칸을 다시 만들어도(다른 대화에 갔다 옴) 그 보내기를 이어 받아 「보내는 중」 · 결과를 그림:
 * 같은 글을 다른 clientId로 두 번 보내지 않고, 늦게 온 성공이 그사이 이어 쓴 글을 지우지 않음(screens.md 공통 기준 「늦게 온 응답」 · T-89 · 결정 D-043)
 * @typedef {{ body: string, clientId: string, ref: SuggestionRef | undefined, statusTurn: number | undefined, done: Promise<import("./lib.js").Reply> }} Sending
 * @type {Map<string, Sending>}
 */
const replying = new Map()

/**
 * 보낸 뒤 칸에 남길 글 — 보낸 글로 시작하면 그 뒤에 이어 쓴 글만 · 보낸 글을 고쳤으면 그대로(보내는 동안 쓴 글을 지우지 않음 · T-89)
 * @param {string} value @param {string} sent
 */
function afterSent(value, sent) {
  const v = value.trimStart()
  return v.startsWith(sent) ? v.slice(sent.length).trimStart() : value
}

/**
 * 보낸 답장을 상태에 — 한 번(어느 답장 칸이 받든). 쓰던 글은 보낸 글을 뗀 나머지로 · 고른 후보 참조는 보낸 것과 같을 때만 지움(그사이 새로 고른 후보는 남음)
 * @param {string} id @param {Sending} job @param {import("./lib.js").Reply} r
 */
function replied(id, job, r) {
  if (replying.get(id) === job) replying.delete(id)
  if (r.status !== 200 && r.status !== 201) return
  const d = drafts.get(id)
  if (d) {
    const sameRef =
      d.ref?.runId === job.ref?.runId && d.ref?.index === job.ref?.index
    setDraft(id, afterSent(d.body, job.body), sameRef ? null : d.ref)
  }
  const c = state.convs.get(id)
  if (!c) return
  /** @type {Message} */
  const m = r.data.message
  if (!c.messages.some((x) => x.id === m.id)) c.messages.push(m)
  // 대기에 답하면 처리 중(서버 규칙 — inbox.js reply) · 그사이 상태 이벤트가 왔으면 그 값 그대로
  if (c.status === "waiting" && isTurn(`status:${id}`, job.statusTurn))
    c.status = "in_progress"
  if (m.createdAt >= c.lastMessageAt) {
    c.lastMessageAt = m.createdAt
    c.preview = previewOf(m.body)
  }
  c.unread = 0
  drawRows()
  if (state.drawnId === id && !state.lost) {
    drawMessages(c, true)
    drawHead(c)
  }
}

function saveDrafts() {
  try {
    sessionStorage.setItem(
      DRAFT_KEY,
      JSON.stringify(Object.fromEntries(drafts)),
    )
  } catch {
    // 저장소를 쓸 수 없음 — 메모리에만(이 탭이 살아 있는 동안은 남음)
  }
}

/**
 * 쓰던 글 — 비면 지움(고른 후보 참조도 함께 — A12) · 원래 대화 표시(손님 · 시작 시각)를 함께 둠
 * @param {string} id @param {string} body @param {SuggestionRef | null} [ref] 고른 후보(undefined면 앞 값 그대로)
 */
function setDraft(id, body, ref) {
  if (!body) drafts.delete(id)
  else {
    const c = state.convs.get(id)
    const prev = drafts.get(id)
    const keep = ref === undefined ? prev?.ref : (ref ?? undefined)
    drafts.set(id, {
      body,
      customer: c?.customer ?? prev?.customer ?? "",
      startedAt:
        c?.messages[0]?.createdAt ?? prev?.startedAt ?? c?.lastMessageAt ?? "",
      ...(keep ? { ref: keep } : {}),
    })
  }
  saveDrafts()
}

// ───── 그리기 도우미 ─────

/** 상태 알약 — 시험 · 장면은 data-status로 고른다(알약 차례 · 「라벨이 아닌 것」으로 고르지 않음 — 시험 위생 ⑳) @param {Status} s */
function statusBadge(s) {
  const b = /** @type {HTMLElement} */ (
    part({ k: "badge", tone: STATUS_TONE[s], t: T.status[s] })
  )
  b.dataset.status = s
  return b
}

/**
 * 자동 분류 태그 배지(SC-3.4) — 태그 이름 · 분류하는 중(회전 표시) · 실패 「분류하지 못했습니다」 · 접근 이름은 「자동 분류 태그 …」
 * @param {string | null} tag
 */
function tagBadge(tag) {
  const name =
    tag === null
      ? TG.pending
      : tag === "failed"
        ? TG.failed
        : (TG.names[/** @type {Tag} */ (tag)] ?? tag)
  const b = /** @type {HTMLElement} */ (
    part(
      tag === "failed"
        ? { k: "badge", tone: "danger", t: name }
        : tag === null
          ? { k: "badge", t: name }
          : { k: "badge", i: "tag", t: name },
    )
  )
  b.dataset.tag = tag ?? "pending"
  b.setAttribute("aria-label", TG.label(name))
  b.setAttribute("role", "img")
  if (tag === null) {
    b.prepend(el("span", "s-spin"))
    b.setAttribute("aria-busy", "true")
  }
  return b
}

/** 채널 아이콘(접근 이름) @param {Channel} c */
const channelGlyph = (c) =>
  part({ k: "glyph", i: CHANNEL_ICON[c], t: T.channel[c] })

/** 라벨 색 — 만든 차례로 돌림(README N48) @param {string} id */
const labelTone = (id) => {
  const i = state.labels.findIndex((l) => l.id === id)
  return i < 0 ? "neutral" : LABEL_TONES[i % LABEL_TONES.length]
}

/** 라벨 알약(색 점 · 한 줄로 자르고 전체는 칸 제목 — 화면 정리 A5) @param {Label} l */
function labelBadge(l) {
  const b = /** @type {HTMLElement} */ (
    part({
      k: "badge",
      v: "outline",
      dot: true,
      tone: labelTone(l.id),
      t: l.name,
    })
  )
  b.title = l.name
  b.dataset.label = l.id
  return b
}

/** 라벨마다 달린 대화 수(스냅샷 상태에서 셈 — README N47) */
function labelCounts() {
  /** @type {Map<string, number>} */
  const n = new Map()
  for (const c of state.convs.values())
    for (const l of c.labels ?? []) n.set(l.id, (n.get(l.id) ?? 0) + 1)
  return n
}

/** 안의 요소(꼭 있음) @param {Element} root @param {string} sel */
const sub = (root, sel) => /** @type {HTMLElement} */ (root.querySelector(sel))

/** 같은 자리에 하나만 — 띠 · 빈 상태 칸 @param {HTMLElement} slot @param {Element | null} e */
const put = (slot, e) => slot.replaceChildren(...(e ? [e] : []))

/** 마지막 글 앞 40자(공백은 한 칸 — api.md preview) @param {string} body */
const previewOf = (body) =>
  [...body.replace(/\s+/g, " ")].slice(0, PREVIEW_MAX).join("")

/** 스크롤하는 칸 — 768 이상은 열 · 360은 쪽 @param {HTMLElement} e @returns {HTMLElement} */
function scrollerOf(e) {
  for (let p = e.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY
    if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight)
      return p
  }
  return /** @type {HTMLElement} */ (document.scrollingElement)
}

/** 칸 안에서 보이는 아래 끝(쪽이면 화면 아래) @param {HTMLElement} sc */
const viewBottom = (sc) =>
  sc === document.scrollingElement
    ? innerHeight
    : sc.getBoundingClientRect().bottom
/** 칸 안에서 보이는 위 끝 @param {HTMLElement} sc */
const viewTop = (sc) =>
  sc === document.scrollingElement ? 0 : sc.getBoundingClientRect().top

/** 칸을 dy만큼 스크롤 @param {HTMLElement} sc @param {number} dy */
function scrollBy(sc, dy) {
  if (sc === document.scrollingElement) window.scrollBy(0, dy)
  else sc.scrollTop += dy
}

/** 알림(아래) — 상태 바꿈 성공 · 복사 @param {string} t */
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
 * @param {{ focus?: string }} [o] focus: 열 때 초점을 줄 칸(없으면 첫 메뉴 항목)
 */
function popover(anchor, opener, label, build, o = {}) {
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
    // 닫혔음을 알림 — 열린 동안 미룬 다시 그리기(대화 머리)가 이때 그림
    anchor.dispatchEvent(new Event("a-closed", { bubbles: true }))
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
    // 안쪽의 초점 못 받는 곳(체크 상자 그림 · 제목)을 눌러도 초점이 창에 남게 — 없으면 초점이 body로 빠져 아래 focusout이 닫음
    win.tabIndex = -1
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
      win.querySelector(
        o.focus ?? "[role^='menuitem']:not([aria-disabled='true'])",
      )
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
      // 먼저 스트림을 닫음 — 서버가 세션의 스트림을 닫아 「다시 연결하는 중」이 번쩍이지 않게
      closeStream()
      await api("/api/session/logout", { method: "POST", body: {} })
      location.assign("/login")
    })
    return b
  }

  // 위 막대 — 데모 표시(모든 폭) · 360은 고객사 · 로그아웃도(레일이 없는 폭) · 연결 띠(쪽 폭 — 시안 C 「연결 띠」)
  const top = el("header", "w-top")
  const narrow = el("div", "s-row")
  narrow.dataset.widths = "360"
  narrow.dataset.v = "between"
  // 360은 레일이 없어 위 막대의 아이콘 단추로 모의 채널 쪽에 감(README N60)
  const mockBtn = /** @type {HTMLButtonElement} */ (
    part({ k: "icon", i: "flask-conical", t: M.nav })
  )
  mockBtn.addEventListener("click", () => go("/inbox/mock-channel"))
  $.mockBtn = mockBtn
  // 교환 · 환불 · 입금 대조도 같은 꼴(결정 D-050 R12 — 아래 탭은 SH-2 몫)
  const returnsBtn = /** @type {HTMLButtonElement} */ (
    part({ k: "icon", i: "package-open", t: RT.nav })
  )
  returnsBtn.addEventListener("click", () => go("/inbox/returns"))
  const depositsBtn = /** @type {HTMLButtonElement} */ (
    part({ k: "icon", i: "wallet", t: RT.depositsNav })
  )
  depositsBtn.addEventListener("click", () => go("/inbox/deposits"))
  $.returnsBtn = returnsBtn
  $.depositsBtn = depositsBtn
  const ends = el("div", "s-row")
  ends.append(returnsBtn, depositsBtn, mockBtn, logout())
  narrow.append(
    part({ k: "text", strong: true, i: "store", t: session.tenant.name }),
    ends,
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
  $.top = top

  // 레일(768 이상) — 고객사 · 구역 메뉴 · 내 이름 · 로그아웃
  // 레일은 옆 칸(aside) — 고객사 · 구역 메뉴 · 내 이름 · 로그아웃(랜드마크 안 · axe region)
  const rail = el("aside", "w-rail")
  rail.setAttribute("aria-label", T.railLabel)
  const nav = part({
    k: "nav",
    v: "rail",
    label: T.sections,
    items: [
      { i: "inbox", t: T.inquiries, sel: true },
      { i: "package-open", t: RT.nav },
      { i: "wallet", t: RT.depositsNav },
      { i: "flask-conical", t: M.nav },
    ],
  })
  // 구역 메뉴 — 문의 · 교환 · 환불 · 입금 대조(SC-4 · SC-4.2 — 결정 D-050 R12) · 모의 채널(SC-7 · 1280 · 768 레일 — README N60)
  const paths = NAV_PATHS
  nav.querySelectorAll("a").forEach((a, i) => {
    a.setAttribute("href", paths[i])
    a.addEventListener("click", (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
      e.preventDefault()
      go(paths[i])
    })
  })
  $.nav = /** @type {HTMLElement} */ (nav)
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
  // 라벨 묶음(SC-2.1 · 1280만 — 768 · 360은 목록 머리 보기 이름 단추의 서랍 · README N49)
  const labelNav = el("div", "a-labels")
  labelNav.dataset.widths = "1280"
  $.labelNav = labelNav
  rail.append(
    railRow({ i: "store" }, session.tenant.name),
    nav,
    labelNav,
    me,
    logout(),
  )

  // 본문(main) 안에 목록 · 대화 칸 — 360에서 한 칸만 보여도 main은 하나(axe landmark-one-main)
  const body = el("main", "w-body")
  body.dataset.cols = "3"
  const list = el("section", "w-col")
  list.dataset.key = "list"
  list.setAttribute("aria-label", T.listLabel)
  const main = el("section", "w-col")
  main.dataset.key = "main"
  main.setAttribute("aria-label", T.convLabel)
  // 옆 칸(SC-3.3 — 1280 셋째 열 · 768 서랍 · 360 한 칸) · Esc로 닫음(서랍 · 한 칸일 때)
  const side = el("section", "w-col")
  side.dataset.key = "side"
  side.setAttribute("aria-label", O.side)
  side.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && $.frame.dataset.focus === "side") {
      e.preventDefault()
      closeSide()
    }
  })
  // 쪽 제목(h1) — 눈에는 레일 · 머리가 대신함(axe page-has-heading-one · 칸 흐름 밖 .s-sr)
  const h1 = el("h1", "s-sr", T.product)
  body.append(h1, list, main, side)
  frame.append(top, rail, body)
  $.body = body
  $.h1 = h1
  $.list = list
  $.main = main
  $.side = side
  listColumn()
  drawBand()
  return frame
}

/** 연결 띠 — 연결됨이면 없음 · 띠는 위 막대 안 쪽 폭(parts.css `.w-top > .s-banner`) */
function drawBand() {
  $.top.querySelector(":scope > .s-banner[data-phase]")?.remove()
  /** @type {Record<Exclude<Phase, "live">, [string, string, string, string]>} */
  const look = {
    connecting: ["info", "loader-circle", T.connecting, T.connectingHint],
    reconnecting: ["warning", "wifi-off", T.reconnecting, T.reconnectingHint],
    resync: ["info", "refresh-cw", T.resyncing, T.resyncingHint],
    notReady: ["warning", "hourglass", T.notReady, T.notReadyHint],
    failing: ["danger", "wifi-off", T.failed, T.failedHint],
  }
  if (state.phase === "live") return
  const [tone, i, t, d] = look[state.phase]
  const band = /** @type {HTMLElement} */ (
    part({
      k: "banner",
      v: "band",
      tone,
      i,
      t,
      d,
      act:
        state.phase === "failing"
          ? [{ k: "button", v: "secondary", sz: "sm", t: T.retry }]
          : undefined,
    })
  )
  band.dataset.phase = state.phase
  band.querySelector("button")?.addEventListener("click", () => {
    state.failures = 0
    openStream()
  })
  // 연결 띠가 사고 띠보다 위
  $.top.insertBefore(band, $.top.querySelector(":scope > [data-incident]"))
}

/** 충돌이 풀리지 않은 대화(목록 차례 — 최근 순) */
const needingReview = () =>
  [...state.convs.values()].filter((c) => c.needsReview).sort(byRecent)

/**
 * 충돌 요약 둘 — 목록 위 「확인이 필요한 문의 N건」(SC-2) · 셸 띠 「모의 채널에서 사고를 일으킨 문의가 있습니다」 + 첫 문의(SH-1 · README N60)
 * 모두 풀리면 사라짐. 셸 띠는 쪽 폭(위 막대 안 — 연결 띠 아래) · 모의 채널 쪽에서도 보임
 */
function drawReviewNotices() {
  const open = needingReview()
  put(
    $.reviewNotice,
    open.length
      ? part({ k: "banner", tone: "warning", t: W.reviewSummary(open.length) })
      : null,
  )
  $.top.querySelector(":scope > [data-incident]")?.remove()
  if (!open.length) return
  const band = /** @type {HTMLElement} */ (
    part({
      k: "banner",
      v: "band",
      tone: "warning",
      t: W.incident,
      act: [{ k: "button", v: "secondary", sz: "sm", t: W.incidentOpen }],
    })
  )
  band.dataset.incident = ""
  band.querySelector("button")?.addEventListener("click", () => {
    const first = needingReview()[0]
    if (first) go(`/inbox/c/${first.id}`)
  })
  $.top.append(band)
}

/** @param {Phase} p */
function setPhase(p) {
  if (state.phase === p) return
  state.phase = p
  drawBand()
  if (!state.ready) drawListWaiting()
}

// ───── 스트림(인박스 — EventSource 하나 · SH-1) ─────

/** 새로 열어도 붙기 전까지 바꾸지 않는 띠 @type {Phase[]} */
const HELD = ["reconnecting", "failing", "notReady"]

function closeStream() {
  clearTimeout(state.retryTimer)
  clearTimeout(state.watchdog)
  state.es?.close()
  state.es = null
}

/** 25초 동안 아무것도 안 오면(핑 포함) 끊김으로 보고(「다시 연결하는 중」 — E46 · E81) 닫고 새로 엶(README N33) */
function watch() {
  clearTimeout(state.watchdog)
  state.watchdog = setTimeout(() => {
    if (!state.es) return
    failed()
    openStream()
  }, WATCH_MS)
}

/** 새로 엶 — 새 EventSource는 Last-Event-ID가 없어 스냅샷부터(처음 · 감시 · 닫힌 실패 · bfcache · 다시 시도) */
function openStream() {
  closeStream()
  const es = new EventSource(
    `/api/inbox/stream?agent=${encodeURIComponent(state.agentId ?? "")}`,
  )
  state.es = es
  state.expectSnap = true
  // 끊김 · 거듭 실패 · 준비 중은 붙을 때까지 그대로(「다시 맞추는 중」은 붙은 뒤 — 화면 명세 연결 띠) — 그 밖은 처음이면 「연결하는 중」 · 아니면 「다시 맞추는 중」
  if (!HELD.includes(state.phase))
    setPhase(state.ready ? "resync" : "connecting")
  watch()
  const mine = () => state.es === es
  es.addEventListener("open", () => {
    if (!mine()) return
    watch()
    state.failures = 0
    // 스냅샷을 줄 연결이면 받을 때까지 「다시 맞추는 중」 — Last-Event-ID로 이어 붙었으면 바로 연결됨
    if (state.expectSnap) setPhase(state.ready ? "resync" : "connecting")
    else setPhase("live")
  })
  es.addEventListener("error", () => {
    if (!mine()) return
    if (es.readyState === EventSource.CLOSED) {
      // 200이 아닌 응답 — 브라우저가 다시 붙지 않음. 까닭을 세션으로 물음
      state.es = null
      clearTimeout(state.watchdog)
      void closedFailure()
      return
    }
    // 끊김 — 브라우저가 retry 뒤 Last-Event-ID를 실어 다시 붙음(스냅샷 전이면 ID가 없어 다시 스냅샷)
    failed()
  })
  es.addEventListener("ping", () => {
    if (mine()) watch()
  })
  es.addEventListener("snapshot", (e) => {
    if (!mine()) return
    watch()
    onSnapshot(/** @type {MessageEvent} */ (e))
  })
  for (const type of EVENTS)
    es.addEventListener(type, (e) => {
      if (!mine()) return
      watch()
      onEvent(type, /** @type {MessageEvent} */ (e))
    })
}

/** 실패 하나 — 거듭되면 「실시간 연결이 되지 않습니다」(위젯과 같은 문턱 — README N34) */
function failed() {
  state.failures++
  setPhase(state.failures >= FAIL_AFTER ? "failing" : "reconnecting")
}

/** 닫힌 실패 — 401은 로그인으로(서버가 다시 떠 세션이 없음 · E82) · 503은 준비 중 · 그 밖은 늘려 가는 간격으로 새로 엶 */
async function closedFailure() {
  const r = await api("/api/session")
  if (state.es) return
  if (r.status === 401) {
    toLogin()
    return
  }
  // 다른 탭에서 다른 계정으로 다시 로그인(스트림 409) — 옛 계정 화면을 두지 않고 지금 계정으로 새로 읽음(E17 · T-206)
  if (r.status === 200 && r.data?.agent?.id !== state.agentId) {
    location.reload()
    return
  }
  if (r.status === 503) {
    state.failures++
    setPhase("notReady")
  } else failed()
  clearTimeout(state.retryTimer)
  state.retryTimer = setTimeout(
    openStream,
    retryDelay(state.failures, RETRY_SCALE),
  )
}

/** 스냅샷 — 서버 상태를 통째로 바꿈(쓰던 글 · 답장 칸은 따로 · 반쪽 덩이는 EventSource가 알리지 않음) @param {MessageEvent} e */
function onSnapshot(e) {
  /** @type {any} */
  let data
  try {
    data = JSON.parse(e.data)
  } catch {
    return
  }
  const id = parseEventId(e.lastEventId)
  if (!id || id.generation !== data?.generation) return
  if (!Array.isArray(data.conversations)) return
  const changed =
    state.generation !== null && state.generation !== id.generation
  state.generation = id.generation
  state.lastId = id
  state.convs = new Map(
    /** @type {Conversation[]} */ (data.conversations).map((c) => [
      c.id,
      normalized(c),
    ]),
  )
  state.labels = Array.isArray(data.labels) ? data.labels : []
  state.aiMode = data.aiMode === "live" ? "live" : "mock"
  turns.clear()
  state.ready = true
  state.expectSnap = false
  state.failures = 0
  if (changed) state.limit = PAGE
  setPhase("live")
  put($.listNotice, null)
  drawRows()
  drawLabelNav()
  drawReviewNotices()
  refreshOpen(changed)
  labelUi.fill?.()
  // 처리 건 · 입금 대조 쪽은 스냅샷에 없음 — 다시 붙은 동안 놓친 바뀜을 새로 받음(R7)
  returnsUi.refresh()
}

/** 서버가 준 대화 — 순서마다 더한 칸의 빈 값(라벨 · 주문 · 충돌 · 웹훅 기록) @param {any} c @returns {Conversation} */
const normalized = (c) => ({
  ...c,
  labels: c.labels ?? [],
  messages: c.messages ?? [],
  order: c.order ?? null,
  tag: c.tag ?? null,
  needsReview: Boolean(c.needsReview),
  review: c.review ?? null,
  webhookLog: Array.isArray(c.webhookLog) ? c.webhookLog : [],
  returns: Array.isArray(c.returns) ? c.returns : [],
})

/** 이벤트 하나 — 들고 있는 것보다 새것만(E48) @param {(typeof EVENTS)[number]} type @param {MessageEvent} e */
function onEvent(type, e) {
  const id = parseEventId(e.lastEventId)
  if (!isNewer(state.lastId, id)) return
  state.lastId = id
  /** @type {any} */
  let d
  try {
    d = JSON.parse(e.data)
  } catch {
    return
  }
  if (type === "conversation.created") {
    if (state.convs.has(d.id)) return
    state.convs.set(d.id, normalized({ ...d, messages: [] }))
    drawRows()
    return
  }
  if (type === "deposit.updated") {
    returnsUi.onDeposit()
    return
  }
  if (type === "return.updated") {
    /** @type {ReturnCase} */
    const next = d.case
    const owner = state.convs.get(d.conversationId)
    if (owner) {
      const at = owner.returns.findIndex((x) => x.id === next.id)
      if (at < 0) owner.returns = [...owner.returns, next]
      else if (owner.returns[at].version <= next.version)
        owner.returns = owner.returns.map((x, i) => (i === at ? next : x))
      if (isOpen(owner)) drawSide(owner)
    }
    returnsUi.onReturn(d)
    return
  }
  if (type === "label.created") {
    if (state.labels.some((l) => l.id === d.id)) return
    state.labels.push({ id: d.id, name: d.name })
    drawLabelNav()
    // 주소의 라벨이 이제 생겼으면(드묾) 거른 목록도 다시
    if (state.label === d.id) drawRows()
    labelUi.fill?.()
    return
  }
  const c = state.convs.get(d.conversationId)
  if (!c) return
  if (type === "message.created") {
    /** @type {Message} */
    const m = d.message
    if (c.messages.some((x) => x.id === m.id)) return
    // 새 대화의 첫 손님 글은 conversation.created 요약의 안 읽은 수에 이미 들어 있음(대화는 첫 글로 생김)
    const counted = c.messages.length === 0
    c.messages.push(m)
    if (m.createdAt >= c.lastMessageAt) {
      c.lastMessageAt = m.createdAt
      c.preview = previewOf(m.body)
    }
    if (m.author === "customer" && !counted) c.unread++
    drawRows()
    if (state.openId === c.id && state.drawnId === c.id && !state.lost)
      drawMessages(c, false)
  } else if (type === "conversation.status") {
    nextTurn(`status:${c.id}`)
    if (c.status === d.status) return
    c.status = d.status
    drawRows()
    if (state.openId === c.id && state.drawnId === c.id && !state.lost)
      drawHead(c)
  } else if (type === "conversation.read") {
    if (c.unread === 0) return
    c.unread = 0
    drawRows()
  } else if (type === "conversation.labels") {
    nextTurn(`labels:${c.id}`)
    /** @type {Label[]} */
    const next = d.labels
    if (JSON.stringify(next) === JSON.stringify(c.labels)) return
    c.labels = next
    drawRows()
    drawLabelNav()
    // 말풍선이 열린 동안은 체크만 제자리에서 바꾸고 머리 알약은 닫힌 뒤(README N44 · N51)
    if (labelUi.id === c.id) labelUi.fill?.()
    if (state.openId === c.id && state.drawnId === c.id && !state.lost)
      drawHead(c)
  } else if (type === "conversation.review") {
    /** @type {Review | null} */
    const next = d.review ?? null
    if (JSON.stringify(next) === JSON.stringify(c.review)) return
    c.review = next
    c.needsReview = next !== null
    drawRows()
    drawReviewNotices()
    if (isOpen(c)) drawReview(c)
  } else if (type === "conversation.tag") {
    const next = d.tag ?? null
    if (next === c.tag) return
    c.tag = next
    drawRows()
    if (isOpen(c)) drawHead(c)
  } else if (type === "conversation.order") {
    /** @type {Order | null} */
    const next = d.order ?? null
    if (JSON.stringify(next) === JSON.stringify(c.order)) return
    c.order = next
    if (isOpen(c)) drawSide(c)
  } else if (type === "webhook.logged") {
    /** @type {HookLog} */
    const row = {
      eventId: d.eventId,
      version: d.version,
      status: d.status,
      result: d.result,
      receivedAt: d.receivedAt,
    }
    if (c.webhookLog.some((x) => x.eventId === row.eventId)) return
    c.webhookLog = [...c.webhookLog, row].slice(-HOOK_LOG_MAX)
    if (isOpen(c)) {
      drawHooks(c)
      // 「풀림」 띠의 반영 버전 · 시각은 반영 기록이 온 뒤에 채움
      if (state.resolved) drawReview(c)
    }
  }
}

/** 이 대화가 대화 칸에 그려져 있음(복구 안 됨이 아님) @param {Summary} c */
const isOpen = (c) =>
  state.openId === c.id && state.drawnId === c.id && !state.lost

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
      setFilter(state.tab, opts[i], state.label)
    })
    // 태그 묶음(SC-3.4 거르기 · 결정 D-049 P8) — 채널과 함께 걸림 · 값은 태그 열만(분류하는 중 · 실패는 거르기 값이 아님)
    const tagOpts = [null, ...TAGS]
    const tm = part({
      k: "menu",
      title: TG.filterTitle,
      items: tagOpts.map((t) => ({
        t: t ? TG.names[t] : TG.all,
        // 「모든 태그」만 아이콘(열 줄마다 같은 아이콘은 읽을 거리만 늘림)
        ...(t ? {} : { i: "tag" }),
        check: true,
        sel: state.tag === t,
      })),
    })
    onItems(tm, (_li, i) => {
      pop.close()
      setFilter(state.tab, state.channel, state.label, tagOpts[i])
    })
    return [m, tm]
  })
  // 보기 이름 — 1280은 제목 글 · 768 · 360은 누르면 라벨 서랍(와이어프레임 W13 권고 · README N49)
  const title = /** @type {HTMLElement} */ (
    part({ k: "title", lv: 2, t: T.listTitle })
  )
  const titleText = sub(title, "span")
  titleText.dataset.widths = "1280"
  const viewBtn = /** @type {HTMLButtonElement} */ (
    part({ k: "button", v: "ghost", t: T.listTitle, caret: true })
  )
  viewBtn.dataset.widths = "360 768"
  viewBtn.setAttribute("aria-haspopup", "dialog")
  viewBtn.addEventListener("click", () => openLabelDrawer(viewBtn))
  title.append(viewBtn)
  $.viewTitle = titleText
  $.viewBtn = viewBtn
  head.append(title, anchor)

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
  // 목록 위 요약 「확인이 필요한 문의 N건」(와이어프레임 SC-2 「확인 필요 요약」 — 상태 탭 아래)
  const review = el("div", "a-slot")
  $.reviewNotice = review
  const more = el("div", "a-slot")
  const moreBtn = /** @type {HTMLButtonElement} */ (
    part({ k: "button", v: "secondary", t: T.more })
  )
  moreBtn.addEventListener("click", () => {
    state.limit += PAGE
    drawRows()
  })
  $.tabs = /** @type {HTMLElement} */ (tabs)
  $.rows = panel
  $.listNotice = notice
  $.more = more
  $.moreBtn = moreBtn
  tabButtons(tabs, panel)
  $.list.append(head, tabs, review, notice, panel, more)
  drawListWaiting()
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
    b.addEventListener("click", () =>
      setFilter(TABS[i], state.channel, state.label),
    )
    b.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return
      e.preventDefault()
      const j =
        (i + (e.key === "ArrowRight" ? 1 : -1) + all.length) % all.length
      all[j].focus()
      setFilter(TABS[j], state.channel, state.label)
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
  // 거른 채널 · 태그는 단추 이름에(눈으로는 점)
  const name = [
    T.filter,
    ...(state.channel ? [T.channel[state.channel]] : []),
    ...(state.tag ? [TG.names[state.tag]] : []),
  ].join(" · ")
  $.filterBtn.setAttribute("aria-label", name)
  $.filterBtn.title = name
  $.filterBtn.querySelector(".s-dot")?.remove()
  if (state.channel || state.tag) {
    const d = el("span", "s-dot")
    d.dataset.tone = "accent"
    $.filterBtn.append(d)
  }
}

/**
 * 거르기 — 스냅샷 상태 안에서(목록 API를 부르지 않음 · README N32) · 상태 탭 · 채널 · 라벨이 함께 걸림(README N50)
 * @param {(typeof TABS)[number]} tab @param {Channel | null} channel @param {string | null} label @param {Tag | null} [tag] 없으면 지금 태그 그대로
 */
function setFilter(tab, channel, label, tag = state.tag) {
  state.tab = tab
  state.channel = channel
  state.label = label
  state.tag = tag
  state.limit = PAGE
  state.stick = null
  markTab()
  // 주소 쿼리에 남김 — 새로고침 · 링크 복사가 같은 화면 · 방문 기록은 쌓지 않음(README N37)
  history.replaceState(history.state, "", location.pathname + filterQuery())
  // 줄을 비우고 그림 — 열어 둔 줄도 새 거르기를 따름
  $.rows.replaceChildren()
  drawRows()
  drawLabelNav()
}

/** 주소 쿼리 → 거르기(모르는 값은 기본) — 바뀌었으면 true */
function readFilter() {
  const q = new URLSearchParams(location.search)
  const tab = /** @type {any} */ (q.get("status"))
  const ch = /** @type {any} */ (q.get("channel"))
  // 라벨은 모르는 값도 그대로 둠 — 이 고객사에 없으면 「찾을 수 없습니다」(README N50 · E89)
  const label = q.get("label") || null
  const tg = /** @type {any} */ (q.get("tag"))
  const next = {
    tab: TABS.includes(tab) ? tab : "waiting",
    channel: CHANNELS.includes(ch) ? ch : null,
    label,
    // 태그는 모르는 값이면 기본(거르지 않음 — 채널과 같음 · screens.md SC-2)
    tag: /** @type {Tag | null} */ (TAGS.includes(tg) ? tg : null),
  }
  const changed =
    next.tab !== state.tab ||
    next.channel !== state.channel ||
    next.label !== state.label ||
    next.tag !== state.tag
  state.tab = next.tab
  state.channel = next.channel
  state.label = next.label
  state.tag = next.tag
  return changed
}

/** 거르기 → 주소 쿼리(기본 대기 · 채널 없음은 쓰지 않음 — 목록 API와 같은 이름) */
function filterQuery() {
  const q = new URLSearchParams()
  if (state.tab !== "waiting") q.set("status", state.tab)
  if (state.channel) q.set("channel", state.channel)
  if (state.tag) q.set("tag", state.tag)
  if (state.label) q.set("label", state.label)
  const s = q.toString()
  return s ? `?${s}` : ""
}

/** 스냅샷 전 — 줄 모양 자리 표시 · 거듭 실패면 「문의를 불러오지 못했습니다」(다시 시도는 연결 띠에) */
function drawListWaiting() {
  if (state.phase === "failing") {
    $.rows.removeAttribute("aria-busy")
    $.rows.replaceChildren()
    put($.listNotice, part({ k: "banner", tone: "danger", t: T.listFailed }))
    return
  }
  put($.listNotice, null)
  if ($.rows.querySelector(":scope > .s-skel")) return
  $.rows.setAttribute("aria-busy", "true")
  $.rows.replaceChildren(part({ k: "skeleton", v: "items", l: 4 }))
}

/** 최근 글 순(같으면 대화 ID — api.md 정렬) @param {Summary} a @param {Summary} b */
const byRecent = (a, b) =>
  a.lastMessageAt !== b.lastMessageAt
    ? a.lastMessageAt < b.lastMessageAt
      ? 1
      : -1
    : a.id < b.id
      ? 1
      : a.id > b.id
        ? -1
        : 0

/**
 * 지금 거르기에 맞는 대화(최근 순) — 마지막으로 연 대화의 줄이 목록에 있으면 상태가 바뀌어 거르기에 맞지 않아도 남김(SC-2 「고른 줄은 그대로」 ·
 * 거르기를 바꾸거나 다른 대화를 열면 빠짐 · 목록으로 돌아와도 남아 보던 줄로 초점이 돌아감)
 * @param {string | null} keep
 */
const filtered = (keep) =>
  [...state.convs.values()]
    .filter(
      (c) =>
        c.id === keep ||
        ((state.tab === "all" || c.status === state.tab) &&
          (!state.channel || c.channel === state.channel) &&
          (!state.tag || c.tag === state.tag) &&
          (!state.label || c.labels.some((l) => l.id === state.label))),
    )
    .sort(byRecent)

/** 줄 모양을 바꾸는 값 — 같으면 줄을 그대로 둠(초점 · 스크롤) @param {Summary} c */
const rowSig = (c) =>
  JSON.stringify([
    c.status,
    c.unread > 0,
    c.preview,
    c.lastMessageAt,
    c.customer,
    c.channel,
    c.labels.map((l) => [l.id, l.name, labelTone(l.id)]),
    c.needsReview,
    c.tag,
  ])

/** 줄 옮기기 — 상태를 지키며 옮기는 moveBefore가 있으면 그것(초점이 남음) @param {Element} row @param {Element | null} ref */
function moveRow(row, ref) {
  const p = /** @type {any} */ ($.rows)
  if (row.isConnected && typeof p.moveBefore === "function") {
    try {
      p.moveBefore(row, ref)
      return
    } catch {
      // 옮길 수 없는 자리 — 아래로
    }
  }
  $.rows.insertBefore(row, ref)
}

/**
 * 목록 다시 그리기 — 줄은 대화 ID로 이어 씀(바뀐 줄만 새로) · 고른 줄 · 초점 · 스크롤 자리는 그대로
 * 위로 스크롤해 둔 동안 새 줄이 위에 붙으면 보던 줄이 같은 자리에 남게 스크롤을 맞춘다(맨 위를 보고 있으면 새 줄이 보임)
 */
function drawRows() {
  if (!state.ready) return drawListWaiting()
  $.rows.removeAttribute("aria-busy")
  const stuck =
    state.stick &&
    $.rows.querySelector(`:scope > a.s-item[data-id="${state.stick}"]`)
      ? state.stick
      : null
  const all = filtered(stuck)
  const shown = all.slice(0, state.limit)
  if (!shown.length) {
    const narrowed =
      state.tab !== "all" ||
      state.channel !== null ||
      state.tag !== null ||
      state.label !== null
    // 주소의 라벨이 이 고객사에 없음(남의 것 · 서버가 다시 떠 사라짐) — 몰래 풀지 않고 알림(README N50 · E89)
    const missing =
      state.label !== null && !state.labels.some((l) => l.id === state.label)
    /** @type {any[]} */
    const act = []
    const e = part({
      k: "empty",
      i: missing ? "search" : narrowed ? "list-filter" : "inbox",
      t: missing
        ? L.missing
        : state.label
          ? L.emptyFiltered
          : narrowed
            ? T.emptyFiltered
            : T.emptyAll,
      d: missing ? L.missingHint : undefined,
      act: narrowed
        ? [{ k: "button", v: "secondary", sz: "sm", t: T.clearFilter }]
        : act,
    })
    e.querySelector("button")?.addEventListener("click", () =>
      setFilter("all", null, null, null),
    )
    $.rows.replaceChildren(e)
    put($.more, null)
    return
  }
  const active = /** @type {HTMLElement | null} */ (document.activeElement)
  const focusId = $.rows.contains(active)
    ? (active?.closest("a.s-item")?.getAttribute("data-id") ?? null)
    : null
  // 보던 줄(스크롤이 맨 위가 아닐 때만)
  const sc = scrollerOf($.rows)
  /** @type {{ id: string, top: number } | null} */
  let anchor = null
  if (sc.scrollTop > 0) {
    const top = viewTop(sc)
    for (const r of $.rows.querySelectorAll(":scope > a.s-item")) {
      const box = r.getBoundingClientRect()
      if (box.bottom > top) {
        anchor = { id: r.getAttribute("data-id") ?? "", top: box.top }
        break
      }
    }
  }
  /** @type {Map<string, HTMLElement>} */
  const old = new Map()
  for (const ch of [...$.rows.children]) {
    const id = ch.matches("a.s-item") ? ch.getAttribute("data-id") : null
    if (id) old.set(id, /** @type {HTMLElement} */ (ch))
    else ch.remove()
  }
  const keep = new Set(shown.map((c) => c.id))
  for (const [id, r] of old) if (!keep.has(id)) r.remove()
  shown.forEach((c, i) => {
    let r = old.get(c.id)
    const sig = rowSig(c)
    if (!r || r.dataset.sig !== sig) {
      const fresh = rowOf(c)
      fresh.dataset.sig = sig
      if (r) r.replaceWith(fresh)
      r = fresh
    }
    const at = $.rows.children[i] ?? null
    if (at !== r) moveRow(r, at)
  })
  markRow(state.openId)
  if (focusId) {
    const f = /** @type {HTMLElement | null} */ (
      $.rows.querySelector(`a.s-item[data-id="${focusId}"]`)
    )
    if (f && document.activeElement !== f) f.focus({ preventScroll: true })
  }
  if (anchor) {
    const r = $.rows.querySelector(`a.s-item[data-id="${anchor.id}"]`)
    if (r) {
      const dy = r.getBoundingClientRect().top - anchor.top
      if (dy) scrollBy(sc, dy)
    }
  }
  // 「더 보기」 단추는 하나를 두고 넣고 뺌(누른 뒤에도 초점이 남게)
  if (all.length > state.limit) {
    if ($.moreBtn.parentElement !== $.more) put($.more, $.moreBtn)
  } else put($.more, null)
}

/** 대화 줄 하나 — 누르면 그 대화(주소가 바뀜) @param {Summary} c */
function rowOf(c) {
  const a = el("a", "s-item")
  a.setAttribute("href", `/inbox/c/${c.id}${filterQuery()}`)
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
  const pills = el("div", "s-row a-pills")
  pills.append(statusBadge(c.status))
  // 「확인 필요」 경고 알약 — 상태 알약 바로 뒤(README N61) · data-needs로 고름(띠의 data-review와 겹치지 않게)
  if (c.needsReview) {
    const review = /** @type {HTMLElement} */ (
      part({
        k: "badge",
        tone: "warning",
        i: "triangle-alert",
        t: W.needsReview,
      })
    )
    review.dataset.needs = "review"
    pills.append(review)
  }
  // 자동 분류 태그 — 상태 · 「확인 필요」 뒤 · 라벨 앞(결정 D-049 P8)
  pills.append(tagBadge(c.tag), ...c.labels.map(labelBadge))
  a.append(first, part({ k: "text", t: c.preview }), pills)
  a.addEventListener("click", (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    go(`/inbox/c/${c.id}`)
  })
  return a
}

/** 고른 줄 표시 @param {string | null} id */
function markRow(id) {
  for (const r of $.rows.querySelectorAll(".s-item")) {
    if (/** @type {HTMLElement} */ (r).dataset.id === id)
      r.setAttribute("aria-current", "true")
    else r.removeAttribute("aria-current")
  }
}

// ───── 대화(SC-3) ─────

function noneSelected() {
  state.drawnId = null
  clearSide()
  put(
    $.main,
    part({ k: "empty", i: "messages-square", t: T.noneTitle, d: T.noneHint }),
  )
}

/** 대화 열기 — 뼈대(답장 칸은 바로 씀) · 스냅샷이 있으면 그 상태로 그림 · 읽음 요청 @param {string} id @param {boolean} focus */
function openConversation(id, focus) {
  state.openId = id
  // 앞에 연 대화의 줄이 거르기에 맞지 않으면 이제 빠짐
  if (state.stick !== id) {
    state.stick = id
    if (state.ready) drawRows()
  }
  markRow(id)
  if (state.drawnId !== id) drawConversation(id)
  refreshOpen(false)
  if (focus)
    /** @type {HTMLElement | null} */ ($.main.querySelector("h2"))?.focus()
  void markRead(id)
}

/** 열 때 읽음 처리만(응답으로 그리지 않음 — README N32) · 안 읽은 수는 이벤트 conversation.read로도 옴 @param {string} id */
async function markRead(id) {
  const seq = ++markRead.seq
  const r = await api(`/api/inbox/conversations/${encodeURIComponent(id)}`)
  if (seq !== markRead.seq || r.status !== 200) return
  const c = state.convs.get(id)
  if (c && c.unread > 0) {
    c.unread = 0
    drawRows()
  }
}
markRead.seq = 0

/**
 * 대화 칸 뼈대 — 머리 · 알림 칸 · 메시지 줄 · 「새 글 N개」 자리 · 답장 칸. 답장 칸은 대화를 열 때 한 번만 만들어 쓰던 글 · 커서를 지킴
 * @param {string} id
 */
function drawConversation(id) {
  const head = el("div", "a-head")
  const notice = el("div", "a-slot")
  const msgs = el("div", "a-msgs")
  // 768 이상은 메시지 줄만 스크롤하는 칸 — 키보드로 닿아 화살표로 스크롤(axe scrollable-region-focusable) · 「새 글 N개」를 누르면 여기로 초점
  msgs.tabIndex = 0
  msgs.append(part({ k: "skeleton", l: 4 }))
  msgs.setAttribute("aria-busy", "true")
  const fresh = el("div", "a-slot")
  // 웹훅 충돌 띠 — 답장 칸 바로 위(「복구 안 됨」 띠 뒤 · README N61 · 와이어프레임 판정 W3b-2)
  const review = el("div", "a-slot")
  $.review = review
  $.hooks = hookLog()
  state.shownReview = null
  state.resolved = null
  $.head = head
  // 초점이 옮겨 가는 도중(focusout으로 닫힘)에 다시 그리면 옮겨 갈 단추가 떨어져 초점이 쪽으로 빠짐 — 옮김이 끝난 뒤 그림
  head.addEventListener("a-closed", () =>
    queueMicrotask(() => {
      if (state.headLater !== undefined) drawHead(state.headLater)
    }),
  )
  state.headLater = undefined
  $.convNotice = notice
  $.msgs = msgs
  $.fresh = fresh
  $.log = /** @type {HTMLElement} */ (
    part({ k: "messages", label: T.messages, items: [] })
  )
  $.reply = replyBox(id)
  $.main.replaceChildren(head, notice, msgs, fresh, review, $.reply)
  sideFrame(id)
  msgs.addEventListener("scroll", seenBottom, { passive: true })
  pinWatch.disconnect()
  pinWatch.observe(msgs)
  pinWatch.observe($.log)
  state.pinned = true
  state.drawnId = id
  state.lost = false
  state.drawnMsgs = []
  state.lastDay = null
  state.newCount = 0
  drawHead(state.convs.get(id) ?? null)
}

/** 열린 대화를 지금 서버 상태로 — 스냅샷을 받은 뒤 · 대화를 연 뒤 @param {boolean} newGeneration 세대가 바뀐 스냅샷 */
function refreshOpen(newGeneration) {
  const id = state.openId
  if (!id || state.drawnId !== id || !state.ready) return
  const c = state.convs.get(id)
  if (c) {
    if (state.lost) {
      state.lost = false
      reply.block(false)
      put($.convNotice, null)
    }
    $.reply
      .querySelector("textarea")
      ?.setAttribute("placeholder", T.replyHint(c.customer))
    drawHead(c)
    drawMessages(c, state.drawnMsgs.length === 0)
    // 세대가 바뀌었으면 앞 세대의 충돌은 「풀림」이 아님(새 세대의 시드 대화)
    if (newGeneration) {
      state.shownReview = null
      state.resolved = null
    }
    drawReview(c)
    drawHooks(c)
    drawSide(c)
    return
  }
  // 없는 대화 — 쓰던 글이 있으면 원래 대화 표시 + 보내기 막음(E49) · 없으면 「찾을 수 없습니다」(세대가 바뀌었으면 고름이 풀림)
  if (drafts.has(id)) return drawLost(id)
  if (newGeneration) {
    history.replaceState(null, "", `/inbox${filterQuery()}`)
    route(false)
    return
  }
  drawMissing()
}

/** 없는 대화 · 다른 고객사 대화 */
function drawMissing() {
  state.drawnId = null
  clearSide()
  const back = backButton()
  const e = part({ k: "empty", i: "search", t: T.notFound, d: T.notFoundHint })
  $.main.replaceChildren(back, e)
}

/** 세대가 바뀌어 없어진 대화 — 쓰던 글은 칸에 남고(복사) · 보내기 막힘 · 원래 대화 표시(T-77 · 시안 C 「복구 안 됨 띠」) @param {string} id */
function drawLost(id) {
  const d = /** @type {Draft} */ (drafts.get(id))
  state.lost = true
  reply.block(true)
  const row1 = el("div", "s-row")
  const h = part({ k: "title", lv: 2, i: "history", t: d.customer })
  h.setAttribute("tabindex", "-1")
  row1.append(backButton(), h)
  $.head.replaceChildren(row1)
  delete $.head.dataset.sig
  const banner = /** @type {HTMLElement} */ (
    part({
      k: "banner",
      tone: "warning",
      i: "history",
      t: T.lostTitle(d.customer, d.startedAt ? stamp(d.startedAt) : ""),
      d: T.lostHint,
      act: [
        { k: "button", v: "secondary", sz: "sm", i: "copy", t: T.copyDraft },
      ],
    })
  )
  banner.dataset.lost = ""
  banner.querySelector("button")?.addEventListener("click", copyDraft)
  put($.convNotice, banner)
  put($.review, null)
  clearSide()
  state.shownReview = null
  state.resolved = null
  $.msgs.removeAttribute("aria-busy")
  $.msgs.replaceChildren()
  put($.fresh, null)
  state.drawnMsgs = []
  state.lastDay = null
}

/** 쓰던 글 복사 — 막히면 칸의 글을 골라 둠(Ctrl+C) */
async function copyDraft() {
  const ta = /** @type {HTMLTextAreaElement | null} */ (
    $.reply.querySelector("textarea")
  )
  if (!ta) return
  try {
    await navigator.clipboard.writeText(ta.value)
    toast(T.copied)
  } catch {
    // 사용자가 방금 누른 「복사」의 대신 — 고른 글을 직접 복사하게 칸으로
    ta.focus()
    ta.select()
  }
}

function backButton() {
  const b = /** @type {HTMLButtonElement} */ (
    part({ k: "icon", i: "arrow-left", t: T.back })
  )
  b.dataset.widths = "360"
  b.addEventListener("click", () => go("/inbox"))
  return b
}

/** 머리 — 뒤로(360) · 손님 이름 · 상태 단추 · 채널. 보이는 값이 같으면 다시 그리지 않음(말풍선 · 초점을 지킴) @param {Summary | null} c */
function drawHead(c) {
  const sig = c
    ? JSON.stringify([
        c.customer,
        c.channel,
        c.status,
        c.labels.map((l) => [l.id, l.name, labelTone(l.id)]),
        c.tag,
        state.aiMode,
      ])
    : ""
  if ($.head.dataset.sig === sig && $.head.childElementCount) return
  // 상태 말풍선이 열린 동안은 다시 그리지 않고 닫힌 뒤 그림 — 서버 이벤트(보낸 뒤 상태 바뀜 등)가 쓰는 중인 메뉴를 닫고 초점을 옮기지 않게
  if ($.head.querySelector(".w-ov")) {
    state.headLater = c
    return
  }
  state.headLater = undefined
  $.head.dataset.sig = sig
  const row1 = el("div", "s-row")
  const h = part({
    k: "title",
    lv: 2,
    i: c ? CHANNEL_ICON[c.channel] : "message-circle",
    t: c?.customer ?? T.headLoading,
  })
  h.setAttribute("tabindex", "-1")
  const hadFocus = $.head.contains(document.activeElement)
  // 다시 그린 뒤 같은 이름의 단추로 초점을 돌림(없으면 제목)
  const focusName = hadFocus
    ? (document.activeElement?.getAttribute("aria-label") ?? null)
    : null
  row1.append(backButton(), h)
  // 옆 패널 단추는 스냅샷 전(로딩)에도 — 768 · 360에서 옆 칸의 자리 표시를 볼 수 있게(SC-3.3 로딩)
  row1.append(...(c ? [statusControl(c)] : []), sideButton())
  const meta = el("div", "s-row")
  if (c)
    meta.append(
      part({ k: "text", tone: "muted", size: "x", t: T.channel[c.channel] }),
      statusBadge(c.status),
      tagBadge(c.tag),
      // 모의 모드(공개 배포)는 규칙으로 붙인 태그임을 알림(SC-3.4 데모 상태 · P7)
      ...(state.aiMode === "mock"
        ? [part({ k: "text", tone: "muted", size: "x", t: TG.mock })]
        : []),
    )
  $.head.replaceChildren(row1, meta, ...(c ? [labelControl(c)] : []))
  if (hadFocus && document.activeElement === document.body) {
    /** @type {HTMLElement | null} */
    const same = focusName
      ? $.head.querySelector(`[aria-label="${CSS.escape(focusName)}"]`)
      : null
    const to = /** @type {HTMLElement} */ (same ?? h)
    to.focus()
  }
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
 * 상태 바꾸기 — 성공이면 머리 · 목록 줄을 서버 값으로 다시 · 알림(같은 값의 이벤트가 뒤에 와도 다시 그리지 않음). 실패면 false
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
  const turn = nextTurn(`status:${id}`)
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
    }
    // 알림 칸은 지금 연 대화의 것 — 그사이 다른 대화로 갔으면 건드리지 않음
    if (busy && state.drawnId === id && !state.lost)
      put(
        $.convNotice,
        part({ k: "banner", tone: "danger", t: T.statusFailed }),
      )
    return false
  }
  if (state.drawnId === id && !state.lost) put($.convNotice, null)
  const c = state.convs.get(id)
  if (c) {
    // 그사이 다시 바꿨거나 상태 이벤트가 왔으면 그 값이 더 새것 — 이 응답으로 되돌리지 않음
    if (isTurn(`status:${id}`, turn)) c.status = to
    drawRows()
    if (state.drawnId === id && !state.lost) {
      drawHead(c)
      const btns = $.head.querySelectorAll(".a-anchor .s-btn")
      if (btns[back] instanceof HTMLElement) focusIfStill($.head, btns[back])
    }
  }
  if (r.data?.changed !== false) toast(T.statusChanged(T.status[to]))
  return true
}

// ───── 옆 칸 · 주문 정보 패널(SC-3.3 — 순서 B11 · 결정 D-048) ─────

/** 대화 머리의 「옆 패널 열기」(768 · 360 — 1280은 셋째 열이 늘 보임) */
function sideButton() {
  const b = /** @type {HTMLButtonElement} */ (
    part({ k: "icon", i: "panel-right-open", t: O.open })
  )
  b.dataset.widths = "360 768"
  b.dataset.sideOpen = ""
  b.setAttribute("aria-controls", $.side.id || ($.side.id = "a-side"))
  // 서랍이 열린 채 머리를 다시 그려도(상태 이벤트 등) 지금 열림을 그대로
  b.setAttribute("aria-expanded", String($.frame.dataset.focus === "side"))
  b.addEventListener("click", openSide)
  return b
}

/** 옆 칸 열기 — 틀 초점만 바꿈(주소에 남기지 않음 · O6) · 닫기 단추로 초점 */
function openSide() {
  $.frame.dataset.focus = "side"
  $.head
    .querySelector("[data-side-open]")
    ?.setAttribute("aria-expanded", "true")
  const close = /** @type {HTMLElement | null} */ (
    $.side.querySelector("[data-side-close]")
  )
  close?.focus()
}

/** 옆 칸 닫기 — 대화 칸으로 · 연 단추로 초점(그사이 옮기지 않았을 때만 — 결정 D-046) */
function closeSide() {
  if ($.frame.dataset.focus !== "side") return
  const inside = $.side.contains(document.activeElement)
  $.frame.dataset.focus = "main"
  const opener = /** @type {HTMLElement | null} */ (
    $.head.querySelector("[data-side-open]")
  )
  opener?.setAttribute("aria-expanded", "false")
  if (inside && opener) opener.focus()
}

/** 고른 대화가 없음 · 없는 대화 · 복구 안 됨 — 옆 칸을 비움 */
function clearSide() {
  delete $.side.dataset.sig
  delete $.side.dataset.conv
  $.side.replaceChildren()
  if ($.frame.dataset.focus === "side") $.frame.dataset.focus = "main"
}

/**
 * 대화를 열 때 옆 칸 뼈대 — 머리(닫기 · 768 · 360) · 주문 카드 자리 · 연결 칸(웹 채팅 · 이메일 — 대화마다 한 번 만들어 쓰던 번호를 지킴)
 * @param {string} id
 */
function sideFrame(id) {
  const head = el("div", "s-row")
  head.dataset.v = "between"
  head.dataset.widths = "360 768"
  const close = /** @type {HTMLButtonElement} */ (
    part({ k: "icon", i: "x", t: O.close })
  )
  close.dataset.sideClose = ""
  close.addEventListener("click", closeSide)
  // 360은 옆 칸만 보여 대화 머리(h2)가 감춰짐 — 옆 칸 머리를 h2로 두어 카드 머리(h3)까지 제목 차례가 건너뛰지 않음(axe heading-order)
  head.append(part({ k: "title", lv: 2, t: O.side }), close)
  const card = el("div", "a-slot")
  const form = el("div", "a-slot")
  // 처리 건 카드 · 접수 단추(SC-4.3 — 옆 칸 「주문 동작」 자리 · 결정 D-050 R11)
  const cases = el("div", "a-slot")
  $.orderCard = card
  $.orderForm = form
  $.returnsCard = cases
  $.side.dataset.conv = id
  delete $.side.dataset.sig
  $.side.replaceChildren(head, card, form, cases)
  drawSide(state.convs.get(id) ?? null)
}

/** 주문 카드 · 연결 칸을 지금 상태로 — 보이는 값이 같으면 다시 그리지 않음(펼침 · 초점을 지킴) @param {Conversation | null} c */
function drawSide(c) {
  if (!$.orderCard || $.side.dataset.conv !== (c?.id ?? state.openId)) return
  const sig = c
    ? JSON.stringify([c.id, c.channel, c.order, c.returns])
    : state.ready
      ? "missing"
      : "loading"
  if ($.side.dataset.sig === sig) return
  $.side.dataset.sig = sig
  if (!c) {
    // 스냅샷 전 — 자리 표시(상태 표 「로딩」)
    put($.orderCard, part({ k: "skeleton", l: 3 }))
    put($.orderForm, null)
    put($.returnsCard, null)
    return
  }
  put($.orderCard, orderCard(c))
  drawReturnsCard(c)
  if (c.channel === "store") {
    put($.orderForm, null)
    return
  }
  // 연결 칸은 대화마다 하나 — 주문이 바뀌어도 칸 · 쓰던 번호는 그대로 · 이름만(연결 ↔ 다른 주문 연결)
  let form = /** @type {HTMLElement | null} */ (
    $.orderForm.querySelector("form")
  )
  if (!form || form.dataset.conv !== c.id) {
    form = linkForm(c.id)
    put($.orderForm, form)
  }
  sub(form, ".s-label").textContent = c.order ? O.relink : O.link
}

/** 처리 건 카드 — 다시 그려도 접수 단추에 있던 초점은 새 단추로(같은 자리) @param {Conversation} c */
function drawReturnsCard(c) {
  const had = $.returnsCard.contains(document.activeElement)
  put($.returnsCard, returnsUi.sideCard(c))
  if (had)
    /** @type {HTMLElement | null} */ (
      $.returnsCard.querySelector("[data-intake]")
    )?.focus()
}

/** 주문 카드(시안 C 「주문 카드」) · 없으면 빈 상태(스토어는 설명이 다름 — O3) @param {Conversation} c */
function orderCard(c) {
  const o = c.order
  if (!o)
    return part({
      k: "empty",
      i: "shopping-bag",
      t: O.empty,
      d: c.channel === "store" ? O.storeHint : O.emptyHint,
    })
  const fold = /** @type {HTMLButtonElement} */ (
    part({ k: "icon", i: "chevron-up", t: O.fold })
  )
  const card = /** @type {HTMLElement} */ (
    part({
      k: "kv",
      title: O.title,
      ti: "shopping-bag",
      tools: [{ k: "badge", t: O.mock, tone: "neutral" }],
      items: [
        [O.no, o.orderNo],
        [O.items, o.items.map((i) => O.item(i.name, i.qty)).join(", ")],
        [O.amount, O.won(o.amount)],
        [
          O.payment,
          {
            k: "badge",
            t: O.paymentStatus[o.paymentStatus],
            tone: PAYMENT_TONE[o.paymentStatus],
            dot: true,
          },
        ],
        o.shippingStatus
          ? [
              O.shipping,
              {
                k: "badge",
                t: O.shippingStatus[o.shippingStatus],
                tone: SHIPPING_TONE[o.shippingStatus],
                dot: true,
              },
            ]
          : [O.shipping, O.noShipping, "warning"],
        [O.orderedAt, stamp(o.orderedAt)],
      ],
    })
  )
  card.dataset.order = o.orderNo
  // 접기(시안 C 「주문 패널 접기」) — 키-값 목록만 감춤
  const dl = /** @type {HTMLElement} */ (card.querySelector("dl"))
  dl.id = `a-order-${c.id}`
  fold.setAttribute("aria-controls", dl.id)
  fold.setAttribute("aria-expanded", "true")
  fold.addEventListener("click", () => {
    const open = dl.hidden
    dl.hidden = !open
    fold.setAttribute("aria-expanded", String(open))
    fold.setAttribute("aria-label", open ? O.fold : O.unfold)
    fold.replaceChildren(icon(open ? "chevron-up" : "chevron-down"))
  })
  card.querySelector(".s-tools")?.append(fold)
  return card
}

/**
 * 주문 번호로 연결(시안 C 「주문 번호로 연결」) — 웹 채팅 · 이메일. 꼴이 틀리면 보내지 않고 칸 오류 · 없는 번호 → 「찾을 수 없습니다」(E70) · 그 밖 실패 → 위험 띠 + 다시 시도(O9)
 * @param {string} id
 */
function linkForm(id) {
  const form = /** @type {HTMLFormElement} */ (el("form", "a-order-link"))
  form.dataset.conv = id
  form.noValidate = true
  const row = el("div", "s-row")
  const field = /** @type {HTMLElement} */ (
    part({ k: "field", label: O.link, ph: O.placeholder })
  )
  const input = /** @type {HTMLInputElement} */ (field.querySelector("input"))
  input.name = "orderNo"
  input.maxLength = 32
  input.autocomplete = "off"
  input.spellcheck = false
  input.autocapitalize = "characters"
  const send = /** @type {HTMLButtonElement} */ (
    part({ k: "button", v: "secondary", t: O.linkButton })
  )
  send.type = "submit"
  row.append(field, send)
  const notice = el("div", "a-slot")
  form.append(row, notice)
  input.addEventListener("input", () => fieldError(field, null))
  form.addEventListener("submit", async (e) => {
    e.preventDefault()
    if (send.disabled) return
    const orderNo = input.value.trim()
    put(notice, null)
    if (!ORDER_NO.test(orderNo)) {
      fieldError(field, O.badNo)
      input.focus()
      return
    }
    fieldError(field, null)
    send.disabled = true
    send.setAttribute("aria-busy", "true")
    sub(send, ".s-bt").textContent = O.linking
    const r = await api(
      `/api/inbox/conversations/${encodeURIComponent(id)}/order`,
      { method: "POST", body: { orderNo } },
    )
    send.disabled = false
    send.removeAttribute("aria-busy")
    sub(send, ".s-bt").textContent = O.linkButton
    if (r.status === 200 && r.data?.order) {
      const c = state.convs.get(id)
      // 이벤트가 먼저 왔으면 같은 값 — 다시 그리지 않음(drawSide 서명)
      if (c) {
        c.order = r.data.order
        if (isOpen(c)) drawSide(c)
      }
      input.value = ""
      if (r.data.changed !== false) toast(O.linked)
      return
    }
    if (r.status === 404) {
      fieldError(field, O.notFound)
      focusIfStill(form, input)
      return
    }
    const banner = /** @type {HTMLElement} */ (
      part({
        k: "banner",
        tone: "danger",
        t: messageOf(r, O.failed),
        act: [{ k: "button", v: "secondary", sz: "sm", t: O.retry }],
      })
    )
    banner
      .querySelector("button")
      ?.addEventListener("click", () => form.requestSubmit())
    put(notice, banner)
  })
  return form
}

/** 칸 오류 — 부품 field의 err 꼴과 같게(칸 테두리 · aria-invalid · 칸 아래 글 · 읽기 연결) @param {HTMLElement} field @param {string | null} msg */
function fieldError(field, msg) {
  const box = sub(field, ".s-control")
  const input = /** @type {HTMLInputElement} */ (field.querySelector("input"))
  field.querySelector(":scope > .s-err")?.remove()
  if (!msg) {
    delete box.dataset.err
    input.removeAttribute("aria-invalid")
    input.removeAttribute("aria-describedby")
    return
  }
  box.dataset.err = ""
  input.setAttribute("aria-invalid", "true")
  const err = el("span", "s-err")
  err.id = `${field.closest("form")?.dataset.conv ?? "a"}-order-err`
  err.setAttribute("role", "alert")
  err.append(icon("x"), el("span", "", msg))
  input.setAttribute("aria-describedby", err.id)
  field.append(err)
}

// ───── 라벨(SC-3.2 달기 · SC-2.1 거르기 — 순서 B7 · 결정 D-039) ─────

/** 열린 라벨 고르기 말풍선(대화 ID · 제자리 다시 그리기) — 이벤트가 오면 체크만 바꿈(README N51) */
const labelUi = {
  /** @type {string | null} */ id: /** @type {string | null} */ (null),
  /** @type {(() => void) | null} */ fill: /** @type {(() => void) | null} */ (
    null
  ),
}
/** 열린 라벨 서랍(768 · 360) */
const drawerUi = {
  /** @type {(() => void) | null} */ fill: /** @type {(() => void) | null} */ (
    null
  ),
}

/** 찾기 칸 글 → 견줄 열쇠(이름 정리와 같은 꼴 · 길이는 보지 않음) @param {string} v */
const searchKey = (v) =>
  labelKey(v.normalize("NFC").trim().replace(/\s+/gu, " "))

/** 라벨 API 실패 글 @param {{ status: number, data: any }} r */
function labelError(r) {
  if (r.status === 429) return L.rate
  if (r.status === 409 && r.data?.error === "duplicate") return L.duplicate
  if (r.status === 409 && r.data?.error === "limit")
    return r.data.scope === "tenant" ? L.tenantLimit : L.conversationLimit
  return L.failed
}

/**
 * 대화 머리 라벨 칸(시안 C 「SC-3.2/라벨」) — 달린 라벨 알약 + 「라벨」 단추(고르기 말풍선) · 없으면 「라벨 없음」
 * @param {Summary} c
 */
function labelControl(c) {
  const row = el("div", "s-row a-labelrow")
  if (c.labels.length) row.append(...c.labels.map(labelBadge))
  else row.append(part({ k: "text", tone: "muted", size: "x", t: L.none }))
  const anchor = el("div", "a-anchor")
  const opener = /** @type {HTMLButtonElement} */ (
    part({ k: "button", v: "ghost", sz: "sm", i: "plus", t: L.title })
  )
  // 보이는 글 「라벨」을 담은 접근 이름(WCAG 2.5.3)
  opener.setAttribute("aria-label", L.pick)
  anchor.append(opener)
  row.append(anchor)
  const id = c.id
  popover(anchor, opener, L.pick, () => labelPicker(id), { focus: "input" })
  // 닫히면 제자리 다시 그리기를 끊음(머리 다시 그리기는 head의 a-closed가 함)
  anchor.addEventListener("a-closed", () => {
    if (labelUi.id === id) {
      labelUi.id = null
      labelUi.fill = null
    }
  })
  return row
}

/**
 * 라벨 고르기 말풍선 안(시안 C 「라벨 찾기 칸」 · 「라벨 목록」 · 「새 라벨 만들기」 · 「라벨 한도 안내」) — README N51
 * 줄은 라벨 ID로 이어 씀(초점이 든 줄을 떼지 않음 — 뗀 초점은 말풍선을 닫게 함) · 한 대화에 요청 하나씩
 * @param {string} id 대화 ID
 */
function labelPicker(id) {
  const err = el("div", "a-slot")
  const field = /** @type {HTMLElement} */ (
    part({ k: "field", type: "search", ph: L.search })
  )
  const input = /** @type {HTMLInputElement} */ (sub(field, "input"))
  input.setAttribute("aria-label", L.search)
  // 고객사 라벨은 30개까지 — 목록 칸만 높이를 묶어 안에서 스크롤(말풍선이 화면 밖으로 길어지지 않게)
  const listSlot = el("div", "a-slot a-labellist")
  const createBtn = /** @type {HTMLButtonElement} */ (
    part({ k: "button", v: "ghost", sz: "sm", i: "plus", t: L.create })
  )
  const limitSlot = el("div", "a-slot")
  /** 바꾸는 중인 라벨(새로 만드는 중이면 "new") · 바라는 체크 @type {string | null} */
  let busy = null
  let busyWant = false
  /** @type {Map<string, { li: HTMLElement, box: HTMLInputElement, meta: HTMLElement }>} */
  const rows = new Map()
  /** @type {HTMLElement | null} */
  let ul = null
  const conv = () => state.convs.get(id)

  /** 초점이 든 칸을 막거나 떼기 전에 찾기 칸으로 옮김 @param {Element} e */
  const moveFocusOff = (e) => {
    if (e.contains(document.activeElement)) input.focus()
  }

  /** @param {Label} l */
  const rowFor = (l) => {
    const had = rows.get(l.id)
    if (had) return had
    const w = part({
      k: "list",
      items: [{ check: false, t: l.name, meta: "0" }],
    })
    const li = /** @type {HTMLElement} */ (sub(w, "li"))
    li.dataset.label = l.id
    const box = /** @type {HTMLInputElement} */ (sub(li, "input"))
    box.setAttribute("aria-label", l.name)
    box.addEventListener("click", (e) => {
      // 바꾸는 동안은 다른 줄을 받지 않음(한 대화에 요청 하나씩) — disabled는 초점을 떼므로 누름만 막음
      if (busy) e.preventDefault()
    })
    box.addEventListener("change", () => void toggle(l.id, box.checked))
    // 이름 · 개수를 눌러도 체크(상자는 label 안 — 그 밖을 누른 때만)
    li.addEventListener("click", (e) => {
      const t = /** @type {Element} */ (e.target)
      if (t.closest("label") || box.disabled) return
      box.focus()
      box.click()
    })
    const r = { li, box, meta: /** @type {HTMLElement} */ (sub(li, ".s-lm")) }
    rows.set(l.id, r)
    return r
  }

  const fill = () => {
    const c = conv()
    if (!c) return
    const on = new Set(c.labels.map((l) => l.id))
    const full = on.size >= CONVERSATION_LABEL_MAX
    const counts = labelCounts()
    const key = searchKey(input.value)
    if (!state.labels.length) {
      for (const r of rows.values()) moveFocusOff(r.li)
      rows.clear()
      ul = null
      put(listSlot, part({ k: "empty", i: "tag", t: L.none }))
    } else {
      if (!ul) {
        const w = part({ k: "list", items: [] })
        ul = /** @type {HTMLElement} */ (sub(w, "ul"))
        put(listSlot, w)
      }
      const shown = state.labels.filter(
        (l) => !key || labelKey(l.name).includes(key),
      )
      const keep = new Set(shown.map((l) => l.id))
      for (const [lid, r] of rows)
        if (!keep.has(lid)) {
          moveFocusOff(r.li)
          r.li.remove()
          rows.delete(lid)
        }
      shown.forEach((l, i) => {
        const r = rowFor(l)
        const mine = busy === l.id
        r.box.checked = mine ? busyWant : on.has(l.id)
        const dis = !r.box.checked && full
        if (dis) moveFocusOff(r.box)
        r.box.disabled = dis
        r.meta.textContent = mine ? T.changing : String(counts.get(l.id) ?? 0)
        if (mine) r.li.setAttribute("aria-busy", "true")
        else r.li.removeAttribute("aria-busy")
        const at = /** @type {HTMLElement} */ (ul).children[i] ?? null
        if (at !== r.li) /** @type {HTMLElement} */ (ul).insertBefore(r.li, at)
      })
    }
    // 새 라벨 만들기 — 같은 이름이 있으면 숨김 · 30개 · 이 대화 5개면 막음(만든 뒤 바로 닮)
    const name = cleanLabelName(input.value)
    const exact =
      key !== "" && state.labels.some((l) => labelKey(l.name) === key)
    const tenantFull = state.labels.length >= LABEL_MAX
    const label = /** @type {HTMLElement} */ (sub(createBtn, ".s-bt"))
    label.textContent =
      busy === "new" ? T.changing : name ? L.createNamed(name) : L.create
    if (exact || tenantFull || full) moveFocusOff(createBtn)
    createBtn.hidden = exact
    createBtn.disabled = tenantFull || full
    if (busy === "new") createBtn.setAttribute("aria-busy", "true")
    else createBtn.removeAttribute("aria-busy")
    // 한도 띠(있을 때만) · 20자 넘는 이름
    const lim = [
      ...(full ? [L.conversationLimit] : []),
      ...(tenantFull ? [L.tenantLimit] : []),
    ]
    const tooLong = key !== "" && !name && [...key].length > 20
    put(
      limitSlot,
      lim.length || tooLong
        ? part({
            k: "banner",
            tone: "warning",
            t: tooLong ? L.tooLong : lim[0],
            d: tooLong ? lim[0] : lim[1],
          })
        : null,
    )
  }

  /**
   * 실패 띠 — 거절(409 같은 이름 · 한도 · 429 빈도)은 경고 띠 · 그 밖은 위험 띠 + 「다시 시도」(시안 C 「SC-3.2/라벨」 거절 · 오류)
   * @param {{ status: number, data: any }} r @param {() => void} again
   */
  const fail = (r, again) => {
    if (r.status === 409 || r.status === 429) {
      put(err, part({ k: "banner", tone: "warning", t: labelError(r) }))
      return
    }
    const b = part({
      k: "banner",
      tone: "danger",
      t: L.failed,
      act: [{ k: "button", v: "secondary", sz: "sm", t: T.retry }],
    })
    b.querySelector("button")?.addEventListener("click", again)
    put(err, b)
  }
  /** 띠를 비움 — 초점이 든 「다시 시도」를 떼기 전에 찾기 칸으로 */
  const clearErr = () => {
    moveFocusOff(err)
    put(err, null)
  }

  /**
   * 라벨 바꾸기 보냄 — 차례 번호와 함께(말풍선을 닫았다 열어 앞 요청이 아직 오는 중이어도 늦게 온 쪽이 덮지 않게 · T-88)
   * @param {{ add?: string[], remove?: string[] }} body
   */
  const post = async (body) => {
    const turn = nextTurn(`labels:${id}`)
    const r = await api(
      `/api/inbox/conversations/${encodeURIComponent(id)}/labels`,
      { method: "POST", body },
    )
    return { ...r, turn }
  }

  /** 서버 답을 상태에 · 실패는 띠 @param {{ status: number, data: any, turn: number }} r @param {() => void} again */
  const settle = (r, again) => {
    const c = conv()
    if (r.status === 200 && c) {
      // 그사이 다른 라벨 바꾸기를 보냈거나 라벨 이벤트가 왔으면 그 목록이 더 새것
      if (isTurn(`labels:${id}`, r.turn)) c.labels = r.data.labels
      put(err, null)
      drawRows()
      drawLabelNav()
      // 말풍선이 열려 있으면 머리는 닫힌 뒤(N44)
      if (state.drawnId === id && !state.lost) drawHead(c)
    } else fail(r, again)
    fill()
  }

  /** 체크 하나 — 바꿀 것만(README N46) @param {string} lid @param {boolean} want */
  const toggle = async (lid, want) => {
    if (busy) return
    busy = lid
    busyWant = want
    clearErr()
    fill()
    const r = await post(want ? { add: [lid] } : { remove: [lid] })
    busy = null
    settle(r, () => void toggle(lid, want))
  }

  /** 새 라벨 만들기 → 바로 이 대화에 닮 */
  const create = async () => {
    const n = cleanLabelName(input.value)
    if (!n) {
      input.focus()
      return
    }
    if (busy || createBtn.disabled) return
    busy = "new"
    clearErr()
    fill()
    const r = await api("/api/inbox/labels", {
      method: "POST",
      body: { name: n },
    })
    if (r.status !== 201) {
      busy = null
      fail(r, () => void create())
      fill()
      return
    }
    /** @type {Label} */
    const made = { id: r.data.id, name: r.data.name }
    if (!state.labels.some((l) => l.id === made.id)) state.labels.push(made)
    drawLabelNav()
    input.value = ""
    busy = made.id
    busyWant = true
    fill()
    focusIfStill(input.closest(".w-win") ?? field, rows.get(made.id)?.box)
    const r2 = await post({ add: [made.id] })
    busy = null
    settle(r2, () => void toggle(made.id, true))
  }

  input.addEventListener("input", fill)
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return
    e.preventDefault()
    const key = searchKey(input.value)
    const same = state.labels.find((l) => labelKey(l.name) === key)
    if (same) rows.get(same.id)?.box.click()
    else void create()
  })
  createBtn.addEventListener("click", () => void create())
  labelUi.id = id
  labelUi.fill = fill
  fill()
  return [err, field, listSlot, createBtn, limitSlot]
}

/** 라벨 묶음(시안 C 「라벨 묶음」 — 색 점 · 이름 · 대화 수 · 고르면 거름) @param {() => void} after 고른 뒤(서랍 닫기) */
function labelNavOf(after) {
  const counts = labelCounts()
  if (!state.labels.length) {
    const w = el("div", "a-labelnav")
    w.append(
      part({ k: "nav", v: "sub", title: L.title, label: L.nav, items: [] }),
      part({ k: "text", tone: "muted", size: "x", t: L.emptyAll }),
    )
    return w
  }
  const nav = part({
    k: "nav",
    v: "sub",
    title: L.title,
    label: L.nav,
    items: state.labels.map((l) => ({
      dot: labelTone(l.id),
      t: l.name,
      n: String(counts.get(l.id) ?? 0),
      sel: state.label === l.id,
    })),
  })
  nav.querySelectorAll("a").forEach((a, i) => {
    const l = state.labels[i]
    const q = new URLSearchParams(location.search)
    q.set("label", l.id)
    a.setAttribute("href", `/inbox?${q}`)
    a.dataset.label = l.id
    a.title = l.name
    a.addEventListener("click", (e) => {
      e.preventDefault()
      setFilter(state.tab, state.channel, state.label === l.id ? null : l.id)
      after()
    })
  })
  return nav
}

/** 목록 머리 보기 이름 · 레일 라벨 묶음 · 열린 서랍 — 같은 라벨 링크로 초점을 돌림 */
function drawLabelNav() {
  const cur = state.labels.find((l) => l.id === state.label)
  const view = cur ? L.view(cur.name) : T.listTitle
  $.viewTitle.textContent = view
  sub($.viewBtn, ".s-bt").textContent = view
  $.viewBtn.title = view
  redrawKeepingFocus($.labelNav, () => labelNavOf(() => {}))
  drawerUi.fill?.()
}

/** 칸을 새로 그리되 초점이 든 라벨 링크는 같은 라벨 링크로 @param {HTMLElement} box @param {() => Element} make */
function redrawKeepingFocus(box, make) {
  const a = /** @type {HTMLElement | null} */ (document.activeElement)
  const had = box.contains(a) ? (a?.dataset.label ?? "") : null
  box.replaceChildren(make())
  if (had === null) return
  const same = /** @type {HTMLElement | null} */ (
    had ? box.querySelector(`a[data-label="${CSS.escape(had)}"]`) : null
  )
  ;(same ?? /** @type {HTMLElement | null} */ (box.querySelector("a")))?.focus()
}

/** 768 · 360 라벨 서랍(kui Drawer — 모달 dialog · Esc · 닫으면 연 단추로) @param {HTMLButtonElement} from */
function openLabelDrawer(from) {
  const dlg = /** @type {HTMLDialogElement} */ (el("dialog", "w-ov a-dialog"))
  dlg.dataset.kind = "drawer"
  const win = el("section", "w-win s-win")
  const head = el("div", "s-row")
  const title = /** @type {HTMLElement} */ (
    part({ k: "title", lv: 2, t: L.nav })
  )
  title.id = "a-label-drawer-title"
  dlg.setAttribute("aria-labelledby", title.id)
  const x = /** @type {HTMLButtonElement} */ (
    part({ k: "icon", i: "x", t: T.close })
  )
  head.dataset.v = "between"
  head.append(title, x)
  const body = el("div", "a-labelbox")
  win.append(head, body)
  winSlot("drawer", win)
  dlg.append(win)
  let done = false
  const close = () => {
    if (done) return
    done = true
    drawerUi.fill = null
    dlg.close()
    dlg.remove()
    from.focus()
  }
  const fill = () => redrawKeepingFocus(body, () => labelNavOf(close))
  x.addEventListener("click", close)
  dlg.addEventListener("cancel", (e) => {
    e.preventDefault()
    close()
  })
  fill()
  drawerUi.fill = fill
  $.frame.append(dlg)
  dlg.showModal()
  const first = /** @type {HTMLElement | null} */ (
    body.querySelector("a[aria-current='page']") ?? body.querySelector("a")
  )
  ;(first ?? x).focus()
}

/** 메시지 한 개의 부품 항목 @param {Conversation} c @param {Message} m */
function itemOf(c, m) {
  if (m.author === "customer")
    return {
      who: "guest",
      name: c.customer,
      at: timeOf(m.createdAt),
      t: m.body,
    }
  if (m.author === "agent")
    return {
      who: "agent",
      name: m.agentName ?? T.agent,
      at: timeOf(m.createdAt),
      t: m.body,
      // 후보로 보낸 글 — 상담원만 봄(위젯 · 방문자 스트림에는 칸이 없음 · SC-3.1)
      ...(m.viaSuggestion
        ? {
            foot: {
              k: "text",
              tone: "muted",
              size: "x",
              i: "sparkles",
              t: m.viaSuggestion === "edited" ? S.sentEdited : S.sentAsIs,
            },
          }
        : {}),
    }
  return {
    who: "bot",
    name: T.auto,
    av: { k: "avatar", i: "bot", sz: "s" },
    at: timeOf(m.createdAt),
    t: m.body,
  }
}

/** 부품 한 항목의 줄(들) — 흐름(role=log)은 하나를 두고 줄만 더해 읽기 프로그램이 새 글을 알림 @param {any} item */
const rowsOf = (item) => [
  ...part({ k: "messages", label: T.messages, items: [item] }).children,
]

/** 메시지 줄 맨 아래를 보고 있는지(마지막 줄이 보이는 칸 아래 끝 안) */
function atBottom() {
  const last = /** @type {HTMLElement | null} */ ($.log.lastElementChild)
  if (!last) return true
  const sc = scrollerOf(last)
  return last.getBoundingClientRect().bottom <= viewBottom(sc) + BOTTOM_SLACK
}

/** 맨 아래로(붙음) */
function toEnd() {
  state.pinned = true
  const last = /** @type {HTMLElement | null} */ ($.log.lastElementChild)
  if (!last) return
  const sc = scrollerOf(last)
  if (sc === document.scrollingElement)
    last.scrollIntoView({ block: "nearest" })
  else sc.scrollTop = sc.scrollHeight
  state.lastTop = sc.scrollTop
}

/**
 * 붙어 있는 동안 메시지 줄 · 칸의 크기가 바뀌면(글꼴이 늦게 옴 · 답변 후보 판이 열림 · 긴 글이 자리 잡음) 다시 맨 아래로 —
 * 크기만 바뀌면 스크롤 자리는 그대로라 맨 아래에서 밀려나고, 다음 새 글을 「위를 보는 중」으로 세던 것(stick-to-bottom 꼴)
 */
const pinWatch = new ResizeObserver(() => {
  if (updatePin()) toEnd()
})

/**
 * 붙음을 지금 스크롤 자리로 맞추고 돌려줌 — 맨 아래면 붙음 · 맨 아래가 아닌데 위로 갔으면 떨어짐 · 그 밖(크기가 밀어냄)은 그대로
 * 스크롤 이벤트는 다음 그림 때 오므로 새 글 · 크기 바뀜을 다루기 전에 여기서 먼저 읽는다(이벤트만 믿으면 위로 올린 직후 온 글을 따라 내려감)
 */
function updatePin() {
  const last = /** @type {HTMLElement | null} */ ($.log?.lastElementChild)
  if (!$.log?.isConnected || !last) return false
  const top = scrollerOf(last).scrollTop
  if (atBottom()) state.pinned = true
  else if (top < state.lastTop) state.pinned = false
  state.lastTop = top
  return state.pinned
}

/**
 * 메시지 줄 — 그린 것 뒤에 새 글만 더함(같은 ID는 한 번). 맨 아래를 보고 있었으면 따라 내려가고 아니면 「새 글 N개」
 * 그린 차례가 서버 상태의 앞부분이 아니면(스냅샷이 바꿈) 줄을 통째로 다시
 * @param {Conversation} c @param {boolean} end 늘 맨 아래로(처음 그림 · 내가 보냄)
 */
function drawMessages(c, end) {
  const ids = c.messages.map((m) => m.id)
  const prefix = state.drawnMsgs.every((id, i) => ids[i] === id)
  if (!prefix || !$.log.isConnected) {
    $.log.replaceChildren()
    state.drawnMsgs = []
    state.lastDay = null
    state.newCount = 0
    end = true
  }
  if (!$.log.isConnected) {
    $.msgs.removeAttribute("aria-busy")
    $.msgs.replaceChildren($.log, $.hooks)
  }
  const follow = end || updatePin()
  let added = 0
  for (const m of c.messages.slice(state.drawnMsgs.length)) {
    if (!state.lastDay || !sameDay(state.lastDay, m.createdAt))
      $.log.append(...rowsOf({ who: "day", t: dayOf(m.createdAt) }))
    state.lastDay = m.createdAt
    $.log.append(...rowsOf(itemOf(c, m)))
    state.drawnMsgs.push(m.id)
    added++
  }
  if (follow) {
    toEnd()
    state.newCount = 0
  } else state.newCount += added
  drawFresh()
}

/** 「새 글 N개」 단추(시안 C) — 누르면 맨 아래로 · 메시지 줄로 초점 */
function drawFresh() {
  if (!state.newCount) return put($.fresh, null)
  const b = /** @type {HTMLButtonElement} */ (
    part({
      k: "button",
      v: "secondary",
      sz: "sm",
      i: "arrow-down",
      t: T.newMessages(state.newCount),
    })
  )
  b.addEventListener("click", () => {
    toEnd()
    state.newCount = 0
    $.msgs.focus({ preventScroll: true })
    drawFresh()
  })
  put($.fresh, b)
}

// ───── 웹훅 충돌 · 기록(SC-3.5 — 순서 B8) ─────

/** 결과 알약 어조 — 반영은 성공 · 충돌은 경고 · 기록만 · 버림은 중립 */
const RESULT_TONE = /** @type {const} */ ({
  applied: "success",
  stale: "neutral",
  same: "neutral",
  conflict: "warning",
  not_allowed: "neutral",
  duplicate: "neutral",
})

/**
 * 충돌 띠 — 풀리지 않은 충돌이면 경고 띠(두 상태 · 버전 · 받은 시각 · 「모의 채널 사고」) · 열어 둔 동안 풀리면 성공 띠 「풀림」(README N13 · N61)
 * 웹 채팅은 띠가 없음. 보이는 값이 같으면 다시 그리지 않음(살아 있는 영역이 다시 읽지 않게)
 * @param {Conversation} c
 */
function drawReview(c) {
  /** @type {HTMLElement | null} */
  let b = null
  if (c.channel !== "web" && c.review) {
    state.shownReview = c.review
    state.resolved = null
    const r = c.review
    b = /** @type {HTMLElement} */ (
      part({
        k: "banner",
        tone: "warning",
        t: W.reviewTitle,
        d: W.reviewDetail(
          T.status[r.currentStatus],
          T.status[r.incomingStatus],
          r.version,
          stamp(r.receivedAt),
        ),
      })
    )
    b.dataset.review = "open"
    sub(b, ".s-bb").append(
      part({
        k: "badge",
        tone: "accent",
        i: "flask-conical",
        t: W.mockIncident,
      }),
    )
  } else if (c.channel !== "web") {
    if (state.shownReview) {
      state.resolved = state.shownReview
      state.shownReview = null
    }
    const was = state.resolved
    if (was) {
      // 풀어 준 반영 — 충돌 버전보다 높은 마지막 반영 기록(기록은 풀림 이벤트 뒤에 옴)
      const after = [...c.webhookLog]
        .reverse()
        .find((x) => x.result === "applied" && x.version > was.version)
      b = /** @type {HTMLElement} */ (
        part({
          k: "banner",
          tone: "success",
          t: W.resolvedTitle,
          d: W.resolvedDetail(
            T.status[c.status],
            after?.version ?? null,
            after ? stamp(after.receivedAt) : null,
          ),
        })
      )
      b.dataset.review = "resolved"
    }
  }
  const sig = b ? b.textContent : ""
  if ($.review.dataset.sig === sig && (sig === "") === !$.review.firstChild)
    return
  $.review.dataset.sig = sig
  put($.review, b)
}

/** 웹훅 기록 접힌 칸 — 키보드로 펼침(details) · 대화를 열 때 한 번 만들어 펼친 상태를 지킴 */
function hookLog() {
  const d = /** @type {HTMLDetailsElement} */ (el("details", "a-hooks"))
  d.hidden = true
  const sm = el("summary", "s-btn")
  sm.dataset.v = "ghost"
  sm.dataset.sz = "sm"
  sm.append(icon("webhook"), el("span", "s-bt"), icon("chevron-down"))
  d.append(sm, el("div", "a-hookrows"))
  // 펼치면 꺾쇠가 위로(돌리기 값을 CSS에 쓰지 않음 — 결정 D-015)
  d.addEventListener("toggle", () =>
    sm.lastElementChild?.replaceWith(
      icon(d.open ? "chevron-up" : "chevron-down"),
    ),
  )
  return d
}

/** 웹훅 기록 줄 — 받은 시각 · 이벤트 ID 앞 8자 · 버전 · 상태 · 결과(받은 차례 · 최근 20) @param {Conversation} c */
function drawHooks(c) {
  const d = $.hooks
  if (c.channel === "web" || !c.webhookLog.length) {
    d.hidden = true
    return
  }
  d.hidden = false
  sub(d, "summary .s-bt").textContent = W.log(c.webhookLog.length)
  const sig = JSON.stringify(c.webhookLog)
  if (d.dataset.sig === sig) return
  d.dataset.sig = sig
  sub(d, ".a-hookrows").replaceChildren(
    ...c.webhookLog.map((x) => {
      const r = el("div", "s-row a-pills")
      r.dataset.event = x.eventId
      r.append(
        part({ k: "text", tone: "muted", size: "x", t: stamp(x.receivedAt) }),
        el("code", "a-eid", x.eventId.slice(0, EVENT_ID_SHOWN)),
        part({ k: "text", size: "x", t: W.version(x.version) }),
        statusBadge(x.status),
        part({
          k: "badge",
          tone: RESULT_TONE[x.result],
          t: W.result[x.result],
        }),
      )
      return r
    }),
  )
}

/** 스크롤 — 맨 아래에 닿으면 붙고 「새 글 N개」를 거둠 · 맨 아래가 아닌데 위로 갔으면 떨어짐(크기가 밀어낸 것은 위로 가지 않으므로 그대로) */
function seenBottom() {
  if (!updatePin() || !state.newCount) return
  state.newCount = 0
  drawFresh()
}

/**
 * 답장 칸 — 쓰던 글은 대화마다 탭 저장소에 남김 · Ctrl+Enter(맥 Cmd+Enter)로 보냄 · 실패면 글을 칸에 두고 「다시 보내기」(같은 clientId — 메시지 하나)
 * 대화를 열 때 한 번만 만들고 새 글 · 스냅샷이 와도 다시 그리지 않음(커서 · 쓰던 글 · 고른 범위 — T-113). 세대가 바뀌어 대화가 없어지면 보내기만 막음(T-77)
 * @param {string} id
 */
function replyBox(id) {
  const box = el("div", "a-reply")
  const known = state.convs.get(id)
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
  ta.value = drafts.get(id)?.body ?? ""
  const err = el("div", "a-slot")
  const send = /** @type {HTMLButtonElement} */ (
    part({ k: "button", v: "primary", i: "send", t: T.send })
  )
  const sug = suggestPanel(id, ta, () => {
    clientId = null
    sync()
  })
  // 입력 칸 아래 줄 — 받기 단추 맨 앞 · 보내기 끝(와이어프레임 SC-3.1 「답장 칸 아래」)
  const foot = el("div", "s-row")
  foot.dataset.v = "between"
  foot.append(sug.opener, send)
  /** @type {string | null} */
  let clientId = replying.get(id)?.clientId ?? null
  let busy = false
  let blocked = false
  const sync = () => {
    send.disabled = busy || blocked || !ta.value.trim()
  }
  ta.addEventListener("input", () => {
    setDraft(id, ta.value)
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
  reply.block = (on) => {
    blocked = on
    if (on) put(err, null)
    sync()
  }

  async function submit() {
    const body = ta.value.trim()
    if (!body || busy || blocked) return
    clientId ??= newClientId()
    // 고른 후보가 있으면 참조를 실음 — 「고쳐 보냄」 · 「그대로 보냄」은 서버가 정함(A7)
    const ref = drafts.get(id)?.ref
    /** @type {Sending} */
    const job = {
      body,
      clientId,
      ref,
      statusTurn: turns.get(`status:${id}`),
      done: api(`/api/inbox/conversations/${encodeURIComponent(id)}/messages`, {
        method: "POST",
        body: ref ? { body, clientId, suggestion: ref } : { body, clientId },
      }),
    }
    replying.set(id, job)
    // 상태에 쓰기는 먼저 한 번(이 칸이 그사이 물러나도) — 칸 그리기는 follow가
    void job.done.then((r) => replied(id, job, r))
    await follow(job, true)
  }

  /**
   * 보내는 중을 이 칸에 그리고 결과를 받음 — 이 칸이 물러났으면(다른 대화로 감) 그리지 않음 · 다시 연 칸이 이어 받음
   * @param {Sending} job @param {boolean} mine 이 칸에서 보냄(보낸 뒤 초점을 입력 칸으로)
   */
  async function follow(job, mine) {
    busy = true
    clientId = job.clientId
    const label = /** @type {HTMLElement} */ (send.querySelector(".s-bt"))
    send.setAttribute("aria-busy", "true")
    label.textContent = T.sending
    sync()
    put(err, null)
    const r = await job.done
    if (!box.isConnected) return
    busy = false
    send.removeAttribute("aria-busy")
    label.textContent = T.send
    if (r.status === 200 || r.status === 201) {
      // 보내는 동안 이어 쓴 글은 남김 — 보낸 글만 뗌
      ta.value = afterSent(ta.value, job.body)
      clientId = null
      sync()
      // 보낸 뒤 판은 닫힘(A12)
      sug.close(false)
      if (mine) focusIfStill(box, ta)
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

  // 이 대화의 답장을 보내는 중이면(다른 대화에 갔다 옴) 그 보내기를 이어 받음
  const going = replying.get(id)
  if (going) void follow(going, false)

  box.append(sug.slot, field, err, foot)
  return box
}

/**
 * SC-3.1 답변 후보 판 — 받기 단추(입력 칸 아래 줄 맨 앞) · 판(입력 칸 위: 머리 · 경고 · 후보 셋 · 오류)
 * 받는 도중 판이 쪽에서 떨어지면(다른 대화) 늦게 온 응답은 버림 · 다시 누르면 앞 응답도 버림(차례 번호)
 * @param {string} id @param {HTMLTextAreaElement} ta @param {() => void} changed 답장 칸 글을 바꿨음(보내기 상태 · 같은 답장 번호 풂)
 */
function suggestPanel(id, ta, changed) {
  const slot = el("div", "a-slot")
  const opener = /** @type {HTMLButtonElement} */ (
    part({ k: "button", v: "secondary", sz: "sm", i: "sparkles", t: S.get })
  )
  opener.dataset.act = "suggest"
  const label = sub(opener, ".s-bt")
  // 받는 동안 아이콘 자리는 도는 표시 하나(시안 C 로딩 — 부품 busy 꼴 · 아이콘과 함께 두지 않음)
  const mark = sub(opener, ".s-i")
  const spin = el("span", "s-spin")
  let seq = 0
  let busy = false
  /** 빈도 한도로 막힌 동안(Retry-After) */
  let limited = false
  const sync = () => {
    opener.disabled = busy || limited
  }
  const setBusy = (/** @type {boolean} */ on) => {
    busy = on
    label.textContent = on ? S.getting : S.get
    if (on) {
      opener.setAttribute("aria-busy", "true")
      mark.replaceWith(spin)
    } else {
      opener.removeAttribute("aria-busy")
      spin.replaceWith(mark)
    }
    sync()
  }
  /** @param {boolean} back 받기 단추로 초점 */
  const close = (back) => {
    seq++
    if (busy) setBusy(false)
    const had = slot.contains(document.activeElement)
    put(slot, null)
    if (back || had) opener.focus()
  }

  /** 판 머리 — 「답변 후보」 + 모드(받은 응답의 mode — 받기 전 · 실패면 없음) + 닫기 @param {"mock" | "live" | null} mode */
  const head = (mode) => {
    const h = part({
      k: "row",
      v: "between",
      items: [
        {
          k: "row",
          items: [
            { k: "text", t: S.title, strong: true, i: "sparkles" },
            ...(mode
              ? [
                  {
                    k: "badge",
                    t: mode === "live" ? S.live : S.mock,
                    tone: "accent",
                    i: "flask-conical",
                  },
                ]
              : []),
          ],
        },
        { k: "icon", i: "x", t: S.close },
      ],
    })
    sub(h, ":scope > .s-ibtn").addEventListener("click", () => close(true))
    return h
  }

  /** 판(카드 한 장 — 이름은 머리 글) @param {"mock" | "live" | null} mode @param {Element[]} body */
  const panel = (mode, body) => {
    const sec = el("section", "a-sug")
    sec.setAttribute("aria-label", S.title)
    sec.append(head(mode), ...body)
    put(slot, sec)
    return sec
  }

  /** @param {Suggestions} data */
  const drawItems = (data) => {
    const list = part({
      k: "list",
      items: data.items.map((it) => ({
        t: S.approaches[it.approach],
        d: it.body,
        end: { k: "button", v: "secondary", sz: "sm", t: S.use },
      })),
    })
    list.querySelectorAll(".s-li").forEach((li, i) => {
      const it = data.items[i]
      const b = /** @type {HTMLButtonElement} */ (li.querySelector(".s-btn"))
      // 같은 이름 단추 셋 — 접근 이름에 그 접근을 붙임(보이는 글이 앞 — WCAG 2.5.3)
      b.setAttribute("aria-label", `${S.use} · ${S.approaches[it.approach]}`)
      b.addEventListener("click", () =>
        choose({ runId: data.runId, index: it.index }, it.body, b),
      )
    })
    const body = data.partial
      ? [part({ k: "banner", tone: "warning", t: S.partial }), list]
      : [list]
    panel(data.mode, body)
  }

  /**
   * 고르기 — 쓰던 글이 없거나 후보와 같으면 바로 넣음 · 다르면 「바꿀까요」(A12)
   * @param {SuggestionRef} ref @param {string} body @param {HTMLButtonElement} from
   */
  const choose = async (ref, body, from) => {
    const now = ta.value.trim()
    if (now && now !== body.trim() && !(await confirmReplace(from))) return
    ta.value = body
    setDraft(id, body, ref)
    changed()
    // 사용자가 바꾸기 창에 답한 바로 뒤 — 고른 글로 초점
    ta.focus()
  }

  /** @param {import("./lib.js").Reply} r */
  const drawFailure = (r) => {
    if (r.status === 429) {
      // 거절 — Retry-After 동안 받기 단추를 막음(서버 본문 retryAfter · 초)
      limited = true
      sync()
      const wait = Math.max(1, Number(r.data?.retryAfter) || 1)
      setTimeout(() => {
        limited = false
        sync()
      }, wait * 1000)
      panel(null, [part({ k: "banner", tone: "warning", t: S.rateLimited })])
      return
    }
    const code = /** @type {keyof typeof S.reasons} */ (r.data?.error)
    const reason = S.reasons[code] ?? messageOf(r, "")
    const banner = part({
      k: "banner",
      tone: "danger",
      t: S.failed,
      ...(reason ? { d: reason } : {}),
    })
    // 시간 넘김에는 「다시」(SC-3.1)
    if (code === "ai_timeout") {
      const again = /** @type {HTMLButtonElement} */ (
        part({ k: "button", v: "secondary", sz: "sm", t: S.retry })
      )
      again.addEventListener("click", () => fetchSuggestions())
      withAct(banner, again)
    }
    panel(null, [banner])
  }

  const fetchSuggestions = async () => {
    if (busy || limited) return
    const mine = ++seq
    setBusy(true)
    const sec = panel(null, [part({ k: "skeleton", l: 3 })])
    sec.setAttribute("aria-busy", "true")
    const r = await api(
      `/api/inbox/conversations/${encodeURIComponent(id)}/suggestions`,
      { method: "POST", body: {} },
    )
    // 늦게 온 응답 — 다른 대화로 갔거나(판이 쪽에서 떨어짐) 닫았거나 다시 받았음
    if (mine !== seq || !slot.isConnected) return
    setBusy(false)
    if (r.status === 200) drawItems(r.data)
    else drawFailure(r)
  }

  opener.addEventListener("click", () => fetchSuggestions())
  return { slot, opener, close }
}

/**
 * 「쓰던 글을 후보로 바꿀까요?」 확인 창(kui ConfirmDialog — 모달 dialog · Esc는 그대로 두기 · 초점은 덜 해로운 「그대로 두기」부터)
 * 닫으면 연 단추로 초점(바꾸면 고른 쪽이 답장 칸으로 옮김)
 * @param {HTMLButtonElement} from @returns {Promise<boolean>}
 */
function confirmReplace(from) {
  return new Promise((done) => {
    const dlg = /** @type {HTMLDialogElement} */ (el("dialog", "w-ov a-dialog"))
    dlg.dataset.kind = "dialog"
    const win = el("section", "w-win s-win")
    const title = /** @type {HTMLElement} */ (
      part({ k: "title", lv: 2, t: S.replaceTitle })
    )
    title.id = "a-replace-title"
    dlg.setAttribute("aria-labelledby", title.id)
    const keep = /** @type {HTMLButtonElement} */ (
      part({ k: "button", v: "secondary", t: S.keep })
    )
    const replace = /** @type {HTMLButtonElement} */ (
      part({ k: "button", v: "primary", t: S.replace })
    )
    keep.autofocus = true
    const acts = el("div", "s-cf")
    acts.append(keep, replace)
    win.append(title, part({ k: "para", t: S.replaceHint }), acts)
    winSlot("dialog", win)
    dlg.append(win)
    let answered = false
    const finish = (/** @type {boolean} */ yes) => {
      if (answered) return
      answered = true
      dlg.close()
      dlg.remove()
      if (!yes) from.focus()
      done(yes)
    }
    keep.addEventListener("click", () => finish(false))
    replace.addEventListener("click", () => finish(true))
    // Esc — 브라우저가 닫기 전에 받아 그대로 두기로
    dlg.addEventListener("cancel", (e) => {
      e.preventDefault()
      finish(false)
    })
    $.frame.append(dlg)
    dlg.showModal()
  })
}

/** 띠 글 아래에 동작 단추(kui Alert — 동작은 글 아래) @param {Element} banner @param {Element} act */
function withAct(banner, act) {
  sub(banner, ".s-bb").append(act)
  return banner
}

// ───── 모의 채널 보내기(SC-7 — 순서 B8 · README N58 – N60) ─────

/** @typedef {"new" | "advance" | "replay" | "stale" | "conflict" | "not_allowed"} MockScenario */
/** @typedef {"store" | "email"} MockChannel */
/** @typedef {{ ok: boolean, reason: "version_one" | "not_done" | null }} Applicable */
/** @typedef {{ channel: MockChannel, inquiryId: string, subject: string, customer: string, version: number, status: Status, conversationId: string | null, scenarios: Record<Exclude<MockScenario, "new">, Applicable> }} MockItem */

const MOCK_CHANNELS = /** @type {MockChannel[]} */ (["store", "email"])
const SCENARIOS = /** @type {MockScenario[]} */ ([
  "new",
  "advance",
  "replay",
  "stale",
  "conflict",
  "not_allowed",
])
/** 시나리오의 기대 결과 — 상담원이 상태를 바꾸지 않았을 때(api.md 「모의 발신기」 표) */
const EXPECTED = /** @type {const} */ ({
  new: "applied",
  advance: "applied",
  replay: "duplicate",
  stale: "stale",
  conflict: "conflict",
  not_allowed: "not_allowed",
})

/** 모의 채널 쪽 상태 — 쪽을 떠나도 고른 것은 남음(목록은 열 때마다 새로 받음) */
const mock = {
  /** @type {MockChannel} */ channel: /** @type {MockChannel} */ ("store"),
  /** @type {MockScenario} */ scenario: /** @type {MockScenario} */ ("new"),
  /** @type {string | null} */ inquiryId: /** @type {string | null} */ (null),
  /** 복사본 목록(받기 전 null) @type {MockItem[] | null} */
  items: /** @type {MockItem[] | null} */ (null),
  failed: false,
  sending: false,
  /** 빈도 한도로 막힌 동안 */
  limited: false,
  /** @type {ReturnType<typeof setTimeout> | undefined} */ limitTimer:
    /** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined),
  /** 늦게 온 목록 응답을 버림 */
  seq: 0,
}

/** 이 채널의 복사본(새것 먼저 — 서버 차례) */
const mockItems = () =>
  (mock.items ?? []).filter((x) => x.channel === mock.channel)

/** 고른 문의(없으면 그 채널 첫 문의) */
const mockItem = () => {
  const all = mockItems()
  return all.find((x) => x.inquiryId === mock.inquiryId) ?? all[0] ?? null
}

/** 시나리오를 지금 보낼 수 있는지 · 아니면 까닭(E58) @param {MockScenario} sc @returns {string | null} */
function mockBlocked(sc) {
  if (sc === "new") return null
  const it = mockItem()
  if (!it) return M.reasons.none
  const a = it.scenarios[sc]
  return a.ok ? null : M.reasons[a.reason ?? "none"]
}

/** 쪽 제목(h1) 아래 구역 제목은 h2 — 부품 칸 머리는 h3이라 제목 차례가 건너뜀(axe heading-order) · 모양은 그대로(.s-ctitle) @param {Element} box */
function sectionTitle(box) {
  const h = box.querySelector(":scope > .s-ch h3")
  if (!h) return box
  const h2 = el("h2", h.className)
  h2.append(...h.childNodes)
  h.replaceWith(h2)
  return box
}

/** 쪽 그리기 — 머리 · 데모 안내 띠 · 채널 · 시나리오 · 문의 고르기 · 보내기 줄 · 보낸 결과(와이어프레임 SC-7 차례) @param {boolean} focus */
function mockPage(focus) {
  const head = el("div", "s-row")
  const back = backButton()
  const title = part({ k: "title", lv: 1, t: M.title, sub: M.lead })
  const h1 = /** @type {HTMLElement} */ (title.querySelector("h1"))
  h1.setAttribute("tabindex", "-1")
  head.append(back, title)

  const demo = part({
    k: "banner",
    tone: "info",
    i: "flask-conical",
    t: M.demoTitle,
    d: M.demoHint,
  })

  const channels = sectionTitle(
    part({
      k: "stack",
      title: M.channel,
      items: [
        {
          k: "radios",
          label: M.channel,
          // 한 줄 라디오(시안 C 「채널」)
          v: "row",
          hideLabel: true,
          items: MOCK_CHANNELS.map((c) => ({
            t: M.channels[c].t,
            d: M.channels[c].d,
            sel: c === mock.channel,
          })),
        },
      ],
    }),
  )
  channels.querySelectorAll("input").forEach((input, i) => {
    input.addEventListener("change", () => {
      if (!(/** @type {HTMLInputElement} */ (input).checked)) return
      mock.channel = MOCK_CHANNELS[i]
      mock.inquiryId = mockItems()[0]?.inquiryId ?? null
      drawMockForm()
    })
  })

  const scenarios = sectionTitle(
    part({
      k: "stack",
      title: M.scenario,
      items: [
        {
          k: "radios",
          label: M.scenario,
          hideLabel: true,
          items: SCENARIOS.map((sc) => ({
            t: M.scenarios[sc].t,
            d: M.scenarios[sc].d,
            sel: sc === mock.scenario,
          })),
        },
        { k: "text", tone: "muted", size: "x", t: M.expectNote },
      ],
    }),
  )
  scenarios.querySelectorAll("input").forEach((input, i) => {
    input.addEventListener("change", () => {
      if (!(/** @type {HTMLInputElement} */ (input).checked)) return
      mock.scenario = SCENARIOS[i]
      drawMockForm()
    })
  })

  // 문의 고르기 — 진짜 select(부품 칸의 모양 · 접근 이름은 칸 라벨)
  const field = /** @type {HTMLElement} */ (
    part({ k: "field", type: "select", label: M.inquiry, hint: M.inquiryHint })
  )
  const select = /** @type {HTMLSelectElement} */ (el("select", "a-select"))
  sub(field, ".s-control input").replaceWith(select)
  select.addEventListener("change", () => {
    mock.inquiryId = select.value || null
    drawMockForm()
  })
  const reload = /** @type {HTMLButtonElement} */ (
    part({ k: "button", v: "ghost", sz: "sm", i: "refresh-cw", t: M.reload })
  )
  reload.classList.add("a-reload")
  reload.addEventListener("click", () => void loadMock())
  const pick = el("div", "s-hrow")
  pick.append(field, reload)
  const listNotice = el("div", "a-slot")

  const sendRow = el("div", "s-hrow a-sendrow")
  const send = /** @type {HTMLButtonElement} */ (
    part({ k: "button", v: "primary", i: "send", t: M.send })
  )
  send.addEventListener("click", () => void sendMock())
  const sendHint = part({ k: "text", tone: "muted", size: "x", t: "" })
  sendRow.append(send, sendHint)

  const result = el("div", "a-slot a-mockresult")
  result.setAttribute("role", "status")

  Object.assign($, {
    mockChannels: channels,
    mockScenarios: scenarios,
    mockField: field,
    mockSelect: select,
    mockReload: reload,
    mockListNotice: listNotice,
    mockSend: send,
    mockSendHint: sendHint,
    mockResult: result,
  })
  $.page.replaceChildren(
    head,
    demo,
    channels,
    scenarios,
    pick,
    listNotice,
    sendRow,
    result,
  )
  drawMockForm()
  if (focus) h1.focus()
  void loadMock()
}

/** 고른 값에 맞춰 칸을 맞춤 — 다시 만들지 않고 제자리에서(초점 · 고른 라디오를 지킴) */
function drawMockForm() {
  if (state.page !== "mock" || !$.mockSelect?.isConnected) return
  // 시나리오 — 보낼 수 없으면 비활성 + 까닭(설명 줄 · E58) · 보낼 수 있으면 설명 + 기대 결과
  $.mockScenarios.querySelectorAll(".s-radio").forEach((lab, i) => {
    const sc = SCENARIOS[i]
    const input = /** @type {HTMLInputElement} */ (lab.querySelector("input"))
    const why = mock.items ? mockBlocked(sc) : null
    input.disabled = why !== null
    const expect =
      sc === "replay" ? M.replayOf(W.result.applied) : W.result[EXPECTED[sc]]
    sub(lab, ".s-hint").textContent = why ?? M.expect(M.scenarios[sc].d, expect)
  })
  // 문의 고르기 — 새 문의는 고르지 않음 · 없으면 「먼저 새 문의를 보내 주십시오.」
  const select = /** @type {HTMLSelectElement} */ ($.mockSelect)
  const all = mockItems()
  // 고른 문의가 아직 목록에 없으면(막 보낸 새 문의 — 목록을 다시 받는 중) 첫 줄을 보이되 고른 값은 지움 없이 둠
  const it = mockItem()
  /** @type {HTMLOptionElement[]} */
  const opts = all.map((x) => {
    const o = /** @type {HTMLOptionElement} */ (
      el(
        "option",
        "",
        M.inquiryOption(
          x.inquiryId,
          x.customer,
          x.subject,
          x.version,
          T.status[x.status],
        ),
      )
    )
    o.value = x.inquiryId
    o.selected = x.inquiryId === it?.inquiryId
    return o
  })
  if (!opts.length) {
    const o = /** @type {HTMLOptionElement} */ (
      el("option", "", mock.items ? M.noInquiry : M.loading)
    )
    o.value = ""
    opts.push(o)
  }
  const sig = JSON.stringify([opts.map((o) => o.textContent), it?.inquiryId])
  if (select.dataset.sig !== sig) {
    select.dataset.sig = sig
    select.replaceChildren(...opts)
  }
  const off = mock.scenario === "new" || !all.length
  select.disabled = off
  const box = sub($.mockField, ".s-control")
  if (off) box.dataset.dis = ""
  else delete box.dataset.dis
  sub($.mockField, ":scope > .s-hint").textContent =
    mock.scenario === "new"
      ? M.inquiryNew
      : mock.items && !all.length
        ? M.reasons.none
        : M.inquiryHint
  // 보내기 — 보내는 중 · 빈도 한도 · 보낼 수 없는 시나리오면 막힘
  const send = /** @type {HTMLButtonElement} */ ($.mockSend)
  const blocked = !mock.items || mockBlocked(mock.scenario) !== null
  send.disabled = mock.sending || mock.limited || blocked
  if (mock.sending) send.setAttribute("aria-busy", "true")
  else send.removeAttribute("aria-busy")
  sub(send, ".s-bt").textContent = mock.sending ? M.sending : M.send
  $.mockSendHint.textContent = mock.limited
    ? M.limited
    : M.sendHint(M.channels[mock.channel].t)
}

/** 복사본 목록 받기 — 쪽을 열 때 · 보낸 뒤 · 「다시 불러오기」(README N58) */
async function loadMock() {
  const seq = ++mock.seq
  const reload = /** @type {HTMLButtonElement} */ ($.mockReload)
  reload.disabled = true
  const r = await api("/api/inbox/mock-channel")
  if (seq !== mock.seq || state.page !== "mock") return
  reload.disabled = false
  if (r.status !== 200 || !Array.isArray(r.data?.items)) {
    mock.failed = true
    const b = part({
      k: "banner",
      tone: "danger",
      t: M.loadFailed,
      act: [{ k: "button", v: "secondary", sz: "sm", t: T.retry }],
    })
    b.querySelector("button")?.addEventListener("click", () => void loadMock())
    put($.mockListNotice, b)
    drawMockForm()
    return
  }
  mock.failed = false
  put($.mockListNotice, null)
  mock.items = r.data.items
  drawMockForm()
}

/** 보내기 — 서버 발신기가 서명해 웹훅 주소로(비밀 값은 브라우저에 오지 않음) · 결과는 받은 그대로(README N58 · N59) */
async function sendMock() {
  if (mock.sending) return
  const scenario = mock.scenario
  const channel = mock.channel
  const inquiryId = scenario === "new" ? undefined : mockItem()?.inquiryId
  // 보내는 동안 바뀔 수 있는 고름(채널 · 문의) — 새 문의 결과는 그대로일 때만 그 문의를 고름(T-105)
  const picked = mock.inquiryId
  mock.sending = true
  drawMockForm()
  const r = await api("/api/inbox/mock-channel/send", {
    method: "POST",
    body: { channel, scenario, ...(inquiryId ? { inquiryId } : {}) },
  })
  mock.sending = false
  if (state.page !== "mock") return
  if (r.status === 200) {
    put($.mockResult, mockResult(scenario, r.data))
    if (
      scenario === "new" &&
      mock.channel === channel &&
      mock.inquiryId === picked
    )
      mock.inquiryId = r.data.inquiryId
  } else if (r.status === 429 && r.data?.error === "rate_limited") {
    // 거절 — Retry-After 동안 보내기 단추를 막음(서버 본문 retryAfter · 초)
    put($.mockResult, null)
    mock.limited = true
    clearTimeout(mock.limitTimer)
    const wait = Math.max(1, Number(r.data?.retryAfter) || 1)
    mock.limitTimer = setTimeout(() => {
      mock.limited = false
      drawMockForm()
    }, wait * 1000)
  } else {
    const why =
      r.status === 0
        ? COPY.errors.mock_send_failed
        : (r.data?.message ?? COPY.errors.internal)
    put(
      $.mockResult,
      part({ k: "banner", tone: "danger", t: M.failed, d: why }),
    )
  }
  drawMockForm()
  // 복사본이 바뀌었을 수 있음 — 다시 받음(보낼 수 없게 된 시나리오 · 없는 문의도 여기서 맞춤)
  void loadMock()
}

/** 보낸 결과 — 결과 · 이벤트 ID 앞 8자 · 버전 · 상태 · 「문의 열기」 · 기대와 다르면 까닭 한 줄 @param {MockScenario} scenario @param {any} d */
function mockResult(scenario, d) {
  /** @type {keyof typeof RESULT_TONE} */
  const result = d.result
  const shown =
    result === "duplicate" && d.replayOf
      ? M.replayOf(W.result[/** @type {HookResult} */ (d.replayOf)])
      : W.result[result]
  const link = d.conversationId
    ? { k: "link", i: "arrow-right", t: M.open }
    : d.inquiryId
  const box = el("div", "a-sug")
  const kv = sectionTitle(
    part({
      k: "kv",
      title: M.result,
      sub: M.resultSub(
        timeOf(new Date().toISOString()),
        M.scenarios[scenario].t,
      ),
      items: [
        [M.resultKey, { k: "badge", tone: RESULT_TONE[result], t: shown }],
        [M.eventKey, String(d.eventId).slice(0, EVENT_ID_SHOWN)],
        [M.versionKey, String(d.version)],
        [M.statusKey, T.status[/** @type {Status} */ (d.status)]],
        [M.inquiryKey, link],
      ],
    }),
  )
  const a = kv.querySelector("a.s-link")
  if (a && d.conversationId) {
    const path = `/inbox/c/${d.conversationId}`
    a.setAttribute("href", path)
    a.addEventListener("click", (e) => {
      const me = /** @type {MouseEvent} */ (e)
      if (me.metaKey || me.ctrlKey || me.shiftKey || me.button !== 0) return
      e.preventDefault()
      go(path)
    })
  }
  box.append(kv)
  if (result !== EXPECTED[scenario])
    box.append(part({ k: "banner", tone: "warning", t: M.differs }))
  return box
}

// ───── 주소 ─────

/**
 * 셸이 보이는 쪽 — 문의는 인박스 틀(목록 · 대화 두 칸) · 모의 채널은 같은 셸의 쪽 틀(page · 한 열 column — 와이어프레임 SC-7)
 * 목록 · 대화 칸은 떼어 두기만 하고 상태는 그대로(스트림 이벤트가 계속 그림) · 돌아오면 다시 붙임
 * @param {Page} page
 */
function showPage(page) {
  const links = $.nav.querySelectorAll("a")
  links.forEach((a, i) => {
    if (i === NAV_OF[page]) a.setAttribute("aria-current", "page")
    else a.removeAttribute("aria-current")
  })
  for (const [btn, on] of /** @type {[HTMLElement, boolean][]} */ ([
    [$.mockBtn, page === "mock"],
    [$.returnsBtn, page === "returns" || page === "returnDetail"],
    [$.depositsBtn, page === "deposits"],
  ]))
    if (on) btn.setAttribute("aria-pressed", "true")
    else btn.removeAttribute("aria-pressed")
  if (state.page === page) return
  if (
    state.page === "returns" ||
    state.page === "returnDetail" ||
    state.page === "deposits"
  )
    returnsUi.leave()
  state.page = page
  if (page === "returnDetail") {
    // 두 열(본문 약 5 · 옆 칸 약 2 — 와이어프레임 SC-4.1) · 1280 아래는 쌓음
    $.frame.dataset.frame = "page"
    delete $.frame.dataset.width
    $.frame.dataset.focus = "main"
    $.body.dataset.cols = "2"
    $.page = el("section", "w-col")
    $.page.dataset.key = "main"
    $.page.setAttribute("aria-label", RT.title)
    $.page.style.setProperty("--w", "5")
    $.pageSide = el("section", "w-col")
    $.pageSide.dataset.key = "side"
    $.pageSide.setAttribute("aria-label", RT.customer)
    $.pageSide.style.setProperty("--w", "2")
    $.body.replaceChildren($.page, $.pageSide)
    return
  }
  if (page !== "inbox") {
    $.frame.dataset.frame = "page"
    $.frame.dataset.width = page === "mock" ? "column" : "page"
    $.body.dataset.cols = "1"
    $.page = el("section", "w-col")
    $.page.dataset.key = "page"
    $.page.setAttribute(
      "aria-label",
      page === "mock"
        ? M.title
        : page === "deposits"
          ? RT.depositsTitle
          : RT.title,
    )
    $.body.replaceChildren($.page)
    return
  }
  $.frame.dataset.frame = "inbox"
  delete $.frame.dataset.width
  $.body.dataset.cols = "3"
  $.body.replaceChildren($.h1, $.list, $.main, $.side)
  // 떼어 둔 동안 그린 줄은 자리 재기가 없었음 — 붙인 뒤 한 번 더
  drawRows()
  state.drawnId = null
}

/** 주소 바꾸기(목록 ↔ 대화) @param {string} path */
function go(path) {
  // 처리 건 · 입금 대조 쪽은 제 주소의 거르기(?stage= · ?result=)를 씀 — 문의 거르기를 붙이지 않음
  const url = /^\/inbox\/(returns|deposits)/.test(path)
    ? path
    : path + filterQuery()
  if (location.pathname + location.search !== url)
    history.pushState(null, "", url)
  route(true)
}

/** 주소대로 — /inbox(고른 대화 없음) · /inbox/c/<ID> · /inbox/mock-channel(SC-7) @param {boolean} focus */
function route(focus) {
  const detail = location.pathname.match(/^\/inbox\/returns\/([A-Za-z0-9_-]+)$/)
  if (
    location.pathname === "/inbox/returns" ||
    location.pathname === "/inbox/deposits" ||
    detail
  ) {
    state.openId = null
    markRead.seq++
    if (detail) {
      showPage("returnDetail")
      document.title = `${RT.title} · ${T.product}`
      returnsUi.detailPage(detail[1], $.page, $.pageSide, focus)
    } else if (location.pathname === "/inbox/returns") {
      showPage("returns")
      document.title = `${RT.title} · ${T.product}`
      returnsUi.listPage($.page, focus)
    } else {
      showPage("deposits")
      document.title = `${RT.depositsTitle} · ${T.product}`
      returnsUi.depositsPage($.page, focus)
    }
    return
  }
  if (location.pathname === "/inbox/mock-channel") {
    showPage("mock")
    state.openId = null
    markRead.seq++
    document.title = `${M.title} · ${T.product}`
    mockPage(focus)
    return
  }
  showPage("inbox")
  const m = location.pathname.match(/^\/inbox\/c\/([A-Za-z0-9_-]+)$/)
  if (m) {
    $.frame.dataset.focus = "main"
    document.title = `${T.convLabel} · ${T.product}`
    openConversation(m[1], focus)
    return
  }
  const was = state.openId
  state.openId = null
  markRead.seq++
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
  state.agentId = s.data.agent.id
  // 주소의 거르기로 시작 · 모르는 값이면 주소를 고침(SC-2)
  readFilter()
  const canonical = location.pathname + filterQuery()
  if (location.pathname + location.search !== canonical)
    history.replaceState(null, "", canonical)
  root.replaceChildren(shell(s.data))
  root.removeAttribute("aria-busy")
  addEventListener("popstate", () => {
    // 뒤로 · 앞으로 간 주소의 거르기를 따름(거르기는 기록을 쌓지 않으나 다른 거르기의 주소로 돌아올 수 있음)
    if (readFilter()) {
      state.limit = PAGE
      state.stick = null
      markTab()
      $.rows.replaceChildren()
      drawRows()
    }
    route(true)
  })
  addEventListener("scroll", seenBottom, { passive: true })
  // 떠날 때 닫고, 뒤로 · 앞으로(bfcache)로 돌아오면 새로 엶(T-80 · 결정 D-037)
  addEventListener("pagehide", () => closeStream())
  addEventListener("pageshow", (e) => {
    if (e.persisted) openStream()
  })
  route(false)
  openStream()
}

main(/** @type {HTMLElement} */ (document.getElementById("app")))
