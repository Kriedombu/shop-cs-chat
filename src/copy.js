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
    /** SH-1 연결 띠(순서 B5 · 시안 C 「연결 띠」) */
    connecting: "연결하는 중입니다.",
    connectingHint: "문의 목록을 받으면 바로 보입니다.",
    reconnecting: "실시간 연결이 끊겼습니다. 다시 연결하는 중입니다.",
    reconnectingHint: "끊긴 동안 들어온 글은 다시 연결되면 한 번에 맞춥니다.",
    resyncing: "다시 맞추는 중입니다.",
    resyncingHint:
      "서버에서 받은 내용으로 목록과 대화를 새로 맞춥니다. 쓰던 글은 그대로 둡니다.",
    notReady: "서버를 준비하고 있습니다.",
    notReadyHint: "준비가 끝나면 저절로 연결합니다.",
    failed: "실시간 연결이 되지 않습니다.",
    failedHint: "잠시 뒤 저절로 다시 시도합니다.",
    /** SC-3 메시지 줄 위를 보는 동안 온 글 @param {number} n */
    newMessages: (n) => `새 글 ${n}개`,
    /** SC-3 세대가 바뀌어 없어진 대화(시안 C 「복구 안 됨 띠」) @param {string} who @param {string} at */
    lostTitle: (who, at) => `원래 대화: ${who} · ${at} 시작`,
    lostHint:
      "대화가 복구되지 않았습니다. 서버가 다시 떠 이 대화가 없어졌습니다. 보내기는 막혔고, 쓰던 글은 칸에 남아 있어 복사할 수 있습니다.",
    copyDraft: "쓰던 글 복사",
    copied: "쓰던 글을 복사했습니다.",
  },
  server: {
    /** 뜰 때 채우는 동안(503 · Retry-After) — 결정 D-008 */
    notReady: "서버를 준비하고 있습니다. 잠시 뒤 다시 시도해 주십시오.",
    notFound: "찾는 주소가 없습니다.",
  },
  /** 채팅 위젯(SC-8 여는 단추 · SC-8.1 대화 창 · SC-8.2 상태 — 순서 B4 · 시안 C) */
  widget: {
    /** 위젯 손님의 목록 표시 이름(인박스 쪽) @param {number} n */
    visitorLabel: (n) => `방문자 #${n}`,
    /** 쇼핑몰 페이지에 끼우는 iframe의 접근 이름(embed.js — 서버가 채움) */
    frameTitle: "상담 위젯",
    open: "상담 창 열기",
    close: "상담 창 닫기",
    me: "나",
    agent: "상담원",
    auto: "자동 답변",
    messages: "대화",
    greeting: "무엇을 도와드릴까요?",
    greetingHint: "첫 글을 보내면 상담이 시작되고 상담원이 이 창에서 답합니다.",
    input: "메시지",
    placeholder: "메시지를 입력해 주십시오",
    send: "보내기",
    sending: "보내는 중",
    sendFailed: "보내지 못했습니다 · ",
    rateLimited: "잠시 뒤 다시 보내 주십시오 · ",
    resend: "다시 보내기",
    connecting: "연결하는 중입니다.",
    connectingHint: "연결되기 전에도 글을 쓸 수 있습니다.",
    reconnecting: "다시 연결하는 중입니다.",
    reconnectingHint: "연결이 끊긴 동안 쓴 글은 입력 칸에 그대로 있습니다.",
    failed: "연결하지 못했습니다. 잠시 뒤 다시 시도합니다.",
    failedHint: "쓴 글은 입력 칸에 그대로 있고, 연결되면 이어서 받습니다.",
    storageBlocked:
      "이 브라우저에서는 새로고침하면 이 대화로 돌아오지 못합니다.",
    storageBlockedHint: "글은 그대로 보낼 수 있습니다.",
    notReady: "서버를 준비하고 있습니다.",
    notReadyHint: "잠시 뒤 저절로 다시 연결합니다.",
    lost: "대화가 복구되지 않았습니다.",
    lostHint:
      "앞의 대화를 찾지 못했습니다. 쓰던 글은 입력 칸에 그대로 있고, 새 대화로 보내면 상담원이 이어서 봅니다.",
    newConversation: "새 대화로 보내기",
  },
  /** 가상 쇼핑몰 페이지(SC-9 · SC-10 — 위젯을 붙인 무대 · 빌드 때 HTML 안 JSON으로 찍고 공용 부품으로 그림 · 결정 D-036) */
  shop: {
    band: "지원자 개인 데모 — 가상 쇼핑몰입니다.",
    bandHint:
      "상품과 가격은 지어낸 것이고 주문할 수 없습니다. 오른쪽 아래 단추로 상담 위젯을 열어 보십시오.",
    /** 장바구니 단추의 접근 이름 — 보이는 수를 이름에 넣음(axe label-content-name-mismatch) @param {number} n */
    cart: (n) => `장바구니 · 상품 ${n}`,
    menuLabel: "가게 메뉴",
    main: "쇼핑몰 본문",
    newIn: "새로 옴",
    lowStock: "품절 임박",
    a: {
      menu: ["신상품", "상의", "하의", "세일"],
      hero: "겨울 니트 모음",
      heroImage: "겨울 니트 모음 대표 그림",
      heroHint: "포근한 울 혼방 니트를 새로 들였습니다.",
      products: [
        {
          name: "울 혼방 라운드 니트",
          opt: "아이보리 · 그레이 · 네이비",
          price: "49,000원",
          badge: "newIn",
        },
        {
          name: "캐시미어 블렌드 터틀넥",
          opt: "블랙 · 오트밀",
          price: "69,000원",
        },
        {
          name: "케이블 짜임 카디건",
          opt: "크림 · 차콜",
          price: "59,000원",
          badge: "lowStock",
        },
      ],
      footer:
        "가상 쇼핑몰 A · 지원자 개인 데모를 위해 지어낸 가게입니다. 실제 상품 · 주문 · 연락처는 없습니다.",
    },
    b: {
      menu: ["신상품", "주방", "침구", "세일"],
      hero: "주방 정리 모음",
      heroImage: "주방 정리 모음 대표 그림",
      heroHint: "새해 맞이 주방 정리 용품을 모았습니다.",
      products: [
        {
          name: "스테인리스 밀폐 용기 4종",
          opt: "소 · 중 · 대 · 특대",
          price: "24,000원",
          badge: "newIn",
        },
        { name: "워싱 리넨 침구 세트", opt: "퀸 · 킹", price: "89,000원" },
        { name: "원목 3단 수납 선반", opt: "내추럴 · 월넛", price: "59,000원" },
      ],
      footer:
        "가상 쇼핑몰 B · 지원자 개인 데모를 위해 지어낸 가게입니다. 실제 상품 · 주문 · 연락처는 없습니다.",
    },
  },
  /** API 오류 본문의 message — 오류 유형마다 하나(docs/spec/exceptions.md · api.md 「공통 규칙」) */
  errors: {
    unauthenticated: "세션이 끝났습니다. 다시 로그인해 주십시오.",
    origin_rejected: "이 화면에서 보낸 요청이 아니라 받지 않았습니다.",
    json_only: "요청 형식이 맞지 않습니다.",
    rate_limited: "요청이 많습니다. 잠시 뒤 다시 시도해 주십시오.",
    invalid: "입력한 값을 확인해 주십시오.",
    not_found: "찾을 수 없습니다.",
    token_unknown: "대화를 이어 갈 수 없습니다. 다시 연결합니다.",
    tenant_full: "지금은 새 상담을 열 수 없습니다.",
    internal: "처리하지 못했습니다. 잠시 뒤 다시 시도해 주십시오.",
  },
}

/** 준비 중 응답 본문(글) — 표시 자리 「지원자 개인 데모」를 함께 */
export const notReadyText = () => `${COPY.demo.badge} — ${COPY.server.notReady}`
