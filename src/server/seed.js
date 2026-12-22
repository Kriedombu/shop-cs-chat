// 시드 — 뜰 때마다 같은 시작 데이터. 고객사 둘은 데모 A와 같은 이름(원문 4장 시나리오)
// 기능 순서마다 표와 함께 늘린다. 덩이마다 한 번 양보해(setImmediate) 채우는 동안에도 준비 문(/healthz)이 답한다
import { setImmediate as yieldLoop } from "node:timers/promises"
import { COPY } from "../copy.js"

export const TENANTS = /** @type {const} */ (["a", "b"])

/**
 * @param {import("node:sqlite").DatabaseSync} db
 */
export async function seed(db) {
  const put = db.prepare("INSERT INTO tenant (id, name) VALUES (?, ?)")
  for (const id of TENANTS) {
    put.run(id, COPY.tenants[id])
    await yieldLoop()
  }
}
