// SQLite(node:sqlite — 결정 D-005). 뜰 때마다 새 파일(결정 D-003)이라 여는 함수는 옛 파일을 먼저 지운다
import { dropPending, publishCommitted } from "./events.js"
import { mkdirSync, rmSync } from "node:fs"
import { dirname } from "node:path"
import { DatabaseSync } from "node:sqlite"

/** 본 파일과 함께 남는 파일(WAL · 공유 메모리 · 되돌림 기록) @param {string} path */
export const dbFiles = (path) => [
  path,
  `${path}-wal`,
  `${path}-shm`,
  `${path}-journal`,
]

/**
 * 옛 파일을 지우고 새 DB를 연다
 * @param {string} path
 */
export function openFresh(path) {
  for (const f of dbFiles(path)) rmSync(f, { force: true })
  mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec(
    "PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;",
  )
  return db
}

/**
 * 쓰기 트랜잭션 하나 — node:sqlite에는 감싸개가 없어 직접 둔다(0-나 초안 7). 실패하면 모두 되돌리고 다시 던진다
 * @template T
 * @param {DatabaseSync} db
 * @param {() => Promise<T> | T} fn
 * @returns {Promise<T>}
 */
export async function transaction(db, fn) {
  db.exec("BEGIN IMMEDIATE")
  let out
  try {
    out = await fn()
    db.exec("COMMIT")
  } catch (e) {
    if (db.isTransaction) db.exec("ROLLBACK")
    dropPending(db)
    throw e
  }
  // 커밋된 뒤에만 구독자에게(events.js) — 구독자의 오류가 이미 끝난 쓰기를 실패로 보이게 하지 않는다
  publishCommitted(db)
  return out
}
