// SQL 사례(T-116 – T-118 서버 몫 · 원문 9번 「직접 쓴 SQL로 조회한 사례」 · README N64 · 결정 D-044 P6)
//   사람 실행기 pnpm sql:cases와 같은 장면 · 같은 쿼리 파일(docs/sql/*.sql)을 실제 서버 프로세스(포트 4348)에서 돌려
//   ① 장면 뒤 none 쿼리는 0줄 · list 쿼리는 장면이 보낸 것과 같음(문서가 썩지 않게)
//   ② 쿼리마다 깨진 줄을 직접 넣으면 그 쿼리가 잡음(위반 주입 — 0줄이 「잡을 것이 없어서」가 아니라 「어긋남이 없어서」임을 보임)
//      주입은 쓰기 연결의 트랜잭션 안에서 넣고 그 연결로 쿼리를 돌린 뒤 되돌림(서버 자료는 그대로)
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { describe, it } from "node:test"
import { startServer } from "../helpers/server.mjs"
import {
  judge,
  readQueries,
  runQueries,
  runScenario,
  scenarioSecrets,
  secretEnv,
} from "../../scripts/sql-cases/scenario.mjs"

const PORT = 4348

/**
 * 쿼리 이름 → 그 쿼리를 깨는 주입(같은 쓰기 연결 · 트랜잭션 안)
 * @type {Record<string, (db: DatabaseSync, sc: import("../../scripts/sql-cases/scenario.mjs").Scenario) => void>}
 */
const BREAK = {
  // 위젯 대화의 손님 글을 같은 시각으로 한 번 더
  "same-body-2s": (db, sc) =>
    db
      .prepare(
        `INSERT INTO message (id, conversation_id, tenant_id, author, agent_id, body, client_id, created_at)
         SELECT 'inj-dup', conversation_id, tenant_id, author, agent_id, body, NULL, created_at
         FROM message WHERE id = (SELECT min(id) FROM message WHERE conversation_id = ? AND author = 'customer')`,
      )
      .run(sc.widget.conversationId),
  // 기록만 한 이벤트(낮은 버전)가 받은 시각에 손님 글이 생김
  "webhook-event-messages": (db) =>
    db.exec(`INSERT INTO message (id, conversation_id, tenant_id, author, agent_id, body, client_id, created_at)
      SELECT 'inj-stale', c.id, c.tenant_id, 'customer', NULL, '낮은 버전이 넣은 글', NULL, w.received_at
      FROM webhook_event w JOIN conversation c
        ON c.tenant_id = w.tenant_id AND c.channel = w.channel AND c.external_id = w.inquiry_id
      WHERE w.result = 'stale' AND w.inquiry_id LIKE 'sqlcase-%'`),
  "message-without-conversation": (db) =>
    db.exec(`INSERT INTO message (id, conversation_id, tenant_id, author, agent_id, body, client_id, created_at)
      VALUES ('inj-orphan', 'c-none', 'a', 'customer', NULL, '대화 없는 글', NULL, '2026-01-01T00:00:00.000Z')`),
  "message-tenant": (db, sc) =>
    db
      .prepare(
        `INSERT INTO message (id, conversation_id, tenant_id, author, agent_id, body, client_id, created_at)
         VALUES ('inj-tenant', ?, 'b', 'customer', NULL, '다른 고객사 글', NULL, '2026-01-01T00:00:00.000Z')`,
      )
      .run(sc.widget.conversationId),
  "agent-message-tenant": (db, sc) =>
    db
      .prepare(
        `INSERT INTO message (id, conversation_id, tenant_id, author, agent_id, body, client_id, created_at)
         SELECT 'inj-agent', ?, 'a', 'agent', id, '다른 고객사 상담원 글', NULL, '2026-01-01T00:00:00.000Z'
         FROM agent WHERE tenant_id = 'b'`, // 고객사마다 상담원 하나(시드)
      )
      .run(sc.agent.conversationId),
  "visitor-conversation-tenant": (db, sc) =>
    db
      .prepare(
        "UPDATE visitor SET tenant_id = 'b' WHERE id = (SELECT visitor_id FROM conversation WHERE id = ?)",
      )
      .run(sc.widget.conversationId),
  "webhook-event-conversation": (db, sc) =>
    db
      .prepare(
        "UPDATE webhook_event SET conversation_id = ? WHERE event_id = ?",
      )
      .run(
        sc.widget.conversationId,
        /** @type {{ eventId: string }} */ (
          sc.events.find((e) => e.channel === "email")
        ).eventId,
      ),
  "webhook-review-tenant": (db) =>
    db.exec(
      "UPDATE webhook_review SET tenant_id = 'b' WHERE resolved_at IS NULL AND event_id LIKE 'sqlcase-%'",
    ),
  "version-matches-applied": (db) =>
    db.exec(
      "UPDATE conversation SET state_version = state_version + 5 WHERE channel = 'email' AND external_id LIKE 'sqlcase-%'",
    ),
  "open-review-is-current": (db) =>
    db.exec(
      "UPDATE webhook_review SET version = 1 WHERE resolved_at IS NULL AND event_id LIKE 'sqlcase-%'",
    ),
  "conflict-has-review": (db) =>
    db.exec(
      "DELETE FROM webhook_review WHERE resolved_at IS NOT NULL AND event_id LIKE 'sqlcase-%'",
    ),
  // list 둘 — 기록 결과를 바꾸면 · 충돌을 풀어 버리면 장면과 달라짐
  "events-by-inquiry": (db) =>
    db.exec(
      "UPDATE webhook_event SET result = 'applied' WHERE result = 'stale' AND inquiry_id LIKE 'sqlcase-%'",
    ),
  "open-reviews": (db) =>
    db.exec(
      "UPDATE webhook_review SET resolved_at = '2026-01-01T00:00:00.000Z' WHERE resolved_at IS NULL AND event_id LIKE 'sqlcase-%'",
    ),
}

