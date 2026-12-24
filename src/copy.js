// 화면 글은 모두 이 파일 한 곳에 둔다(장부 C-039 · 공통 디자인 규칙 10) — 합니다체.
// `pnpm copy:check`가 이 파일 밖의 한글 화면 글과 해요체 · 반말 끝맺음을 막는다(scripts/copy-check.mjs)
// 인박스 · 위젯 · 가상 쇼핑몰이 함께 쓴다. 서버 로그 · 오류 메시지(개발자가 읽는 글)는 화면 글이 아니라 여기 두지 않는다

export const COPY = {
  demo: {
    /** 「지원자 개인 데모」 표시 — 완료 기준. 화면 껍데기(SH-1 · SC-8 · SC-9 · SC-10)가 생기면 그 자리에 그린다 */
    badge: "지원자 개인 데모",
  },
  tenants: {
    a: "고객사 A",
    b: "고객사 B",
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
