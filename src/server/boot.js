// 서버가 뜰 때의 순서(원문 4장 1번 · 0-나 초안 7 · 결정 D-003 · D-008)
//   1. 세대 만들기(뜰 때마다 새 무작위 값)
//   2. HTTP를 연다 — 준비 문(/healthz)만 답하고 나머지는 503 「준비 중」 + Retry-After. API · SSE는 닫혀 있다(app.js)
//   3. 옛 파일 지움 → 스키마 → 시드를 트랜잭션 하나로 채운다. 채우기는 약속(promise) 하나로 두 번 돌지 않는다
//   4. 「준비 끝」 → API · SSE 열림
//   5. 실패하면 열지 않고 종료 코드 1(main.js — Render가 다시 띄움)
// 로그에 세대 만들기 → DB 초기화 → 시드 끝 → API 열림이 이 차례로 남는다
import { randomBytes } from "node:crypto"
import { existsSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { setTimeout as wait } from "node:timers/promises"
import { openFresh, transaction } from "./db.js"
import { SCHEMA } from "./schema.js"
import { seed as defaultSeed } from "./seed.js"

/** 세대 — 서버 전체에서 하나 · 뜰 때마다 새로. 이벤트 ID 앞머리가 된다(원문 4장 5번) */
export const newGeneration = () => randomBytes(9).toString("base64url")

/**
 * 시험 손잡이(늦음 · 실패 주입). 운영(NODE_ENV=production)에서는 읽지 않는다
 *   SCS_FAULT_FILL=fail          시드를 넣은 뒤 commit 전에 실패
 *   SCS_FAULT_FILL=hold:<파일>    그 파일이 생길 때까지 commit 전에 머묾(채우는 중 요청을 보려고)
 * @param {Record<string, string | undefined>} env
 * @returns {(() => Promise<void>) | undefined}
 */
export function faultFromEnv(env) {
  const v = env.SCS_FAULT_FILL
  if (!v || env.NODE_ENV === "production") return undefined
  if (v === "fail")
    return async () => {
      throw new Error("주입한 채우기 실패(SCS_FAULT_FILL=fail)")
    }
  if (v.startsWith("hold:")) {
    const file = v.slice("hold:".length)
    return async () => {
      // 조건(파일이 생김)이 설 때까지 다시 본다 — 고정 시간만큼 기다린 뒤 한 번 보지 않는다
      while (!existsSync(file)) await wait(20)
    }
  }
  throw new Error(`SCS_FAULT_FILL 값을 모름: ${v}`)
}

/**
 * @typedef {object} BootOptions
 * @property {string} dbPath
 * @property {import("./log.js").Log} log
 * @property {(db: import("node:sqlite").DatabaseSync) => Promise<void>} [seed]
 * @property {() => Promise<void>} [beforeCommit] 시험 손잡이 — 채우기 트랜잭션의 commit 바로 앞
 */

/** @param {BootOptions} o */
export function createBoot({ dbPath, log, seed = defaultSeed, beforeCommit }) {
  const generation = newGeneration()
  log.info("boot.generation", "세대 만들기", { generation })
  /** @type {"filling" | "ready" | "failed"} */
  let state = "filling"
  /** @type {import("node:sqlite").DatabaseSync | null} */
  let db = null
  /** @type {Promise<import("node:sqlite").DatabaseSync> | null} */
  let filling = null

  async function run() {
    const fresh = openFresh(dbPath)
    log.info("boot.db_init", "DB 초기화", { generation })
    try {
      await transaction(fresh, async () => {
        fresh.exec(SCHEMA)
        fresh
          .prepare(
            "INSERT INTO boot (id, generation, filled_at) VALUES (1, ?, ?)",
          )
          .run(generation, new Date().toISOString())
        await seed(fresh)
        if (beforeCommit) await beforeCommit()
      })
    } catch (e) {
      state = "failed"
      fresh.close()
      throw e
    }
    log.info("boot.seeded", "시드 끝", { generation })
    db = fresh
    return fresh
  }

  return {
    generation,
    get state() {
      return state
    },
    get ready() {
      return state === "ready"
    },
    /** 채운 DB — 준비 끝 뒤에만 */
    get db() {
      if (state !== "ready" || !db)
        throw new Error("준비 끝 전에는 DB를 쓰지 않는다")
      return db
    },
    /**
     * 읽기 전용 연결 — 스트림이 (확인 + 저장분) · (스냅샷 + 기준 ID)를 한 읽기 트랜잭션에서 읽을 때마다 새로 열고 닫는다
     * (WAL 읽기 트랜잭션은 첫 읽기 시점에 고정 · 쓰기 연결의 쓰기 · 정리를 보지 않음 — data-model.md · 결정 D-037)
     * 읽기마다 새로 여는 까닭: 늦춤 주입이 트랜잭션을 연 채 기다리는 동안 다른 스트림의 읽기가 같은 연결에서 BEGIN을 부르지 않게
     */
    openReader() {
      if (state !== "ready" || !db)
        throw new Error("준비 끝 전에는 DB를 쓰지 않는다")
      return new DatabaseSync(dbPath, { readOnly: true })
    },
    /** 채우기 — 두 번 불러도 한 번만 돈다(같은 약속을 돌려줌) */
    fill() {
      filling ??= run()
      return filling
    },
    /** 준비 끝 → API · SSE 열림. 채우기가 끝난 뒤에만 */
    open() {
      if (!db) throw new Error("채우기가 끝나기 전에는 열지 않는다")
      state = "ready"
      log.info("boot.api_open", "API 열림", { generation })
    },
    close() {
      db?.close()
      db = null
    },
  }
}

/** @typedef {ReturnType<typeof createBoot>} Boot */
