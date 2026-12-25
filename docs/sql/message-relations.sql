-- 메시지 관계 — 고객사 · 대화 · 작성자가 서로 어긋난 줄(원문 9번 · T-118 · README N64)
-- 머리 꼴은 duplicate-messages.sql과 같음. 고객사 가리기는 모든 표의 tenant_id와 서버 질의가 하므로(REQ-03),
-- 한 줄의 tenant_id가 그 줄이 가리키는 줄의 tenant_id와 다르면 다른 고객사 화면에 새어 나갈 수 있는 자료다

-- name: message-without-conversation
-- expect: none
-- 대화 없는 메시지(외래 키가 막지만 외래 키를 끈 쓰기 · 옛 파일을 막지 못하므로 따로 셈)
SELECT m.id FROM message m LEFT JOIN conversation c ON c.id = m.conversation_id
WHERE c.id IS NULL;

-- name: message-tenant
-- expect: none
-- 메시지의 고객사와 대화의 고객사가 다름
SELECT m.id, m.tenant_id, c.tenant_id AS conversation_tenant
FROM message m JOIN conversation c ON c.id = m.conversation_id
WHERE m.tenant_id <> c.tenant_id;

-- name: agent-message-tenant
-- expect: none
-- 상담원 글인데 그 상담원이 다른 고객사 소속
SELECT m.id, m.tenant_id, a.tenant_id AS agent_tenant
FROM message m JOIN agent a ON a.id = m.agent_id
WHERE m.author = 'agent' AND a.tenant_id <> m.tenant_id;

-- name: visitor-conversation-tenant
-- expect: none
-- 웹 채팅 대화의 방문자가 다른 고객사의 방문자
SELECT c.id, c.tenant_id, v.tenant_id AS visitor_tenant
FROM conversation c JOIN visitor v ON v.id = c.visitor_id
WHERE v.tenant_id <> c.tenant_id;

-- name: webhook-event-conversation
-- expect: none
-- 웹훅 기록이 이은 대화가 고객사 · 채널 · 외부 ID가 다른 대화
SELECT w.tenant_id, w.channel, w.event_id, w.inquiry_id, c.id AS conversation_id
FROM webhook_event w JOIN conversation c ON c.id = w.conversation_id
WHERE c.tenant_id <> w.tenant_id OR c.channel <> w.channel OR c.external_id IS NOT w.inquiry_id;

-- name: webhook-review-tenant
-- expect: none
-- 충돌 기록의 고객사와 그 대화의 고객사가 다름
SELECT r.id, r.tenant_id, c.tenant_id AS conversation_tenant
FROM webhook_review r JOIN conversation c ON c.id = r.conversation_id
WHERE r.tenant_id <> c.tenant_id;
