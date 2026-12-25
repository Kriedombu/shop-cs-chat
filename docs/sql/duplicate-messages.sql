-- 중복 메시지(원문 9번 · T-116 · README N64)
-- 쿼리마다 머리 둘: 「-- name:」 이름 · 「-- expect:」 none(0줄이어야 함) 또는 list(줄을 보여 주고 시험이 보낸 것과 견줌)
-- 돌리는 곳: 사람 실행기 `pnpm sql:cases`와 서버 시험 `test/server/sql-cases.test.mjs`가 이 파일을 그대로 읽는다

-- name: same-body-2s
-- expect: none
-- 같은 대화 · 같은 작성자 · 같은 글이 2초 안에 두 번 — 다시 보내기 · 다시 붙기 · 웹훅 재전송이 글을 겹쳐 넣었을 때
-- 한계: 손님이 일부러 같은 글을 두 번 쓴 것과 가리지 못함(시험 자료는 같은 글을 일부러 두 번 보내지 않음)
SELECT a.conversation_id, a.id AS first_id, b.id AS second_id, a.author, a.body
FROM message a
JOIN message b
  ON a.conversation_id = b.conversation_id
 AND a.author = b.author
 AND a.body = b.body
 AND a.id < b.id
 AND abs(julianday(a.created_at) - julianday(b.created_at)) * 86400 < 2
ORDER BY a.conversation_id;

-- name: webhook-event-messages
-- expect: none
-- 웹훅 이벤트 하나가 손님 글을 둘 이상 넣었거나, 반영(applied)이 아닌 이벤트(같은 버전 · 낮은 버전 · 충돌 · 전이 표 밖)가 글을 넣었음
-- 웹훅이 넣는 손님 글은 그 이벤트를 받은 시각(received_at)을 그대로 created_at으로 쓴다(src/server/webhook.js 한 트랜잭션의 같은 시각)
-- 한계: 서로 다른 이벤트가 같은 밀리초에 받히면 견줌이 섞일 수 있음(받기는 한 줄씩 차례라 시험에서는 나지 않음)
SELECT w.channel, w.inquiry_id, w.event_id, w.result, count(m.id) AS messages
FROM webhook_event w
JOIN conversation c
  ON c.tenant_id = w.tenant_id AND c.channel = w.channel AND c.external_id = w.inquiry_id
JOIN message m
  ON m.conversation_id = c.id AND m.author = 'customer' AND m.created_at = w.received_at
GROUP BY w.tenant_id, w.channel, w.event_id
HAVING count(m.id) > 1 OR w.result <> 'applied'
ORDER BY w.inquiry_id, w.event_id;