describe("SQL 사례 — 직접 쓴 쿼리(docs/sql)", () => {
  it("T-116 T-117 T-118 장면 뒤 0줄 · 장면과 같음 · 쿼리마다 깨진 줄을 넣으면 그 쿼리가 잡음", async () => {
    const dir = mkdtempSync(join(tmpdir(), "scs-sqlcase-"))
    const dbPath = join(dir, "db.sqlite")
    const secrets = scenarioSecrets()
    const url = `http://127.0.0.1:${PORT}`
    const s = await startServer({
      port: PORT,
      env: { APP_ORIGIN: url, SCS_DB_PATH: dbPath, ...secretEnv(secrets) },
    })
    try {
      await s.waitEvent("boot.api_open")
      const sc = await runScenario(url, secrets)
      const queries = readQueries()
      // 쿼리 하나하나에 주입이 있음(새 쿼리를 더하면 주입도 더해야 이 시험이 통과)
      assert.deepEqual(
        queries.map((q) => q.name).sort(),
        Object.keys(BREAK).sort(),
        "쿼리마다 주입 하나",
      )

      // ① 서버 자료 그대로(읽기 전용)
      const clean = judge(runQueries(dbPath, queries), sc)
      for (const v of clean) assert.ok(v.ok, `${v.file} ${v.name}: ${v.why}`)

      // ② 쿼리마다 주입 → 그 쿼리가 틀림 · 되돌림
      const db = new DatabaseSync(dbPath, {
        enableForeignKeyConstraints: false,
      })
      try {
        db.exec("PRAGMA busy_timeout = 5000")
        for (const [name, inject] of Object.entries(BREAK)) {
          db.exec("BEGIN IMMEDIATE")
          try {
            inject(db, sc)
            const v = judge(runQueries(db, queries), sc).find(
              (x) => x.name === name,
            )
            assert.equal(
              v?.ok,
              false,
              `주입 ${name}을 쿼리가 잡지 못함(${v?.why})`,
            )
          } finally {
            db.exec("ROLLBACK")
          }
        }
      } finally {
        db.close()
      }
      // 되돌린 뒤 다시 맞음
      for (const v of judge(runQueries(dbPath, queries), sc))
        assert.ok(v.ok, `되돌린 뒤 ${v.name}: ${v.why}`)
    } finally {
      await s.stop()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
