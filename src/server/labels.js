// 대화 라벨 API(docs/spec/api.md 「라벨」 · REQ-18 · 결정 D-039)
//   라벨 만들기 · 대화 라벨 바꾸기는 이벤트 기록과 한 트랜잭션(REQ-14) — label.created · conversation.labels
//   대화 라벨 바꾸기는 바꿀 것만(add · remove)을 받아 서버가 지금 집합에서 계산한다 — 다른 탭의 변경을 지우지 않음(README N46 · E85)
//   데이터 접근 함수는 고객사 인자 대신 세션을 받는다(inbox.js와 같은 꼴 — T-14)
import { transaction } from "./db.js"
import { writeEvent } from "./events.js"
import { fail, guard, requireSession } from "./gate.js"
import { newId } from "./ids.js"

/** 고객사마다 라벨 수 · 대화마다 라벨 수 · 이름 길이(README 정한 값 「라벨」) */
export const LABEL_MAX = 30
export const CONVERSATION_LABEL_MAX = 5
export const LABEL_NAME_MAX = 20
/** 라벨 쓰기(만들기 · 대화 라벨) 빈도 한도 — 세션마다 1분 30번(README 정한 값 「빈도 한도」) */
export const LABEL_LIMIT = 30
/** 한 요청에 바꿀 라벨 ID 수(add + remove) */
const CHANGE_MAX = LABEL_MAX
/** 라벨 ID 꼴 — 앞붙이 l_ + base64url 10자(ids.js newId) */
export const LABEL_ID = /^l_[A-Za-z0-9_-]{10}$/

/** @typedef {import("./gate.js").Session} Session @typedef {import("./gate.js").Req} Req */
/** @typedef {import("node:sqlite").DatabaseSync} DB */
/** @typedef {{ id: string, name: string }} Label */

/**
 * 라벨 이름 정리(README N45): NFC → 제어 문자 · 줄바꿈 거절 → 앞뒤 공백 뺌 → 안쪽 거듭 공백 한 칸 → 1 – 20자(코드 포인트)
 * @param {unknown} v @returns {string | null} 정리한 이름 · 틀리면 null
 */
export function cleanLabelName(v) {
  if (typeof v !== "string") return null
  const n = v.normalize("NFC")
  if (/\p{Cc}/u.test(n)) return null
  const out = n.trim().replace(/\s+/gu, " ")
  const len = [...out].length
  return len >= 1 && len <= LABEL_NAME_MAX ? out : null
}

/** 같은 이름을 가리는 열쇠 — 정리한 이름의 소문자 @param {string} name */
export const labelKey = (name) => name.toLowerCase()

/**
 * 대화마다 달린 라벨을 요약에 싣는 SQL 칸(별칭 c — inbox.js SUMMARY_SQL) — 단 차례(`created_at` · 행 차례)
 * 결과는 JSON 글 `[{ id, name }]`(summary가 풂)
 */
export const LABELS_COL = `(SELECT json_group_array(json_object('id', l.id, 'name', l.name) ORDER BY cl.created_at, cl.rowid)
    FROM conversation_label cl JOIN label l ON l.id = cl.label_id WHERE cl.conversation_id = c.id) AS labels_json`

/** @param {unknown} json @returns {Label[]} */
export const labelsOfJson = (json) =>
  typeof json === "string" ? /** @type {Label[]} */ (JSON.parse(json)) : []

/** 고객사 라벨 전부 — 만든 차례(스냅샷 `labels` · README N47) @param {DB} db @param {string} tenantId @returns {Label[]} */
export const tenantLabels = (db, tenantId) =>
  /** @type {any[]} */ (
    db
      .prepare(
        "SELECT id, name FROM label WHERE tenant_id = ? ORDER BY created_at, rowid",
      )
      .all(tenantId)
  ).map((r) => ({ id: r.id, name: r.name }))

