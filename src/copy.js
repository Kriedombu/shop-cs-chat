// 화면 글은 모두 이 파일 한 곳에 둔다(장부 C-039 · 공통 디자인 규칙 10) — 합니다체.
// `pnpm copy:check`가 이 파일 밖의 한글 화면 글과 해요체 · 반말 끝맺음을 막는다(scripts/copy-check.mjs)
// 인박스 · 위젯 · 가상 쇼핑몰이 함께 쓴다. 서버 로그 · 오류 메시지(개발자가 읽는 글)는 화면 글이 아니라 여기 두지 않는다

/** 「로 · 으로」 — 끝 글자에 받침이 없거나 ㄹ 받침이면 「로」(대기로 · 완료로 · 처리 중으로) @param {string} word */
const toParticle = (word) => {
  const c = (word.at(-1) ?? "").charCodeAt(0) - 0xac00
  if (c < 0 || c > 11171) return "로"
  const tail = c % 28
  return tail === 0 || tail === 8 ? "로" : "으로"
}

export const COPY = {
  demo: {
    /** 「지원자 개인 데모」 표시 — 완료 기준. 화면 껍데기(SH-1 · SC-8 · SC-9 · SC-10)가 생기면 그 자리에 그린다 */
    badge: "지원자 개인 데모",
  },
  /** 고객사 이름 — 시안 · 와이어프레임과 같은 글(가상 쇼핑몰 두 곳 · 협업 요청 K-6) */
  tenants: {
    a: "가상 쇼핑몰 A",
    b: "가상 쇼핑몰 B",
  },
  /** 상담 인박스 화면(SC-1 로그인 · SH-1 껍데기 · SC-2 목록 · SC-3 대화 · SC-3.6 상태 — 순서 B3) */
  inbox: {
    product: "상담 인박스",
    lead: "가상 쇼핑몰 두 곳의 상담을 한곳에서 받습니다.",
    demoTitle: "지원자 개인 데모입니다.",
    demoBody:
      "데모 계정 단추로 바로 들어갑니다. 서버가 다시 뜨면 데이터가 처음으로 돌아가고 다시 로그인합니다.",
    enter: {
      a: "가상 쇼핑몰 A 상담원으로 들어가기",
      b: "가상 쇼핑몰 B 상담원으로 들어가기",
    },
    entering: "들어가는 중",
    loginFailed: "로그인하지 못했습니다. 다시 시도해 주십시오.",
    loginLimited: "잠시 뒤 다시 시도해 주십시오.",
    loginTitle: "로그인",
    sections: "구역",
    railLabel: "상담원 메뉴",
    inquiries: "문의",
    logout: "로그아웃",
    loggingOut: "나가는 중",
    listLabel: "문의 목록",
    listTitle: "모든 문의",
    filter: "거르기",
    filterTitle: "채널",
    statusTabs: "상태",
    status: {
      waiting: "대기",
      in_progress: "처리 중",
      done: "완료",
      all: "전체",
    },
    channel: {
      web: "채팅 위젯",
      store: "모의 스토어",
      email: "이메일",
      all: "모든 채널",
    },
    unread: "안 읽음",
    more: "더 보기",
    loadingMore: "불러오는 중",
    emptyAll: "아직 들어온 문의가 없습니다.",
    emptyFiltered: "조건에 맞는 문의가 없습니다.",
    clearFilter: "거르기 풀기",
    listFailed: "문의를 불러오지 못했습니다.",
    retry: "다시 시도",
    noneTitle: "대화를 고르면 여기에 보입니다.",
    noneHint: "왼쪽 목록에서 문의를 골라 주십시오.",
    convLabel: "대화",
    back: "목록으로",
    messages: "메시지",
    auto: "자동 답변",
    agent: "상담원",
    convFailed: "대화를 불러오지 못했습니다.",
    notFound: "찾을 수 없습니다.",
    notFoundHint: "다른 고객사의 대화이거나 없는 대화입니다.",
    reply: "답장",
    /** @param {string} name */
    replyHint: (name) => `${name} 님에게 보낼 답장 — Ctrl+Enter로 보냅니다`,
    send: "보내기",
    sending: "보내는 중",
    sendFailed: "보내지 못했습니다.",
    resend: "다시 보내기",
    sent: "보냈습니다.",
    statusMenu: "상태 고르기",
    statusNow: "지금 상태",
    changeStatus: "상태 바꾸기",
    changing: "바꾸는 중",
    statusFailed: "상태를 바꾸지 못했습니다.",
    /** @param {string} label */
    statusChanged: (label) => `${label}${toParticle(label)} 바꿨습니다.`,
    reopen: "다시 열기",
    close: "닫기",
  },
  server: {
    /** 뜰 때 채우는 동안(503 · Retry-After) — 결정 D-008 */
    notReady: "서버를 준비하고 있습니다. 잠시 뒤 다시 시도해 주십시오.",
    notFound: "찾는 주소가 없습니다.",
  },
  /** API 오류 본문의 message — 오류 유형마다 하나(docs/spec/exceptions.md · api.md 「공통 규칙」) */
  errors: {
    unauthenticated: "세션이 끝났습니다. 다시 로그인해 주십시오.",
    origin_rejected: "이 화면에서 보낸 요청이 아니라 받지 않았습니다.",
    json_only: "요청 형식이 맞지 않습니다.",
    rate_limited: "요청이 많습니다. 잠시 뒤 다시 시도해 주십시오.",
    invalid: "입력한 값을 확인해 주십시오.",
    not_found: "찾을 수 없습니다.",
    internal: "처리하지 못했습니다. 잠시 뒤 다시 시도해 주십시오.",
  },
}

/** 준비 중 응답 본문(글) — 표시 자리 「지원자 개인 데모」를 함께 */
export const notReadyText = () => `${COPY.demo.badge} — ${COPY.server.notReady}`
