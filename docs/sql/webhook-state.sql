-- 웹훅 처리 결과와 충돌 기록(원문 9번 · T-117 · README N64)
-- 머리 꼴은 duplicate-messages.sql과 같음

-- name: events-by-inquiry
-- expect: list
-- 문의마다 받은 이벤트와 판정 결과(받은 차례) — 시험 · 실행기가 보낸 이벤트 목록과 줄마다 견준다
SELECT tenant_id, channel, inquiry_id, event_id, version, status, result
FROM webhook_event
ORDER BY tenant_id, channel, inquiry_id, received_at, event_id;

-- name: open-reviews
-- expect: list
-- 풀리지 않은 충돌(대화마다 하나 — 부분 고유 색인) — 시험이 일으킨 충돌과 견준다
SELECT r.tenant_id, c.external_id AS inquiry_id, r.version, r.current_status, r.incoming_status, r.event_id
FROM webhook_review r
JOIN conversation c ON c.id = r.conversation_id
WHERE r.resolved_at IS NULL
ORDER BY r.tenant_id, c.external_id;

-- name: version-matches-applied
-- expect: none
-- 대화의 상태 버전이 그 문의에서 반영된 가장 높은 버전과 다름 — 낮은 버전 · 버림 이벤트가 버전을 바꿨거나, 반영이 버전을 안 올렸을 때
SELECT c.id AS conversation_id, c.channel, c.external_id, c.state_version, w.top AS applied_top
FROM conversation c
JOIN (SELECT tenant_id, channel, inquiry_id, max(version) AS top
        FROM webhook_event WHERE result = 'applied'
       GROUP BY tenant_id, channel, inquiry_id) w
  ON w.tenant_id = c.tenant_id AND w.channel = c.channel AND w.inquiry_id = c.external_id
WHERE c.state_version IS NOT w.top
ORDER BY c.id;

-- name: open-review-is-current
-- expect: none
-- 풀리지 않은 충돌의 버전이 대화의 지금 버전과 다름 — 더 높은 버전이 반영됐는데 충돌이 풀리지 않았을 때(README N13)
SELECT r.id AS review_id, r.conversation_id, r.version, c.state_version
FROM webhook_review r
JOIN conversation c ON c.id = r.conversation_id
WHERE r.resolved_at IS NULL AND r.version <> c.state_version
ORDER BY r.id;

-- name: conflict-has-review
-- expect: none
-- 충돌로 판정한 이벤트와 충돌 기록이 짝이 맞지 않음 — 충돌 이벤트인데 기록이 없거나, 기록이 가리키는 이벤트가 충돌이 아님
SELECT 'event-without-review' AS problem, w.tenant_id, w.event_id
FROM webhook_event w
WHERE w.result = 'conflict'
  AND NOT EXISTS (SELECT 1 FROM webhook_review r WHERE r.tenant_id = w.tenant_id AND r.event_id = w.event_id)
UNION ALL
SELECT 'review-without-conflict', r.tenant_id, r.event_id
FROM webhook_review r
WHERE NOT EXISTS (SELECT 1 FROM webhook_event w
                   WHERE w.tenant_id = r.tenant_id AND w.event_id = r.event_id AND w.result = 'conflict')
ORDER BY 1, 2, 3;
