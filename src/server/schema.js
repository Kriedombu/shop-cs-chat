// 뜰 때 만드는 스키마. 표는 그 기능을 만드는 순서에서 더한다(docs/spec/data-model.md가 기준 — 더할 때 그 문서와 같은지 본다)
// boot: 이 파일을 채운 세대 하나만 — 「채우기 두 번」을 DB에서도 막는다(id = 1 하나뿐)
// B3: 상담원 · 세션 · 대화 · 메시지 · 이벤트 기록. B4: 공개 식별자 · 허용 출처 · 방문자 · 방문자 토큰. B6: 답변 후보 실행 · 후보 · 메시지의 후보 칸. B7: 라벨 · 대화 라벨(트리거 conversation_label_tenant — 대화 · 라벨 · 행의 고객사가 같아야 함 · 서버 검사가 빠져도 DB가 막음). B8: 고객사 훅 키 · 대화 상태 버전 · 웹훅 기록 · 충돌 · 모의 발신기 복사본. B11: 모의 주문(shop_order — order는 SQL 예약어) · 대화 order_no(복합 외래 키 — 다른 고객사 주문을 잇는 쓰기를 DB가 막음 · 결정 D-048 O1). B12: 대화 tag · tag_state(분류가 끝났을 때만 tag — CHECK · 값은 public/ui/tags.js · 결정 D-049). B13: 모의 주문 address · 처리 건(return_case — 고객사 안 표시 번호 · 끝나지 않은 건은 주문마다 하나 · 대화 · 주문과 같은 고객사) · 이력(return_stage — 단계 · 입금 잇기) · 모의 입금(deposit — 처리 건 하나에 하나 · 같은 고객사 트리거 · 결정 D-050). 그 밖의 칸 · 표는 그 순서가 더한다

import { TAGS } from "../public/ui/tags.js"

const TAG_LIST = TAGS.map((t) => `'${t}'`).join(", ")

