// 재현 기록의 원문 사고 여섯(순서 B9 · 결정 D-044 · 계획 판정 표 P1 – P17 · S1 – S4 · docs/repro-log.md R-101 – R-106)
// 사고마다 막는 장치를 하나씩 걷어낸 옛 꼴 갈래(scripts/repro/patches/<갈래>.patch)와 그 갈래에서 빨강이어야 할 시험,
// 갈래를 얹은 옛 꼴에서 돌릴 장면(scripts/repro/scenes/<사고>.mjs)
// 패치를 다시 만들 때: 레포 밖 worktree를 지금 코드로 맞춘 뒤 그 장치를 걷어내고 `git diff -U2 > scripts/repro/patches/<갈래>.patch`

/** @type {Record<string, import("./reproduce.mjs").Incident>} */
export const INCIDENTS = {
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
