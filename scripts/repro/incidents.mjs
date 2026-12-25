// 재현 기록의 원문 사고 여섯(순서 B9 · 결정 D-044 · 계획 판정 표 P1 – P17 · S1 – S4 · docs/repro-log.md R-101 – R-106)
// 사고마다 막는 장치를 하나씩 걷어낸 옛 꼴 갈래(scripts/repro/patches/<갈래>.patch)와 그 갈래에서 빨강이어야 할 시험,
// 갈래를 얹은 옛 꼴에서 돌릴 장면(scripts/repro/scenes/<사고>.mjs)
// 패치를 다시 만들 때: 레포 밖 worktree를 지금 코드로 맞춘 뒤 그 장치를 걷어내고 `git diff -U1 > scripts/repro/patches/<갈래>.patch`(맥락 1줄 — 갈래끼리 차례로 얹어도 붙게 · 결정 D-044)

/** @type {Record<string, import("./reproduce.mjs").Incident>} */
export const INCIDENTS = {
  delay: {
    id: "R-101",
    title: "새 메시지 반영 지연",
    oldForm:
      "머리글을 본문까지 미룸 · 한 읽기 트랜잭션 뒤에 구독 · 크기가 바뀌어도 맨 아래로 돌아가지 않음 · 조용히 멈춘 연결을 알아채지 못함 — 서버에는 글이 있는데 화면에 늦게 · 안 보임",
    variants: [
      {
        key: "delay-headers",
        device:
          "머리글을 바로 내보냄(stream.js res.flushHeaders — 보낼 저장분이 없는 다시 붙기도 바로 열림)",
        oldForm:
          "머리글을 본문을 처음 쓸 때까지 미룸 — 저장분이 없는 다시 붙기는 첫 핑(10초)까지 연결이 열리지 않음",
        kind: "real",
        fixedIn: "983f4c3",
        tests: [
          { file: "test/server/stream.test.mjs", grep: "T-61 Last-Event-ID" },
          { file: "test/e2e/widget.test.mjs", grep: "T-110" },
        ],
      },
      {
        key: "delay-subscribe",
        device:
          "구독 먼저 → 한 읽기 트랜잭션 → 모아 둔 것 중 넘긴 순번보다 큰 것(stream.js ① – ④)",
        oldForm:
          "읽기 트랜잭션 뒤에야 듣기 시작 — 읽는 동안 커밋된 글을 놓쳐 다음 다시 붙기까지 안 보임",
        kind: "common",
        tests: [
          { file: "test/server/stream.test.mjs", grep: "T-66" },
          { file: "test/e2e/widget.test.mjs", grep: "T-110" },
        ],
      },
      {
        key: "delay-pin",
        device:
          "맨 아래 붙음 — 붙어 있는 동안 메시지 줄 · 칸 크기가 바뀌면 다시 맨 아래(inbox.js pinWatch ResizeObserver · updatePin)",
        oldForm:
          "크기가 바뀌어도 맨 아래로 돌아가지 않고 새 글은 지금 맨 아래인지로만 따라감 — 늦게 자란 크기가 밀어내면 다음 글을 「위를 보는 중」으로 셈",
        kind: "real",
        fixedIn: "3d7eceb",
        tests: [
          { file: "test/e2e/inbox-live.test.mjs", grep: "SC-3" },
          { file: "test/e2e/widget.test.mjs", grep: "T-110" },
        ],
      },
      {
        key: "delay-watchdog",
        device:
          "25초 동안 아무것도 안 오면(핑 포함) 끊김으로 보고 다시 붙음(inbox.js · widget.js watch — README N33 · E46)",
        oldForm:
          "감시 없음 — 연결이 열린 채 멈추면 알아채지 못해 새 글이 오지 않음",
        kind: "common",
        tests: [
          { file: "test/e2e/inbox-live.test.mjs", grep: "T-115 E46 조용함" },
          { file: "test/e2e/widget.test.mjs", grep: "T-115 E46 조용함|T-110" },
        ],
      },
    ],
  },
  disconnect: {
    id: "R-102",
    title: "연결 끊김",
    oldForm:
      "끊긴 뒤 다시 붙지 않음 · 다시 붙어도 마지막 이벤트 ID를 싣지 않음 · 무효한 ID에 서버가 오류로 끊음 — 띠만 남고 끊긴 동안 글이 안 옴 · 스냅샷으로 통째로 다시 그림 · 같은 ID로 되풀이",
    variants: [
      {
        key: "drop-lastid",
        device:
          "다시 붙을 때 마지막 이벤트 ID를 Last-Event-ID로 실음(widget.js connect — 서버는 그 다음부터 저장분으로 이어 줌)",
        oldForm:
          "마지막 ID를 싣지 않음 — 서버가 처음 붙기로 보고 스냅샷부터(끊길 때마다 통째로 다시 그림)",
        kind: "common",
        tests: [{ file: "test/e2e/widget.test.mjs", grep: "T-78 T-61|T-111" }],
      },
      {
        key: "drop-invalid",
        device:
          "무효한 이벤트 ID(꼴이 틀림 · 다른 세대 · 마지막보다 큼 · 지운 범위 · 보존 기간 지남)는 스냅샷으로(stream.js checkEventId → 스냅샷 — E44)",
        oldForm:
          "무효한 ID에 오류로 끊음 — 받는 쪽은 같은 ID로 다시 붙어 되풀이(돌아오지 못함)",
        kind: "common",
        tests: [
          {
            file: "test/server/stream.test.mjs",
            grep: "T-63|T-64|T-71|T-73",
          },
          { file: "test/e2e/widget.test.mjs", grep: "T-111" },
        ],
      },
      {
        key: "drop-retry",
        device:
          "끊기면 늘려 가는 간격으로 다시 붙음(widget.js ended → retryDelay — README N33)",
        oldForm: "끊긴 뒤 다시 붙지 않음 — 「다시 연결하는 중」 띠만 남음",
        kind: "common",
        tests: [
          { file: "test/e2e/widget.test.mjs", grep: "T-141 SC-8.2|T-111" },
        ],
      },
    ],
  },
  duplicate: {
    id: "R-103",
    title: "중복 표시",
    oldForm:
      "화면이 같은 이벤트 · 같은 메시지를 거르지 않고 · 서버가 다시 붙는 사이에 모아 둔 것을 순번으로 거르지 않고 · 같은 clientId를 새 메시지로 — 같은 글이 화면에 둘",
    variants: [
      {
        key: "dup-inbox-seq",
        device:
          "인박스가 마지막 순번 이하 · 다른 세대 이벤트를 버림(inbox.js onEvent isNewer — E48)",
        oldForm: "받은 이벤트를 순번으로 거르지 않고 모두 그림",
        kind: "common",
        tests: [
          { file: "test/e2e/inbox-live.test.mjs", grep: "T-62 T-64|T-112" },
        ],
      },
      {
        key: "dup-inbox-id",
        device:
          "인박스가 이미 든 메시지 ID를 한 번 더 거름(inbox.js — 내가 보낸 답의 응답으로 그린 뒤 같은 메시지의 이벤트가 옴)",
        oldForm: "보낸 응답으로 그린 답장을 이벤트가 오면 또 그림",
        kind: "common",
        tests: [{ file: "test/e2e/inbox-live.test.mjs", grep: "T-112" }],
      },
      {
        key: "dup-widget",
        device:
          "위젯이 마지막 순번 이하 이벤트를 버림(widget.js isNewer) · 본 메시지 ID를 거름(state.seen)",
        oldForm: "위젯이 이벤트를 순번 · 메시지 ID로 거르지 않음",
        kind: "common",
        tests: [{ file: "test/e2e/widget.test.mjs", grep: "T-62 T-64|T-112" }],
      },
      {
        key: "dup-replay",
        device:
          "서버가 읽기 · 보내기가 끝난 뒤 모아 둔 것 중 넘긴 순번보다 큰 것만 보냄(stream.js ④ e.seq > last)",
        oldForm:
          "모아 둔 것을 모두 보냄 — 구독한 뒤 · 읽기 전에 쓴 글이 스냅샷 · 저장분과 실시간으로 두 번",
        kind: "common",
        tests: [{ file: "test/server/stream.test.mjs", grep: "T-112" }],
      },
      {
        key: "dup-client",
        device:
          "같은 clientId면 처음 메시지를 그대로 돌려줌(inbox.js · widget.js — 고유 색인 message_client)",
        oldForm:
          "응답을 못 받아 다시 보낸 같은 글을 새 메시지로 · 색인이 고유가 아님",
        kind: "common",
        tests: [
          { file: "test/server/inbox.test.mjs", grep: "T-22 답장" },
          { file: "test/server/widget.test.mjs", grep: "T-22 위젯 글" },
          { file: "test/e2e/inbox-live.test.mjs", grep: "T-112" },
        ],
      },
    ],
  },
  cursor: {
    id: "R-104",
    title: "답장 칸에 커서가 있으면 새 글이 안 보임",
    oldForm:
      "새 글마다 답장 칸을 다시 그림 · 그것을 피하려고 답장 칸에 초점이 있으면 그리기를 미룸 · 말풍선이 열린 동안에도 머리를 다시 그림",
    variants: [
      {
        key: "cursor-redraw",
        device:
          "답장 칸은 대화를 열 때 한 번(inbox.js drawConversation → replyBox) · 새 글은 목록 · 메시지 줄만 그림",
        oldForm:
          "새 글이 올 때마다 답장 칸을 새로 그림(쓰던 글은 되살리지만 노드 · 커서 · 초점은 새것)",
        kind: "common",
        tests: [{ file: "test/e2e/inbox-live.test.mjs", grep: "T-113" }],
      },
      {
        key: "cursor-defer",
        device:
          "새 글은 답장 칸의 초점과 상관없이 바로 그림 · 줄 옮김은 moveBefore(초점이 남음)",
        oldForm:
          "답장 칸에 초점이 있으면 커서를 지키려고 새 글 그리기를 미룸(초점이 빠질 때 그림)",
        kind: "common",
        tests: [{ file: "test/e2e/inbox-live.test.mjs", grep: "T-113" }],
      },
      {
        key: "head-redraw",
        device:
          "말풍선이 열린 동안 머리 다시 그리기를 닫힌 뒤로 미룸(inbox.js drawHead · README N44)",
        oldForm:
          "말풍선이 열린 동안에도 상태 · 라벨 이벤트가 오면 머리를 통째로 다시 그림 — 쓰는 중인 메뉴가 닫히고 초점이 옮겨 감",
        kind: "real",
        fixedIn: "d242650",
        tests: [
          { file: "test/e2e/inbox.test.mjs", grep: "T-142 키보드" },
          {
            file: "test/e2e/inbox-labels.test.mjs",
            grep: "T-87 말풍선이 열린 동안|T-142 키보드",
          },
        ],
      },
    ],
  },
  webhook: {
    id: "R-105",
    title: "웹훅 중복",
    oldForm:
      "같은 이벤트를 찾지 않고 · 찾기와 넣기가 두 트랜잭션 · 커밋 전에 응답 — 같은 이벤트가 다시 · 함께 오면 문의 · 손님 글이 둘",
    variants: [
      {
        key: "webhook-find",
        device:
          "한 쓰기 트랜잭션 안 같은 이벤트 찾기(W01 — webhook.js receiveWebhook) · 이벤트 기록 기본 키(tenant_id · channel · event_id)",
        oldForm: "같은 이벤트 ID를 찾지 않고 판정부터 · 기록 표에 기본 키 없음",
        kind: "common",
        tests: [
          { file: "test/server/webhook.test.mjs", grep: "T-91 C-026|T-114" },
        ],
      },
      {
        key: "webhook-tx",
        device:
          "찾기 · 판정 · 기록이 한 쓰기 트랜잭션(BEGIN IMMEDIATE — db.js transaction) · 문의 고유 색인(conversation_external)",
        oldForm:
          "찾기 · 판정을 한 트랜잭션에서 하고 기다린 뒤 넣기를 다른 트랜잭션에서 · 문의 색인이 고유가 아님",
        kind: "common",
        tests: [
          { file: "test/server/webhook.test.mjs", grep: "T-91 E59|T-114" },
        ],
      },
      {
        key: "webhook-respond",
        device: "응답은 커밋 뒤(webhook.js — receiveWebhook이 끝난 뒤 보냄)",
        oldForm:
          "판정이 나면 커밋 전에 200을 보냄 — 반영이 실패해도 채널은 「받음」으로 알고 다시 보내지 않음",
        kind: "common",
        tests: [
          { file: "test/server/webhook.test.mjs", grep: "T-99|T-100|T-114" },
        ],
      },
    ],
  },
  sleep: {
    id: "R-106",
    title: "서버가 잠듦",
    oldForm:
      "세대가 바뀐 스냅샷을 지금 화면에 덧붙임 · 조용히 멈춘 연결을 알아채지 못함 · 깨어나는 동안의 준비 중(503)에 다시 붙지 않음 — 잠든 뒤 멈춰 있음 · 옛 세대 줄이 남음",
    variants: [
      {
        key: "sleep-append",
        device:
          "스냅샷은 서버 상태를 통째로 바꿈 — 세대가 바뀌면 옛 세대 대화가 남지 않음(inbox.js onSnapshot · E45)",
        oldForm:
          "세대가 바뀐 스냅샷도 지금 화면에 덧붙임 — 옛 세대 대화 · 고른 대화가 남음(깨어난 뒤 세션이 사라져 다시 로그인하는 이 레포에서는 꾸민 스트림으로만 보임)",
        kind: "common",
        tests: [{ file: "test/e2e/inbox-live.test.mjs", grep: "T-62 T-64" }],
      },
      {
        key: "delay-watchdog",
        device:
          "25초 동안 아무것도 안 오면 끊김으로 보고 다시 붙음 — 다시 붙는 요청이 잠든 서버를 깨움(R-101 갈래와 같은 패치 · E46 · E81)",
        oldForm:
          "감시 없음 — 연결이 열린 채 서버가 멈추면(조용함 꼴) 끊긴 줄 몰라 깨우지도 않음",
        kind: "common",
        tests: [
          { file: "test/e2e/inbox-live.test.mjs", grep: "T-115 E46 조용함" },
          { file: "test/e2e/widget.test.mjs", grep: "T-115 E46 조용함" },
        ],
      },
      {
        key: "sleep-503",
        device:
          "준비 중(503)이면 Retry-After 뒤 다시 붙음(inbox.js closedFailure · widget.js serverNotReady — D-008 · E80)",
        oldForm:
          "준비 중(503)을 받으면 다시 붙지 않음 — 깨어나는 동안의 응답에 멈춤",
        kind: "common",
        tests: [
          { file: "test/e2e/inbox-live.test.mjs", grep: "T-70" },
          { file: "test/e2e/widget.test.mjs", grep: "T-49 T-141 준비 중" },
        ],
      },
    ],
  },
}
