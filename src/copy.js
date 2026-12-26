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
    /** 세션이 끝나 로그인으로 온 때만(`ended=1` — 처음 온 때는 없음 · 시안 C 권한 없음) */
    loginEnded: "세션이 끝났습니다. 다시 로그인해 주십시오.",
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
    /** 스냅샷 전 대화 머리 제목(손님 이름을 아직 모름 — 빈 제목은 axe empty-heading) */
    headLoading: "대화를 불러오는 중",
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
  /** SC-3.2 라벨 달기 · SC-2.1 라벨 거르기(순서 B7 · 시안 C 「라벨 묶음」 · 「SC-3.2/라벨」 · 「라벨 찾기 칸」 · 「라벨 목록」 · 「새 라벨 만들기」 · 「라벨 한도 안내」) */
  labels: {
    title: "라벨",
    nav: "라벨로 거르기",
    /** 목록 머리 보기 이름(고른 라벨) @param {string} name */
    view: (name) => `라벨 · ${name}`,
    none: "라벨 없음",
    pick: "라벨 고르기",
    search: "라벨 찾기 · 새 이름",
    create: "새 라벨 만들기",
    /** @param {string} name */
    createNamed: (name) => `「${name}」 라벨 만들기`,
    tooLong: "라벨 이름은 20자까지 쓸 수 있습니다.",
    failed: "라벨을 바꾸지 못했습니다.",
    duplicate: "같은 이름의 라벨이 있습니다.",
    rate: "잠시 뒤 다시 시도해 주십시오.",
    conversationLimit: "라벨은 대화마다 5개까지 달 수 있습니다.",
    tenantLimit: "고객사 라벨은 30개까지 만들 수 있습니다 — 지금 30개입니다.",
    emptyAll: "라벨이 없습니다.",
    emptyFiltered: "이 라벨이 달린 대화가 없습니다.",
    missing: "찾을 수 없습니다.",
    missingHint: "이 고객사에 없는 라벨입니다.",
  },
  /** SC-3.3 주문 정보 패널 · 옆 칸(순서 B11 · 시안 C 「주문 카드」 · 「주문 번호로 연결」 · 「패널 열기 단추」 · 결정 D-048) */
  // 자동 분류 태그(SC-3.4 · SC-2 거르기 · 순서 B12 · 결정 D-049) — 값 차례는 public/ui/tags.js
  tags: {
    names: {
      cancel: "취소",
      refund: "환불",
      return: "반품",
      exchange: "교환",
      repair: "AS",
      shipping: "배송",
      payment: "결제",
      product: "상품",
      order_change: "주문 변경",
      other: "기타",
    },
    pending: "분류하는 중",
    failed: "분류하지 못했습니다",
    mock: "모의 분류",
    filterTitle: "태그",
    all: "모든 태그",
    /** 화면 낭독기 이름 — 배지 글은 태그 이름만 @param {string} name */
    label: (name) => `자동 분류 태그 ${name}`,
  },
  orders: {
    side: "옆 패널",
    open: "옆 패널 열기",
    close: "옆 패널 닫기",
    title: "주문",
    mock: "모의 주문",
    fold: "주문 패널 접기",
    unfold: "주문 패널 펼치기",
    no: "주문 번호",
    items: "상품",
    amount: "금액",
    payment: "결제",
    shipping: "배송",
    orderedAt: "주문 시각",
    /** @param {string} name @param {number} qty */
    item: (name, qty) => `${name} × ${qty}`,
    /** 금액 — 원 단위 정수 @param {number} n */
    won: (n) => `${n.toLocaleString("ko-KR")}원`,
    paymentStatus: {
      paid: "결제 완료",
      awaiting_deposit: "입금 기다림",
      refunded: "환불됨",
    },
    shippingStatus: {
      preparing: "준비 중",
      shipping: "배송 중",
      delivered: "배송 완료",
      returning: "수거 중",
    },
    noShipping: "배송 정보가 아직 없습니다",
    empty: "연결된 주문이 없습니다.",
    emptyHint: "아래 칸에 주문 번호를 넣어 연결합니다.",
    storeHint: "스토어 문의의 주문은 스토어가 보낸 주문 번호로만 연결됩니다.",
    link: "주문 번호로 연결",
    relink: "다른 주문 연결",
    placeholder: "주문 번호 — OD-로 시작합니다",
    linkButton: "연결",
    linking: "연결하는 중",
    linked: "주문을 연결했습니다.",
    notFound: "찾을 수 없습니다",
    badNo: "주문 번호는 영문 · 숫자 · -로 32자까지입니다",
    failed: "주문을 연결하지 못했습니다.",
    retry: "다시 시도",
  },
  /** SC-4 · SC-4.1 · SC-4.2 · SC-4.3 교환 · 환불 · 수거와 입금 대조(순서 B13 · 결정 D-050) */
  returns: {
    nav: "교환 · 환불",
    depositsNav: "입금 대조",
    title: "교환 · 환불 처리",
    mock: "모의 입금",
    stage: {
      received: "접수",
      pickup_requested: "수거 요청",
      picked_up: "수거 완료",
      inspecting: "검수",
      awaiting_deposit: "입금 기다림",
      done: "끝",
      rejected: "거절",
    },
    kind: { exchange: "교환", return: "반품", refund: "환불" },
    /** 단계 띠 끝 칸(R2) */
    doneStep: {
      exchange: "끝 · 교환 발송",
      return: "끝 · 환불",
      refund: "끝 · 환불",
    },
    result: {
      matched: "맞음",
      amount_mismatch: "금액 다름",
      missing: "입금 없음",
      unowned: "주인 없는 입금",
    },
    /** 고객사 안 표시 번호 @param {number} n */
    caseNo: (n) => `RT-${String(n).padStart(4, "0")}`,
    /** 상품 칸 — 첫 품목 이름 · 둘 이상이면 「외 N」 @param {string} name @param {number} n */
    product: (name, n) => (n > 1 ? `${name} 외 ${n - 1}` : name),
    /** 다음 단계 단추 @param {string} stage 단계 이름 */
    to: (stage) => `${stage}${toParticle(stage)}`,
    /** @param {string} stage 단계 이름 */
    moved: (stage) => `${stage}${toParticle(stage)} 바꿨습니다.`,
    stageTabs: "단계",
    all: "전체",
    col: {
      orderNo: "주문 번호",
      createdAt: "접수 시각",
      kind: "종류",
      product: "상품",
      customer: "손님",
      amountDue: "받을 금액",
      recon: "입금 대조",
      stage: "단계",
      action: "다음 단계",
    },
    /** @param {number} n */
    total: (n) => `처리 건 ${n}건`,
    /** @param {number} n */
    count: (n) => `${n}건`,
    pager: "쪽 넘김",
    prev: "이전",
    next: "다음",
    /** @param {number} a @param {number} b @param {number} n */
    range: (a, b, n) => `${n}건 중 ${a} – ${b}`,
    unit: "원",
    /** @param {number} n */
    mismatchBand: (n) => `입금이 맞지 않는 건 ${n}건`,
    toDeposits: "입금 대조 보기",
    waitDeposit: "입금을 기다립니다",
    noRecon: "—",
    empty: "처리 중인 교환 · 환불이 없습니다.",
    emptyStage: "이 단계의 처리 건이 없습니다.",
    loadFailed: "처리 건을 불러오지 못했습니다.",
    retry: "다시 시도",
    back: "처리 목록으로",
    reject: "거절",
    rejectTitle: "이 처리 건을 거절합니다",
    rejectBody: "거절하면 되돌릴 수 없습니다.",
    rejectConfirm: "거절",
    cancel: "취소",
    moving: "바꾸는 중",
    moveFailed: "단계를 바꾸지 못했습니다.",
    steps: "처리 단계",
    reason: "까닭",
    pickup: "수거",
    pickupStatus: {
      before: "수거 전",
      waiting: "수거 기다림",
      done: "수거 완료",
    },
    mockPickup: "모의 수거",
    items: "품목",
    amounts: "금액",
    orderAmount: "주문 금액",
    amountDue: "받을 금액",
    recon: "입금 대조",
    reconNone: "받을 금액이 없어 입금 대조가 없습니다.",
    reconWaiting: "아직 짝이 되는 입금이 없습니다.",
    manual: "손으로 이음",
    /** @param {string} depositor @param {string} at */
    depositLine: (depositor, at) => `입금자 ${depositor} · ${at}`,
    history: "처리 기록",
    /** @param {string} agent @param {string} kind @param {string} reason */
    hReceived: (agent, kind, reason) =>
      `${agent} 님이 처리 건을 접수했습니다 — ${kind} · ${reason}`,
    /** @param {string} agent @param {string} stage */
    hStage: (agent, stage) =>
      `${agent} 님이 단계를 「${stage}」${toParticle(stage)} 바꿨습니다`,
    /** @param {string} agent @param {string} amount */
    hLink: (agent, amount) => `${agent} 님이 입금 ${amount}을 이었습니다`,
    hAuto: "모의 은행 입금을 맞춰 이었습니다",
    customer: "손님",
    channel: "채널",
    address: "배송 주소",
    order: "원주문",
    toConversation: "원래 대화 보기",
    detailFailed: "처리 건을 불러오지 못했습니다.",
    // SC-4.2
    depositsTitle: "입금 대조",
    depositsMock: "모의 입금 내역",
    resultTabs: "대조 결과",
    /** 요약 칸 @param {number} n @param {string} amount */
    summary: (n, amount) => `${n}건 · ${amount}`,
    dcol: {
      deposit: "입금",
      case: "짝 처리 건",
      result: "결과",
      action: "동작",
    },
    /** 입금 칸 @param {string} depositor @param {string} at */
    depositCell: (depositor, at) => `${depositor} · ${at}`,
    /** 짝 칸 둘째 줄 @param {string} kind @param {string} amount @param {string} customer */
    caseCell: (kind, amount, customer) =>
      `${kind} · 받을 금액 ${amount} · ${customer}`,
    depositor: "입금자",
    depositedAt: "입금 시각",
    none: "—",
    link: "잇기",
    find: "찾아 잇기",
    drawerTitle: "손으로 잇기",
    chosenDeposit: "고른 입금",
    chosenCase: "고른 처리 건",
    candidatesCase: "이을 처리 건",
    candidatesDeposit: "이을 입금",
    noCandidate: "이을 수 있는 후보가 없습니다.",
    diff: "남는 차액",
    linking: "잇는 중",
    linked: "이어 붙였습니다.",
    linkFailed: "잇지 못했습니다.",
    depositsEmpty: "대조할 입금이 없습니다.",
    depositsEmptyResult: "이 결과의 줄이 없습니다.",
    depositsFailed: "입금 대조를 불러오지 못했습니다.",
    // SC-4.3
    card: "처리 건",
    cardEmpty: "이 대화의 처리 건이 없습니다.",
    open: "교환 · 환불 접수",
    formTitle: "교환 · 환불 접수",
    formKind: "종류",
    formOrder: "주문 번호",
    formReason: "까닭",
    formAmount: "받을 금액",
    formAmountHint: "교환 차액 · 반품 배송비 — 0원이면 입금 대조가 없습니다",
    formReasonHint: "1 – 500자",
    submit: "접수",
    submitting: "접수하는 중",
    created: "접수했습니다.",
    createFailed: "접수하지 못했습니다.",
    openExists: "이미 처리 중인 건이 있습니다",
    /** @param {string} no */
    openLink: (no) => `${no} 보기`,
    badOrder: "주문 번호는 영문 · 숫자 · -로 32자까지입니다",
    badReason: "까닭은 1 – 500자입니다",
    badAmount: "받을 금액은 0 – 10,000,000원 정수입니다",
    notFound: "찾을 수 없습니다",
  },
  /** SC-3.5 웹훅 충돌 표시 · SH-1 사고 띠 · SC-2 확인 필요 요약(순서 B8 · 시안 C 「확인 필요 띠」 · 「웹훅 기록」 · 「줄 확인 필요」 · 「사고 띠」 · 「확인 필요 요약」) */
  webhook: {
    needsReview: "확인 필요",
    /** 목록 위 요약(README N61) @param {number} n */
    reviewSummary: (n) => `확인이 필요한 문의 ${n}건`,
    /** 셸 띠 — 풀리지 않은 충돌이 있을 때만(README N60) */
    incident: "모의 채널에서 사고를 일으킨 문의가 있습니다.",
    incidentOpen: "문의 보기",
    reviewTitle: "같은 버전에 다른 상태가 왔습니다 — 확인이 필요합니다",
    /** @param {string} now @param {string} incoming @param {number} version @param {string} at */
    reviewDetail: (now, incoming, version, at) =>
      `지금 상태 「${now}」 · 들어온 상태 「${incoming}」 · 버전 ${version} · ${at} 받음 — 어느 쪽도 고르지 않았습니다.`,
    /** 이 데모의 웹훅은 모두 모의 발신기가 보냄(api.md 「웹훅 받기」) */
    mockIncident: "모의 채널 사고",
    resolvedTitle: "같은 문의에 더 높은 버전이 반영되어 풀렸습니다",
    /** @param {string} now @param {number | null} version @param {string | null} at */
    resolvedDetail: (now, version, at) =>
      version !== null && at !== null
        ? `지금 상태 「${now}」 · 버전 ${version} · ${at} 반영`
        : `지금 상태 「${now}」`,
    /** 메시지 흐름 끝 접힌 칸(README N61) @param {number} n */
    log: (n) => `웹훅 기록 · ${n}`,
    /** @param {number} v */
    version: (v) => `버전 ${v}`,
    /** 웹훅 결과 글(screens.md SC-3.5 · SC-7) */
    result: {
      applied: "받음",
      stale: "기록만(버전 낮음)",
      same: "버림(같은 상태)",
      conflict: "충돌",
      not_allowed: "기록만(전이 표 밖)",
      duplicate: "같은 이벤트 다시",
    },
  },
  /** SC-7 모의 채널 보내기(순서 B8 · 시안 C 「SC-7/쪽 머리」 · 「데모 안내 띠」 · 「채널」 · 「시나리오」 · 「문의 고르기」 · 「보내기 줄」 · 「보낸 결과」) */
  mockChannel: {
    nav: "모의 채널",
    title: "모의 채널 보내기",
    lead: "모의 채널 문의와 웹훅 사고를 일으켜 인박스가 어떻게 받는지 봅니다.",
    demoTitle: "모의 채널 — 서명은 서버가 만듭니다.",
    demoHint:
      "비밀 값은 브라우저로 오지 않습니다. 서명 틀림 · 칸 빠짐 · 오래된 시각은 서버 시험이 다룹니다.",
    channel: "채널",
    channels: {
      store: { t: "모의 스토어", d: "마켓 문의" },
      email: { t: "이메일", d: "받은 메일" },
    },
    scenario: "시나리오",
    scenarios: {
      new: { t: "새 문의", d: "새 문의 이벤트 한 건을 보냅니다." },
      advance: {
        t: "상태 바꾸기",
        d: "고른 문의의 다음 버전 상태를 보냅니다.",
      },
      replay: {
        t: "같은 이벤트 다시",
        d: "앞서 보낸 이벤트를 같은 ID로 한 번 더 보냅니다.",
      },
      stale: { t: "버전 거꾸로", d: "앞 버전 이벤트를 뒤늦게 보냅니다." },
      conflict: {
        t: "같은 버전 다른 상태",
        d: "이미 받은 버전에 다른 상태를 실어 보냅니다.",
      },
      not_allowed: {
        t: "전이 표 밖",
        d: "전이 표에 없는 상태 바꾸기를 보냅니다.",
      },
    },
    /** 시나리오 설명 뒤 기대 결과(api.md — 상담원이 상태를 바꾸지 않았을 때) @param {string} d @param {string} r */
    expect: (d, r) => `${d} 기대 결과: ${r}`,
    expectNote: "기대 결과는 상담원이 상태를 바꾸지 않았을 때의 것입니다.",
    /** 보낼 수 없는 시나리오의 까닭(E58) */
    reasons: {
      version_one: "버전 1이라 거꾸로 보낼 버전이 없습니다.",
      not_done: "완료된 문의만 전이 표 밖을 만들 수 있습니다.",
      none: "먼저 새 문의를 보내 주십시오.",
    },
    inquiry: "보낼 문의",
    inquiryHint: "새 문의 말고는 이미 보낸 문의를 고릅니다.",
    inquiryNew: "새 문의는 문의를 고르지 않습니다.",
    noInquiry: "보낼 문의가 없습니다",
    loading: "불러오는 중",
    /** @param {string} id @param {string} who @param {string} subject @param {number} version @param {string} status */
    inquiryOption: (id, who, subject, version, status) =>
      `${id} · ${who} · ${subject} · 버전 ${version} · ${status}`,
    reload: "다시 불러오기",
    loadFailed: "불러오지 못했습니다.",
    send: "보내기",
    sending: "보내는 중",
    /** @param {string} channel */
    sendHint: (channel) => `${channel} → 웹훅 주소 · 서명은 서버가 붙입니다`,
    limited: "잠시 뒤 다시 보내 주십시오.",
    failed: "보내지 못했습니다.",
    result: "보낸 결과",
    /** @param {string} at @param {string} scenario */
    resultSub: (at, scenario) => `${at} · ${scenario}`,
    resultKey: "결과",
    eventKey: "이벤트",
    versionKey: "버전",
    statusKey: "상태",
    inquiryKey: "문의",
    /** 같은 이벤트 다시(README N59) @param {string} first */
    replayOf: (first) => `처음 응답 그대로: ${first}`,
    open: "문의 열기",
    /** 기대와 다른 결과(README N58) */
    differs: "상담원이 바꾼 상태와 견주었습니다.",
  },
  /** SC-3.1 답변 후보 판(순서 B6 · 시안 C 「답변 후보 받기」 · 「후보 판 머리」 · 「후보 셋」 · 「후보 보냄 표시」) */
  suggest: {
    get: "답변 후보 받기",
    getting: "후보를 만드는 중",
    title: "답변 후보",
    close: "후보 닫기",
    mock: "모의 응답",
    live: "실제 모드",
    use: "답장 칸에 넣기",
    approaches: {
      direct: "바로 답",
      empathy: "공감 먼저",
      clarify: "확인 질문",
    },
    partial: "후보 일부를 만들지 못했습니다.",
    failed: "후보를 만들지 못했습니다.",
    reasons: {
      ai_unavailable:
        "답변 후보를 만들 수 없습니다(설정). 실제 모드의 키를 확인해 주십시오.",
      ai_timeout: "시간 안에 만들지 못했습니다.",
      ai_failed: "모델에서 오류가 났습니다. 모의 후보로 바꾸지 않았습니다.",
    },
    retry: "다시",
    rateLimited: "잠시 뒤 다시 받아 주십시오.",
    replaceTitle: "쓰던 글을 후보로 바꿀까요?",
    replaceHint: "지금 답장 칸의 글은 지워집니다.",
    replace: "바꾸기",
    keep: "그대로 두기",
    /** 보낸 상담원 글 아래(상담원만 봄) */
    sentEdited: "답변 후보를 고쳐 보냄 · 상담원만 봅니다",
    sentAsIs: "답변 후보 그대로 보냄 · 상담원만 봅니다",
  },
  /**
   * 모의 답변 후보(서버 — 공개 배포 · 시험 · README N40). 최근 손님 글의 낱말로 주제를 고르고 세 접근 견본에 손님 표시 · 주문을 채운다
   * {customer} = 손님 표시 · {order} = 「주문 OD-…」 또는 「주문」
   */
  // 모의 자동 분류 낱말(순서 B12 · 결정 D-049 P4) — 차례가 곧 우선순위 · 제목을 먼저 보고 맞는 것이 없으면 첫 글 · 맞는 것이 없으면 기타
  //   영문 낱말(AS)은 앞뒤가 영문자가 아닐 때만 · 대소문자 가리지 않음(server/ai/tag.js)
  mockTag: [
    { key: "cancel", words: ["취소"] },
    { key: "exchange", words: ["교환", "다른 사이즈로", "다른 색으로"] },
    { key: "return", words: ["반품", "돌려보내", "수거"] },
    { key: "refund", words: ["환불"] },
    {
      key: "repair",
      words: ["AS", "A/S", "수리", "고장", "흔들", "소음", "삐걱"],
    },
    {
      key: "order_change",
      words: ["배송지", "주소", "옵션", "수량", "변경"],
    },
    { key: "shipping", words: ["배송", "택배", "송장", "출고", "도착"] },
    {
      key: "payment",
      words: ["결제", "입금", "영수증", "계좌", "카드", "세금계산서", "적립금"],
    },
    {
      key: "product",
      words: [
        "재고",
        "사이즈",
        "색상",
        "색을",
        "소재",
        "입고",
        "사용법",
        "설명서",
        "따로 살",
        "맞춤",
        "길이",
      ],
    },
  ],
  mockSuggest: {
    /** 앞에서부터 처음 맞는 주제(없으면 other) */
    topics: [
      { key: "exchange", words: ["교환", "사이즈", "치수", "색상"] },
      { key: "refund", words: ["반품", "환불", "취소"] },
      {
        key: "delivery",
        words: ["배송", "도착", "택배", "송장", "출고", "받지"],
      },
      { key: "change", words: ["변경", "주소", "옵션", "수정"] },
    ],
    /** @param {string} no */
    orderKnown: (no) => `주문 ${no}`,
    orderUnknown: "주문",
    replies: {
      delivery: {
        direct:
          "{customer} 님, {order} 건의 배송 상황을 확인했습니다. 지금 모의 택배사에서 이동 중이며 내일까지 도착할 예정입니다. 송장 번호는 주문 내역에서 확인하실 수 있습니다.",
        empathy:
          "{customer} 님, 기다리시게 해 드려 정말 죄송합니다. {order} 건이 늦어진 까닭을 바로 확인하고 있습니다. 확인되는 대로 오늘 안에 다시 알려 드리겠습니다.",
        clarify:
          "{customer} 님, 배송 상황을 정확히 확인하려고 합니다. 받으실 주소와 주문하신 날짜를 알려 주시겠습니까? 주문 번호가 있으시면 함께 적어 주십시오.",
      },
      exchange: {
        direct:
          "{customer} 님, {order} 건은 교환이 가능합니다. 상품을 받으신 날부터 7일 안에 교환 신청을 해 주시면 회수 기사가 방문합니다. 교환 배송비는 상품 문제일 때 저희가 부담합니다.",
        empathy:
          "{customer} 님, 받으신 상품이 기대와 달라 불편하셨을 것 같습니다. 죄송합니다. {order} 건 교환을 바로 도와 드리겠습니다.",
        clarify:
          "{customer} 님, 교환을 도와 드리겠습니다. 어떤 사이즈나 색상으로 바꾸기를 원하시는지, 상품을 이미 받으셨는지 알려 주시겠습니까?",
      },
      refund: {
        direct:
          "{customer} 님, {order} 건의 반품 · 환불을 접수할 수 있습니다. 상품이 회수되면 확인 뒤 3영업일 안에 결제하신 수단으로 환불됩니다.",
        empathy:
          "{customer} 님, 이용에 불편을 드려 죄송합니다. {order} 건 환불을 빠르게 처리하도록 바로 확인하겠습니다.",
        clarify:
          "{customer} 님, 환불을 도와 드리겠습니다. 상품을 이미 받으셨는지, 전체 반품인지 일부 반품인지 알려 주시겠습니까?",
      },
      change: {
        direct:
          "{customer} 님, {order} 건은 아직 출고 전이라 바꾸실 수 있습니다. 바꾸실 내용을 알려 주시면 바로 반영하겠습니다.",
        empathy:
          "{customer} 님, 번거롭게 해 드려 죄송합니다. {order} 건 변경을 바로 도와 드리겠습니다.",
        clarify:
          "{customer} 님, 주소와 옵션 가운데 어떤 것을 어떻게 바꾸시려는지 알려 주시겠습니까? 출고 전인지 함께 확인하겠습니다.",
      },
      other: {
        direct:
          "{customer} 님, 문의해 주셔서 감사합니다. 남겨 주신 내용을 확인했고 담당 상담원이 이어서 도와 드리겠습니다.",
        empathy:
          "{customer} 님, 불편을 드려 죄송합니다. 말씀하신 내용을 꼼꼼히 확인하고 바로 답을 드리겠습니다.",
        clarify:
          "{customer} 님, 정확히 도와 드리려고 합니다. 문의하신 상품과 주문 번호, 원하시는 처리를 알려 주시겠습니까?",
      },
    },
  },
  server: {
    /** 뜰 때 채우는 동안(503 · Retry-After) — 결정 D-008 */
    notReady: "서버를 준비하고 있습니다. 잠시 뒤 다시 시도해 주십시오.",
    notFound: "찾는 주소가 없습니다.",
    /** 자바스크립트가 꺼진 브라우저 — 로그인 · 인박스 · 위젯 · 쇼핑몰 쪽 맨 위(T-207) */
    noScript:
      "이 화면은 자바스크립트를 켜야 보입니다. 브라우저 설정에서 자바스크립트를 켠 뒤 다시 불러와 주십시오.",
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
    ai_unavailable: "답변 후보를 만들 수 없습니다(설정).",
    ai_timeout: "시간 안에 만들지 못했습니다.",
    ai_failed: "후보를 만들지 못했습니다.",
    invalid_suggestion: "고른 답변 후보를 찾지 못해 보내지 않았습니다.",
    duplicate: "같은 이름의 라벨이 있습니다.",
    limit: "라벨 한도를 넘어 바꾸지 않았습니다.",
    // 다른 탭에서 다른 계정으로 다시 로그인(exceptions.md E17 · T-206) — 화면은 쪽을 새로 읽어 이 글을 보이지 않음
    session_changed: "다른 곳에서 다시 로그인해 화면을 새로 읽습니다.",
    // 웹훅 받기 · 모의 발신기(B8 · exceptions.md E50 – E58 · E67)
    signature_invalid: "서명이 맞지 않아 받지 않았습니다.",
    timestamp_out_of_range: "보낸 시각이 허용 범위를 벗어나 받지 않았습니다.",
    invalid_payload: "웹훅 내용의 형식이 맞지 않습니다.",
    payload_too_large: "웹훅 내용이 너무 큽니다.",
    scenario_not_applicable: "이 문의에는 이 시나리오를 보낼 수 없습니다.",
    mock_send_failed: "서버에 닿지 못해 보내지 못했습니다.",
    // 주문 연결(B11 · exceptions.md E90) — 화면은 스토어 대화에 연결 칸을 두지 않아 보통 나지 않음
    store_order: "스토어 문의의 주문은 스토어가 보낸 주문 번호로만 연결됩니다.",
    // 처리 건 · 입금 대조(B13 · exceptions.md E71 – E75 · E91 · E92)
    stage_not_allowed: "지금 단계에서 옮길 수 없는 단계입니다.",
    version_conflict: "다른 곳에서 바뀐 단계를 보여 드립니다.",
    deposit_required: "입금이 맞아야 끝으로 옮길 수 있습니다.",
    open_case_exists: "이미 처리 중인 건이 있습니다.",
    already_linked: "이미 이어진 입금입니다.",
  },
}

/** 준비 중 응답 본문(글) — 표시 자리 「지원자 개인 데모」를 함께 */
export const notReadyText = () => `${COPY.demo.badge} — ${COPY.server.notReady}`
