// 뜰 때 만드는 스키마. 표는 그 기능을 만드는 순서에서 더한다(docs/spec/data-model.md가 기준 — 더할 때 그 문서와 같은지 본다)
// boot: 이 파일을 채운 세대 하나만 — 「채우기 두 번」을 DB에서도 막는다(id = 1 하나뿐)
// B3: 상담원 · 세션 · 대화 · 메시지 · 이벤트 기록. B4: 공개 식별자 · 허용 출처 · 방문자 · 방문자 토큰. B6: 답변 후보 실행 · 후보 · 메시지의 후보 칸. 라벨 · 주문 등의 칸 · 표는 그 순서가 더한다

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
  widget_id TEXT NOT NULL UNIQUE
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
CREATE TABLE conversation (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  channel TEXT NOT NULL CHECK (channel IN ('web', 'store', 'email')),
  status TEXT NOT NULL CHECK (status IN ('waiting', 'in_progress', 'done')),
  customer_label TEXT NOT NULL,
  visitor_id TEXT REFERENCES visitor(id),
  external_id TEXT,
  subject TEXT,
  unread INTEGER NOT NULL DEFAULT 0 CHECK (unread >= 0),
  created_at TEXT NOT NULL,
  last_message_at TEXT NOT NULL,
  CHECK ((channel = 'web') = (visitor_id IS NOT NULL)),
  CHECK ((channel = 'web') = (external_id IS NULL))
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
`