export const SCHEMA = `
CREATE TABLE boot (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  generation TEXT NOT NULL,
  filled_at TEXT NOT NULL,
  pruned_through INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE tenant (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  widget_id TEXT NOT NULL UNIQUE,
  hook_key TEXT NOT NULL UNIQUE
);
CREATE TABLE tenant_origin (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  origin TEXT NOT NULL,
  PRIMARY KEY (tenant_id, origin)
);
CREATE TABLE visitor (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  recover_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);
CREATE TABLE agent (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  account TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL
);
CREATE TABLE agent_session (
  token_hash TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL REFERENCES agent(id),
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE shop_order (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  no TEXT NOT NULL,
  customer_label TEXT NOT NULL,
  items TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount >= 0),
  payment_status TEXT NOT NULL CHECK (payment_status IN ('paid', 'awaiting_deposit', 'refunded')),
  shipping_status TEXT CHECK (shipping_status IS NULL OR shipping_status IN ('preparing', 'shipping', 'delivered', 'returning')),
  address TEXT NOT NULL,
  ordered_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, no)
);
CREATE TABLE conversation (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  channel TEXT NOT NULL CHECK (channel IN ('web', 'store', 'email')),
  status TEXT NOT NULL CHECK (status IN ('waiting', 'in_progress', 'done')),
  customer_label TEXT NOT NULL,
  visitor_id TEXT REFERENCES visitor(id),
  external_id TEXT,
  subject TEXT,
  state_version INTEGER CHECK (state_version IS NULL OR state_version >= 1),
  unread INTEGER NOT NULL DEFAULT 0 CHECK (unread >= 0),
  order_no TEXT,
  tag TEXT CHECK (tag IN (${TAG_LIST})),
  tag_state TEXT NOT NULL CHECK (tag_state IN ('pending', 'done', 'failed')),
  created_at TEXT NOT NULL,
  last_message_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id, order_no) REFERENCES shop_order(tenant_id, no),
  CHECK ((tag_state = 'done') = (tag IS NOT NULL)),
  CHECK ((channel = 'web') = (visitor_id IS NOT NULL)),
  CHECK ((channel = 'web') = (external_id IS NULL)),
  CHECK ((channel = 'web') = (state_version IS NULL))
);
CREATE UNIQUE INDEX conversation_external ON conversation (tenant_id, channel, external_id);
CREATE INDEX conversation_list ON conversation (tenant_id, last_message_at, id);
CREATE TABLE message (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversation(id),
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  author TEXT NOT NULL CHECK (author IN ('customer', 'agent', 'auto')),
  agent_id TEXT REFERENCES agent(id),
  body TEXT NOT NULL,
  client_id TEXT,
  via_suggestion TEXT CHECK (via_suggestion IN ('as_is', 'edited')),
  suggestion_run_id TEXT REFERENCES suggestion_run(id),
  created_at TEXT NOT NULL,
  CHECK ((author = 'agent') = (agent_id IS NOT NULL)),
  CHECK ((via_suggestion IS NULL) = (suggestion_run_id IS NULL)),
  CHECK (via_suggestion IS NULL OR author = 'agent')
);
CREATE TABLE suggestion_run (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  conversation_id TEXT NOT NULL REFERENCES conversation(id),
  agent_id TEXT NOT NULL REFERENCES agent(id),
  mode TEXT NOT NULL CHECK (mode IN ('mock', 'live')),
  result TEXT NOT NULL CHECK (result IN ('ok', 'partial', 'failed')),
  error_type TEXT,
  created_at TEXT NOT NULL,
  CHECK ((result = 'failed') = (error_type IS NOT NULL))
);
CREATE INDEX suggestion_run_conversation ON suggestion_run (conversation_id, created_at);
CREATE TABLE suggestion (
  run_id TEXT NOT NULL REFERENCES suggestion_run(id),
  idx INTEGER NOT NULL CHECK (idx IN (0, 1, 2)),
  approach TEXT NOT NULL CHECK (approach IN ('direct', 'empathy', 'clarify')),
  body TEXT NOT NULL,
  PRIMARY KEY (run_id, idx)
);
CREATE TABLE label (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX label_name ON label (tenant_id, name_key);
CREATE TABLE conversation_label (
  conversation_id TEXT NOT NULL REFERENCES conversation(id),
  label_id TEXT NOT NULL REFERENCES label(id),
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (conversation_id, label_id)
);
CREATE INDEX conversation_label_label ON conversation_label (label_id);
CREATE TRIGGER conversation_label_tenant BEFORE INSERT ON conversation_label
WHEN (SELECT tenant_id FROM conversation WHERE id = NEW.conversation_id) IS NOT NEW.tenant_id
  OR (SELECT tenant_id FROM label WHERE id = NEW.label_id) IS NOT NEW.tenant_id
BEGIN SELECT RAISE(ABORT, 'conversation_label tenant mismatch'); END;
CREATE TABLE visitor_token (
  token_hash TEXT PRIMARY KEY,
  visitor_id TEXT NOT NULL REFERENCES visitor(id),
  conversation_id TEXT NOT NULL REFERENCES conversation(id),
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX visitor_conversation ON conversation (visitor_id, last_message_at);
CREATE UNIQUE INDEX message_client ON message (conversation_id, client_id);
CREATE INDEX message_order ON message (conversation_id, created_at, id);
CREATE TABLE event (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  conversation_id TEXT,
  scope TEXT NOT NULL CHECK (scope IN ('agent', 'visitor')),
  type TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX event_tenant ON event (tenant_id, seq);
CREATE INDEX event_conversation ON event (conversation_id, seq);
CREATE TABLE webhook_event (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  channel TEXT NOT NULL CHECK (channel IN ('store', 'email')),
  event_id TEXT NOT NULL,
  inquiry_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 1),
  status TEXT NOT NULL CHECK (status IN ('waiting', 'in_progress', 'done')),
  result TEXT NOT NULL CHECK (result IN ('applied', 'stale', 'same', 'conflict', 'not_allowed')),
  response_body TEXT NOT NULL,
  conversation_id TEXT REFERENCES conversation(id),
  received_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, channel, event_id)
);
CREATE INDEX webhook_event_conversation ON webhook_event (conversation_id, received_at);
CREATE INDEX webhook_event_inquiry ON webhook_event (tenant_id, channel, inquiry_id);
CREATE TABLE webhook_review (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  conversation_id TEXT NOT NULL REFERENCES conversation(id),
  version INTEGER NOT NULL,
  current_status TEXT NOT NULL CHECK (current_status IN ('waiting', 'in_progress', 'done')),
  incoming_status TEXT NOT NULL CHECK (incoming_status IN ('waiting', 'in_progress', 'done')),
  event_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  CHECK (current_status <> incoming_status)
);
CREATE UNIQUE INDEX webhook_review_open ON webhook_review (conversation_id) WHERE resolved_at IS NULL;
CREATE TABLE return_case (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  no INTEGER NOT NULL CHECK (no >= 1),
  conversation_id TEXT NOT NULL REFERENCES conversation(id),
  order_no TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('exchange', 'return', 'refund')),
  stage TEXT NOT NULL CHECK (stage IN ('received', 'pickup_requested', 'picked_up', 'inspecting', 'awaiting_deposit', 'done', 'rejected')),
  reason TEXT NOT NULL,
  amount_due INTEGER NOT NULL CHECK (amount_due >= 0),
  version INTEGER NOT NULL CHECK (version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id, order_no) REFERENCES shop_order(tenant_id, no)
);
CREATE UNIQUE INDEX return_case_no ON return_case (tenant_id, no);
CREATE UNIQUE INDEX return_case_open ON return_case (tenant_id, order_no) WHERE stage NOT IN ('done', 'rejected');
CREATE INDEX return_case_conversation ON return_case (conversation_id);
CREATE TRIGGER return_case_tenant BEFORE INSERT ON return_case
WHEN (SELECT tenant_id FROM conversation WHERE id = NEW.conversation_id) IS NOT NEW.tenant_id
BEGIN SELECT RAISE(ABORT, 'return_case tenant mismatch'); END;
CREATE TABLE deposit (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  amount INTEGER NOT NULL CHECK (amount > 0),
  depositor_label TEXT NOT NULL,
  deposited_at TEXT NOT NULL,
  case_id TEXT REFERENCES return_case(id),
  link TEXT CHECK (link IN ('auto', 'manual')),
  CHECK ((case_id IS NULL) = (link IS NULL))
);
CREATE UNIQUE INDEX deposit_case ON deposit (case_id) WHERE case_id IS NOT NULL;
CREATE INDEX deposit_tenant ON deposit (tenant_id, deposited_at);
CREATE TRIGGER deposit_tenant BEFORE UPDATE OF case_id ON deposit
WHEN NEW.case_id IS NOT NULL AND (SELECT tenant_id FROM return_case WHERE id = NEW.case_id) IS NOT NEW.tenant_id
BEGIN SELECT RAISE(ABORT, 'deposit tenant mismatch'); END;
CREATE TABLE return_stage (
  case_id TEXT NOT NULL REFERENCES return_case(id),
  kind TEXT NOT NULL CHECK (kind IN ('stage', 'link')),
  stage TEXT NOT NULL,
  deposit_id TEXT REFERENCES deposit(id),
  agent_id TEXT REFERENCES agent(id),
  at TEXT NOT NULL,
  CHECK ((kind = 'link') = (deposit_id IS NOT NULL))
);
CREATE INDEX return_stage_case ON return_stage (case_id, at);
CREATE TABLE mock_outbox (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  channel TEXT NOT NULL CHECK (channel IN ('store', 'email')),
  inquiry_id TEXT NOT NULL,
  customer TEXT NOT NULL,
  subject TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 1),
  status TEXT NOT NULL CHECK (status IN ('waiting', 'in_progress', 'done')),
  last_event_id TEXT NOT NULL,
  last_body TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, channel, inquiry_id)
);
`