/** 대화 하나에 달린 라벨 — 단 차례 @param {DB} db @param {string} conversationId @returns {Label[]} */
const conversationLabels = (db, conversationId) =>
  /** @type {any[]} */ (
    db
      .prepare(
        `SELECT l.id, l.name FROM conversation_label cl JOIN label l ON l.id = cl.label_id
         WHERE cl.conversation_id = ? ORDER BY cl.created_at, cl.rowid`,
      )
      .all(conversationId)
  ).map((r) => ({ id: r.id, name: r.name }))

/** 이 고객사 라벨인지(목록 API `label` 거르기 — 404 판정) @param {DB} db @param {Session} s @param {string} id */
export const hasLabel = (db, s, id) =>
  Boolean(
    db
      .prepare("SELECT 1 FROM label WHERE id = ? AND tenant_id = ?")
      .get(id, s.tenantId),
  )

/** 라벨 목록 + 달린 대화 수 @param {DB} db @param {Session} s */
export function listLabels(db, s) {
  return {
    items: /** @type {any[]} */ (
      db
        .prepare(
          `SELECT l.id, l.name, (SELECT COUNT(*) FROM conversation_label cl WHERE cl.label_id = l.id) AS count
           FROM label l WHERE l.tenant_id = ? ORDER BY l.created_at, l.rowid`,
        )
        .all(s.tenantId)
    ).map((r) => ({ id: r.id, name: r.name, count: Number(r.count) })),
  }
}

/**
 * 라벨 만들기 — 30개 · 같은 이름 · 한 트랜잭션에 라벨 + label.created
 * @param {DB} db @param {Session} s @param {string} name 정리한 이름 @param {string} at
 * @returns {Promise<{ label: Label } | { limit: true } | { duplicate: true }>}
 */
export async function createLabel(db, s, name, at) {
  return transaction(db, () => {
    const n = /** @type {{ n: number }} */ (
      db
        .prepare("SELECT COUNT(*) AS n FROM label WHERE tenant_id = ?")
        .get(s.tenantId)
    ).n
    if (n >= LABEL_MAX) return { limit: true }
    const key = labelKey(name)
    if (
      db
        .prepare("SELECT 1 FROM label WHERE tenant_id = ? AND name_key = ?")
        .get(s.tenantId, key)
    )
      return { duplicate: true }
    const id = newId("l")
    db.prepare(
      "INSERT INTO label (id, tenant_id, name, name_key, created_at) VALUES (?, ?, ?, ?, ?)",
    ).run(id, s.tenantId, name, key, at)
    const label = { id, name }
    writeEvent(db, {
      tenantId: s.tenantId,
      conversationId: null,
      type: "label.created",
      data: label,
      at,
    })
    return { label }
  })
}

/**
 * 대화 라벨 바꾸기 — 바꿀 것만(README N46). 대화 · 라벨이 하나라도 이 고객사에 없으면 null(404 · 변경 0)
 * @param {DB} db @param {Session} s @param {string} id @param {{ add: string[], remove: string[] }} change @param {string} at
 * @returns {Promise<{ changed: boolean, labels: Label[] } | { limit: true } | null>}
 */
