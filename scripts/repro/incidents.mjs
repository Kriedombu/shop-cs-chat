// 재현 기록의 원문 사고 여섯(순서 B9 · 결정 D-044 · 계획 판정 표 P1 – P17 · S1 – S4 · docs/repro-log.md R-101 – R-106)
// 사고마다 막는 장치를 하나씩 걷어낸 옛 꼴 갈래(scripts/repro/patches/<갈래>.patch)와 그 갈래에서 빨강이어야 할 시험,
// 갈래를 얹은 옛 꼴에서 돌릴 장면(scripts/repro/scenes/<사고>.mjs)
// 패치를 다시 만들 때: 레포 밖 worktree를 지금 코드로 맞춘 뒤 그 장치를 걷어내고 `git diff -U1 > scripts/repro/patches/<갈래>.patch`(맥락 1줄 — 갈래끼리 차례로 얹어도 붙게 · 결정 D-044)

/** @type {Record<string, import("./reproduce.mjs").Incident>} */
export const INCIDENTS = {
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
}