export async function changeLabels(db, s, id, change, at) {
  return transaction(db, () => {
    const c = db
      .prepare("SELECT id FROM conversation WHERE id = ? AND tenant_id = ?")
      .get(id, s.tenantId)
    if (!c) return null
    const ids = [...change.add, ...change.remove]
    const found = /** @type {{ n: number }} */ (
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM label WHERE tenant_id = ? AND id IN (${ids.map(() => "?").join(", ")})`,
        )
        .get(s.tenantId, ...ids)
    ).n
    if (found !== ids.length) return null
    const now = new Set(conversationLabels(db, id).map((l) => l.id))
    const adding = change.add.filter((l) => !now.has(l))
    const removing = change.remove.filter((l) => now.has(l))
    if (!adding.length && !removing.length)
      return { changed: false, labels: conversationLabels(db, id) }
    if (now.size + adding.length - removing.length > CONVERSATION_LABEL_MAX)
      return { limit: true }
    const del = db.prepare(
      "DELETE FROM conversation_label WHERE conversation_id = ? AND label_id = ?",
    )
    for (const l of removing) del.run(id, l)
    const put = db.prepare(
      "INSERT INTO conversation_label (conversation_id, label_id, tenant_id, created_at) VALUES (?, ?, ?, ?)",
    )
    for (const l of adding) put.run(id, l, s.tenantId, at)
    const labels = conversationLabels(db, id)
    writeEvent(db, {
      tenantId: s.tenantId,
      conversationId: id,
      type: "conversation.labels",
      data: { conversationId: id, labels },
      at,
    })
    return { changed: true, labels }
  })
}

/** 라벨 ID 배열 칸 — 꼴 · 한 칸 안 겹침 @param {unknown} v */
const idList = (v) =>
  v === undefined ||
  (Array.isArray(v) &&
    v.length <= CHANGE_MAX &&
    v.every((x) => typeof x === "string" && LABEL_ID.test(x)) &&
    new Set(v).size === v.length)

/**
 * @param {import("express").Router} api
 * @param {{ appOrigin: string, db: () => DB, now: () => number, limiter: ReturnType<typeof import("./gate.js").createLimiter> }} o
 */
export function mountLabels(api, { appOrigin, db, now, limiter }) {
  const base = { appOrigin, db, now }
  const iso = () => new Date(now()).toISOString()
  const sessionOf = (/** @type {import("express").Request} */ req) =>
    /** @type {Session} */ (/** @type {Req} */ (req).session)
  /** 라벨 쓰기 둘이 한 통(README 정한 값) @type {{ limiter: typeof limiter, key: (req: Req) => string }} */
  const limit = { limiter, key: (req) => `label:${req.session?.tokenHash}` }

  api.get("/inbox/labels", requireSession({ db, now }), (req, res) => {
    res.set("Cache-Control", "no-store")
    res.json(listLabels(db(), sessionOf(req)))
  })

  api.post(
    "/inbox/labels",
    ...guard({
      ...base,
      auth: "session",
      limit,
      shape: { name: (v) => cleanLabelName(v) !== null },
    }),
    async (req, res) => {
      const name = /** @type {string} */ (
        cleanLabelName(/** @type {Req} */ (req).input.name)
      )
      const out = await createLabel(db(), sessionOf(req), name, iso())
      if ("limit" in out) return fail(res, 409, "limit", { scope: "tenant" })
      if ("duplicate" in out) return fail(res, 409, "duplicate")
      res.status(201).json(out.label)
    },
  )

  api.post(
    "/inbox/conversations/:id/labels",
    ...guard({
      ...base,
      auth: "session",
      limit,
      shape: { add: idList, remove: idList },
    }),
    async (req, res) => {
      const input = /** @type {Req} */ (req).input
      const add = /** @type {string[]} */ (input.add ?? [])
      const remove = /** @type {string[]} */ (input.remove ?? [])
      // 합쳐 1 – 30개 · 두 칸에 같은 ID는 틀린 꼴(어느 쪽인지 정할 수 없음)
      const bad = []
      if (!add.length && !remove.length) bad.push("add", "remove")
      if (add.length + remove.length > CHANGE_MAX) bad.push("add", "remove")
      if (add.some((l) => remove.includes(l))) bad.push("add", "remove")
      if (bad.length)
        return fail(res, 400, "invalid", { fields: [...new Set(bad)] })
      const out = await changeLabels(
        db(),
        sessionOf(req),
        String(req.params.id),
        { add, remove },
        iso(),
      )
      if (!out) return fail(res, 404, "not_found")
      if ("limit" in out)
        return fail(res, 409, "limit", { scope: "conversation" })
      res.json(out)
    },
  )
}
