// 스트림 엔진(docs/spec/api.md 「SSE 공통」 · 「인박스 스트림」 · 「위젯 스트림」 · data-model.md 「이벤트 ID 확인」 · REQ-13 · REQ-15)
//   잇는 순서: ① 실시간 구독을 먼저 붙여 모아 둠 ② 읽기 연결의 한 트랜잭션에서 (ID 확인 + 저장분) 또는 (스냅샷 + 기준 ID)
//   ③ 저장분 보냄 ④ 모아 둔 것 중 마지막으로 넘긴 순번보다 큰 것만 ⑤ 실시간. 넘치면 잇지 않고 스냅샷을 다시(E45)
//   ID의 유효 · 보존은 이벤트 기록 전체로 보고, 보낼 이벤트만 보는 사람으로 거른다(T-72 · T-44)
//   읽기는 boot.openReader()의 읽기 전용 연결(WAL 읽기 트랜잭션은 첫 읽기 시점에 고정 — 결정 D-037 · README N35)
//   위젯(방문자)과 인박스(상담원)는 보는 사람(거름 · 스냅샷 · 데이터 다듬기)만 다르다(계획 R8)
import { existsSync, rmSync } from "node:fs"
import { setTimeout as wait } from "node:timers/promises"
import { compareSeq, parseEventId } from "../public/ui/event-id.js"
import {
  eventOfRow,
  PRUNE_EVERY_MS,
  pruneEvents,
  RETENTION_MS,
  subscribe,
} from "./events.js"
import { fail, requireSession, requireVisitor } from "./gate.js"
import { agentSnapshot } from "./inbox.js"
import { tenantLabels } from "./labels.js"
import { visitorMessages } from "./widget.js"

/** 모아 두는 수(연결마다 — api.md 「SSE 공통」) */
export const STREAM_BUFFER = 256
/** 연결 유지 간격(밀리초 — README N33) */
export const PING_MS = 10_000
/**
 * 연결 유지 덩이 — 위젯은 fetch로 바이트를 읽어 주석도 본다 · 인박스는 EventSource가 주석 줄을 화면에 알리지 않으므로(HTML 표준 「:」로 시작하는 줄은 버림)
 * ID 없는 이름 붙은 이벤트로 보내 25초 감시가 볼 수 있게 한다(ID가 없어 Last-Event-ID는 바뀌지 않음 · data가 비면 EventSource가 알리지 않아 `{}`)
 */
export const PING_FRAME = {
  agent: "event: ping\ndata: {}\n\n",
  visitor: ": ping\n\n",
}
/** 인박스 EventSource 다시 붙기 간격(밀리초) */
export const INBOX_RETRY_MS = 2000

/** @typedef {import("./events.js").EventRow} EventRow */

/**
 * 시험 손잡이 · 조정 값(api.md 「시험 손잡이」 — main.js가 운영이 아닐 때만 환경 변수에서 채움)
 * @typedef {object} StreamTuning
 * @property {number} [buffer] SSE_BUFFER — 모아 두는 수
 * @property {number} [retentionMs] EVENT_RETENTION_MS — 보존 기간
 * @property {string} [snapshotHold] SCS_FAULT_SNAPSHOT_HOLD — 스냅샷 읽기 트랜잭션 안(본문을 읽은 뒤 · 기준 ID를 읽기 전)에서 이 파일이 생길 때까지 붙잡음(T-66)
 * @property {string} [readGate] SCS_FAULT_READ_GATE — 이 파일이 있는 동안 구독한 뒤 · 읽기 트랜잭션을 열기 전에서 붙잡음(그사이 쓴 글이 모아 둔 것과 읽은 것 양쪽에 듦 — ④ 거름을 보는 T-112)
 * @property {string} [snapshotGate] SCS_FAULT_SNAPSHOT_GATE — 이 파일이 있는 동안 스냅샷 읽기 트랜잭션 안(본문을 읽은 뒤 · 기준 ID를 읽기 전)에서 붙잡음(구독 먼저를 보는 T-110 — 화면 시험이 고른 때에 열린 스트림만 붙잡음)
 * @property {number} [replaySlowMs] SCS_FAULT_REPLAY_SLOW — 저장분 보내기 사이마다 늦춤(T-68)
 * @property {boolean} [pruneBetween] SCS_FAULT_PRUNE_BETWEEN — ID 확인과 저장분 읽기 사이에 정리를 한 번(보존 기간을 0으로 보고 — T-74)
 * @property {boolean} [snapshotCut] SCS_FAULT_SNAPSHOT_CUT — 스냅샷 이벤트를 반쯤 쓴 뒤 끊음(T-79)
 * @property {string} [dropFile] SCS_FAULT_STREAM_DROP — 이 파일이 생기면 열린 스트림을 모두 끊고 파일을 지움(T-61 · T-78 · T-80)
 * @property {number} [retryScale] STREAM_RETRY_SCALE — 위젯 · 인박스 다시 붙기 간격 배수(0 초과 1 이하 — 「연결하지 못했습니다」 · 「실시간 연결이 되지 않습니다」까지를 시험이 짧게)
 * @property {number} [pingMs] 연결 유지 간격(환경 변수 없음 — 시험이 앱을 직접 띄울 때만)
 */

/** 방문자에게 보내는 data — message.created의 viaSuggestion 칸을 뗌(api.md 이벤트 표) @param {EventRow} e */
export function visitorData(e) {
  if (e.type !== "message.created") return e.data
  const message = /** @type {Record<string, unknown>} */ ({
    ...(e.data.message ?? {}),
  })
  delete message.viaSuggestion
  return { ...e.data, message }
}

/** 열린 스트림(로그아웃 · 끊기 손잡이가 닫음) @type {Set<{ session: string | null, end: () => void }>} */
const open = new Set()

/** 로그아웃 — 그 세션의 열린 스트림을 모두 닫음(다른 탭 포함 · api.md 「인박스 스트림」) @param {string} tokenHash */
export function endSessionStreams(tokenHash) {
  for (const s of [...open]) if (s.session === tokenHash) s.end()
}

/** 열린 스트림 수(시험이 끊긴 것을 기다릴 때) */
export const openStreamCount = () => open.size

/** @param {string} id @param {string} type @param {unknown} data */
const frame = (id, type, data) =>
  `id: ${id}\nevent: ${type}\ndata: ${JSON.stringify(data)}\n\n`

/** @param {import("node:sqlite").DatabaseSync} rd */
const lastSeqOf = (rd) => {
  const r = /** @type {{ m: number | null, p: number }} */ (
    rd
      .prepare(
        "SELECT (SELECT MAX(seq) FROM event) AS m, pruned_through AS p FROM boot WHERE id = 1",
      )
      .get()
  )
  // 모두 지워졌으면 지운 가장 큰 순번이 마지막(그 뒤 이벤트가 없음)
  return { m: Math.max(Number(r.m ?? 0), Number(r.p)), p: Number(r.p) }
}

/**
 * 이벤트 ID 확인(data-model.md 「이벤트 ID 확인」 — 꼴 → 세대 → 마지막보다 큼 → 지운 범위 → 보존 기간). 읽기 트랜잭션 안에서 부름
 * @param {import("node:sqlite").DatabaseSync} rd
 * @param {string} lastId
 * @param {string} generation
 * @param {string} cutoff 보존 기간 경계(ISO)
 * @returns {{ reason: string } | { seq: number }}
 */
export function checkEventId(rd, lastId, generation, cutoff) {
  const id = parseEventId(lastId)
  if (!id) return { reason: "snapshot_malformed" }
  if (id.generation !== generation) return { reason: "snapshot_generation" }
  const { m, p } = lastSeqOf(rd)
  if (compareSeq(id.seq, String(m)) > 0) return { reason: "snapshot_ahead" }
  const s = Number(id.seq)
  if (s < p) return { reason: "snapshot_missing" }
  // 그 뒤 이벤트가 없으면(s = m) 오래돼도 잇는다 — 조용한 30분 뒤 스냅샷이 준 기준 ID가 다시 스냅샷이 되지 않게(T-73 · data-model.md)
  if (s > 0 && s < m) {
    const row = /** @type {{ at: string } | undefined} */ (
      rd.prepare("SELECT created_at AS at FROM event WHERE seq = ?").get(s)
    )
    if (row && row.at < cutoff) return { reason: "snapshot_expired" }
  }
  return { seq: s }
}

/** 조건(파일이 생김)이 설 때까지 다시 본다 @param {string} file */
async function holdUntil(file) {
  while (!existsSync(file)) await wait(20)
}

/** 파일이 있는 동안 붙잡음(시험이 파일을 만들어 걸고 지워 풂 — 그동안 열린 스트림은 모두) @param {string} file */
async function gateWhile(file) {
  while (existsSync(file)) await wait(20)
}

/**
 * @typedef {object} Viewer
 * @property {string | null} session 로그아웃이 닫을 세션(방문자는 null)
 * @property {string} tenantId 로그 추적 칸
 * @property {string} [conversationId] 로그 추적 칸(방문자 스트림)
 * @property {number} [retry] EventSource 다시 붙기 간격
 * @property {(e: EventRow) => boolean} mine
 * @property {(e: EventRow) => unknown} data
 * @property {(rd: import("node:sqlite").DatabaseSync) => Record<string, unknown>} snapshot
 */

/**
 * @typedef {object} Engine
 * @property {string} generation
 * @property {"mock" | "live"} [aiMode] 상담원 스냅샷 머리의 AI 모드(대화 머리 「모의 분류」 · 결정 D-049 P7 — 기본 mock)
 * @property {() => import("node:sqlite").DatabaseSync} openReader
 * @property {() => import("node:sqlite").DatabaseSync} db 쓰기 연결(정리 끼워 넣기)
 * @property {() => number} now
 * @property {StreamTuning} tuning
 * @property {{ info: (event: string, msg: string, f?: Record<string, unknown>) => void, error: (event: string, msg: string, f?: Record<string, unknown>) => void }} log
 */

/**
 * 스트림 하나 — 끝날 때까지 돈다
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {Engine} g
 * @param {Viewer} v
 */
async function runStream(req, res, g, v) {
  const t = g.tuning
  const cap = t.buffer ?? STREAM_BUFFER
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Accel-Buffering": "no",
  })
  // 머리글을 바로 내보냄 — 본문을 처음 쓸 때까지 미루면 보낼 저장분이 없는 다시 붙기가 첫 핑(10초)까지 열리지 않는다
  res.flushHeaders()
  if (v.retry) res.write(`retry: ${v.retry}\n\n`)
  let closed = false
  /** @type {EventRow[] | null} 읽기 · 보내기가 끝나기 전에 온 이벤트(null이면 실시간) */
  let held = []
  let overflow = false
  /** 마지막으로 넘긴 순번(기록 전체 기준 — 보는 사람 것이 아니어도 읽어 넘긴 것) */
  let last = 0
  /** @param {number} seq @param {string} type @param {unknown} data */
  const send = (seq, type, data) =>
    res.write(frame(`${g.generation}-${seq}`, type, data))
  // ① 구독 먼저
  const stop = subscribe((e) => {
    if (closed || !v.mine(e)) return
    if (held) {
      if (held.length >= cap) overflow = true
      else held.push(e)
    } else if (e.seq > last) {
      last = e.seq
      send(e.seq, e.type, v.data(e))
    }
  })
  const pingFrame = v.session ? PING_FRAME.agent : PING_FRAME.visitor
  const ping = setInterval(() => res.write(pingFrame), t.pingMs ?? PING_MS)
  const viewer = v.session ? "agent" : "visitor"
  /** 이 스트림 줄의 추적 칸(README N63) — 세대는 로그가 채움 */
  const trace = {
    requestId: /** @type {import("./gate.js").Req} */ (req).requestId,
    tenantId: v.tenantId,
    conversationId: v.conversationId ?? null,
    generation: g.generation,
  }
  const entry = { session: v.session, end: () => res.destroy() }
  open.add(entry)
  req.on("close", () => {
    closed = true
    clearInterval(ping)
    stop()
    open.delete(entry)
    // 끊긴 스트림은 응답 finish가 나지 않아 요청 로그에 남지 않는다 — 닫힘을 따로 남김
    g.log.info("stream.closed", "스트림 닫힘", { ...trace, viewer })
  })

  /**
   * ② 한 읽기 트랜잭션
   * @param {string | null} lastId
   * @returns {Promise<{ snapshot: Record<string, unknown>, base: number, reason: string } | { rows: EventRow[], upto: number }>}
   */
  const read = async (lastId) => {
    const rd = g.openReader()
    try {
      rd.exec("BEGIN")
      const cutoff = new Date(
        g.now() - (t.retentionMs ?? RETENTION_MS),
      ).toISOString()
      const c =
        lastId == null
          ? { reason: "first" }
          : checkEventId(rd, lastId, g.generation, cutoff)
      if ("reason" in c) {
        const body = v.snapshot(rd)
        if (t.snapshotHold) await holdUntil(t.snapshotHold)
        if (t.snapshotGate) await gateWhile(t.snapshotGate)
        const base = lastSeqOf(rd).m
        rd.exec("COMMIT")
        return {
          snapshot: { generation: g.generation, ...body },
          base,
          reason: c.reason,
        }
      }
      if (t.pruneBetween)
        await pruneEvents(g.db(), new Date(g.now() + 1).toISOString())
      const rows = /** @type {any[]} */ (
        rd.prepare("SELECT * FROM event WHERE seq > ? ORDER BY seq").all(c.seq)
      ).map(eventOfRow)
      rd.exec("COMMIT")
      return { rows, upto: rows.length ? rows[rows.length - 1].seq : c.seq }
    } finally {
      rd.close()
    }
  }

  /** @type {string | null} */
  let lastId = req.get("last-event-id") ?? null
  try {
    if (t.readGate) await gateWhile(t.readGate)
    for (;;) {
      const r = await read(lastId)
      if (closed) return
      if ("snapshot" in r) {
        if (r.reason !== "first")
          g.log.info("stream.snapshot", "스냅샷 다시 줌", {
            ...trace,
            eventId: lastId,
            recoveredAt: new Date(g.now()).toISOString(),
            viewer,
            reason: r.reason,
          })
        if (t.snapshotCut) {
          const f = frame(`${g.generation}-${r.base}`, "snapshot", r.snapshot)
          // 내보낸 뒤 끊음 — 바로 끊으면 쓴 반쪽이 나가지 않는다
          res.write(f.slice(0, Math.floor(f.length / 2)), () => res.destroy())
          return
        }
        send(r.base, "snapshot", r.snapshot)
        last = r.base
      } else {
        // Last-Event-ID로 이어 줌 — 끊김 뒤 스냅샷 없이 이었는지를 로그로 볼 수 있게(브라우저가 붙이는 머리글은 화면 시험이 직접 보지 못함)
        g.log.info("stream.resumed", "저장분으로 이어 줌", {
          ...trace,
          eventId: lastId,
          recoveredAt: new Date(g.now()).toISOString(),
          viewer,
        })
        // ③ 저장분 — 늦춤 손잡이는 보내는 사이마다(그동안 온 이벤트는 held로)
        for (const e of r.rows) {
          if (closed) return
          if (!v.mine(e)) continue
          send(e.seq, e.type, v.data(e))
          if (t.replaySlowMs) await wait(t.replaySlowMs)
        }
        last = Math.max(last, r.upto)
      }
      // 넘쳤으면 잇지 않고 스냅샷을 다시(E45)
      if (overflow) {
        overflow = false
        held = []
        lastId = null
        g.log.info("stream.snapshot", "스냅샷 다시 줌", {
          ...trace,
          errorType: "snapshot_overflow",
          recoveredAt: new Date(g.now()).toISOString(),
          viewer,
        })
        continue
      }
      // ④ 모아 둔 것 중 넘긴 순번보다 큰 것만 → ⑤ 실시간
      for (const e of /** @type {EventRow[]} */ (held))
        if (e.seq > last) {
          last = e.seq
          send(e.seq, e.type, v.data(e))
        }
      held = null
      return
    }
  } catch (e) {
    g.log.error("stream.failed", "스트림을 이어 주지 못함", {
      ...trace,
      errorType: "internal",
      error: e instanceof Error ? e.message : String(e),
    })
    res.destroy()
  }
}

/**
 * @param {import("express").Router} api
 * @param {Omit<Engine, "log"> & { log?: Engine["log"] }} o
 */
export function mountStreams(api, o) {
  /** @type {Engine} */
  const g = { ...o, log: o.log ?? { info: () => {}, error: () => {} } }
  const { db, now } = g
  if (g.tuning.dropFile) {
    const file = g.tuning.dropFile
    setInterval(() => {
      if (!existsSync(file)) return
      rmSync(file, { force: true })
      for (const s of [...open]) s.end()
    }, 20).unref()
  }

  api.get("/inbox/stream", requireSession({ db, now }), (req, res) => {
    const s = /** @type {import("./gate.js").Session} */ (
      /** @type {import("./gate.js").Req} */ (req).session
    )
    // 화면이 본 상담원과 세션이 다름 — 다른 탭에서 다른 계정으로 다시 로그인해 쿠키가 바뀜(E17 · T-206)
    // 열면 옛 계정 화면에 다른 고객사 이벤트가 Last-Event-ID로 이어 붙는다 → 열지 않고 409 · 화면은 쪽을 새로 읽음
    const want = req.query.agent
    if (typeof want === "string" && want !== s.agentId)
      return fail(res, 409, "session_changed")
    void runStream(req, res, g, {
      session: s.tokenHash,
      tenantId: s.tenantId,
      retry: INBOX_RETRY_MS,
      mine: (e) => e.tenantId === s.tenantId,
      data: (e) => e.data,
      // 고객사 라벨 전부(README N47) + 대화 전부 — 같은 읽기 트랜잭션
      snapshot: (rd) => ({
        aiMode: g.aiMode ?? "mock",
        labels: tenantLabels(rd, s.tenantId),
        conversations: agentSnapshot(rd, s.tenantId, g.now()),
      }),
    })
  })

  api.get("/w/stream", requireVisitor({ db, now }), (req, res) => {
    const vis = /** @type {import("./gate.js").Visitor} */ (
      /** @type {import("./gate.js").Req} */ (req).visitor
    )
    void runStream(req, res, g, {
      session: null,
      tenantId: vis.tenantId,
      conversationId: vis.conversationId,
      mine: (e) =>
        e.scope === "visitor" && e.conversationId === vis.conversationId,
      data: visitorData,
      snapshot: (rd) => ({
        conversation: {
          id: vis.conversationId,
          messages: visitorMessages(rd, vis.conversationId),
        },
      }),
    })
  })
}

/**
 * 환경 변수 → 조정 값 · 시험 손잡이(api.md 「시험 손잡이」). 운영(NODE_ENV=production)에서는 읽지 않는다(T-06)
 * @param {Record<string, string | undefined>} env
 * @returns {{ stream: StreamTuning, retentionMs: number, pruneEveryMs: number, eventInsertFault: string | null, webhookFault: import("./webhook.js").WebhookFault, widgetOpenLimit: number | undefined }}
 */
export function tuningFromEnv(env) {
  const none = {
    stream: {},
    retentionMs: RETENTION_MS,
    pruneEveryMs: PRUNE_EVERY_MS,
    eventInsertFault: null,
    webhookFault: {},
    widgetOpenLimit: undefined,
  }
  if (env.NODE_ENV === "production") return none
  /** @param {string} k */
  const num = (k) => {
    const v = env[k]
    if (v == null || v === "") return undefined
    const n = Number(v)
    if (!Number.isInteger(n) || n < 1) throw new Error(`${k} 값이 틀림: ${v}`)
    return n
  }
  /** @param {string} k */
  const hold = (k) => {
    const v = env[k]
    if (!v) return undefined
    if (!v.startsWith("hold:")) throw new Error(`${k} 값이 틀림: ${v}`)
    return v.slice("hold:".length)
  }
  /** @param {string} k */
  const gate = (k) => {
    const v = env[k]
    if (!v) return undefined
    if (!v.startsWith("gate:")) throw new Error(`${k} 값이 틀림: ${v}`)
    return v.slice("gate:".length)
  }
  /** @param {string} k */
  const on = (k) => {
    const v = env[k]
    if (!v) return false
    if (v !== "1") throw new Error(`${k} 값이 틀림: ${v}`)
    return true
  }
  const retentionMs = num("EVENT_RETENTION_MS") ?? RETENTION_MS
  /** @type {StreamTuning} */
  const stream = { retentionMs }
  const buffer = num("SSE_BUFFER")
  if (buffer) stream.buffer = buffer
  const snapshotHold = hold("SCS_FAULT_SNAPSHOT_HOLD")
  if (snapshotHold) stream.snapshotHold = snapshotHold
  const readGate = gate("SCS_FAULT_READ_GATE")
  if (readGate) stream.readGate = readGate
  const snapshotGate = gate("SCS_FAULT_SNAPSHOT_GATE")
  if (snapshotGate) stream.snapshotGate = snapshotGate
  const replaySlowMs = num("SCS_FAULT_REPLAY_SLOW")
  if (replaySlowMs) stream.replaySlowMs = replaySlowMs
  if (on("SCS_FAULT_PRUNE_BETWEEN")) stream.pruneBetween = true
  if (on("SCS_FAULT_SNAPSHOT_CUT")) stream.snapshotCut = true
  const dropFile = hold("SCS_FAULT_STREAM_DROP")
  if (dropFile) stream.dropFile = dropFile
  const scale = env.STREAM_RETRY_SCALE
  if (scale) {
    const n = Number(scale)
    if (!(n > 0 && n <= 1))
      throw new Error(`STREAM_RETRY_SCALE 값이 틀림: ${scale}`)
    stream.retryScale = n
  }
  return {
    stream,
    retentionMs,
    pruneEveryMs: num("EVENT_PRUNE_MS") ?? PRUNE_EVERY_MS,
    eventInsertFault: env.SCS_FAULT_EVENT_INSERT || null,
    // 웹훅 손잡이(B8 — T-99 · T-100)
    webhookFault: {
      ...(on("SCS_FAULT_WEBHOOK_MID") ? { mid: true } : {}),
      ...(on("SCS_FAULT_WEBHOOK_DROP") ? { drop: true } : {}),
    },
    // 위젯 새 대화 · 되찾기 빈도 한도(IP마다 1분 · 기본 10) — 한 서버에서 새 대화를 많이 여는 화면 시험이 같은 IP 창에 몰려 429가 나지 않게(결정 D-043)
    widgetOpenLimit: num("SCS_WIDGET_OPEN_LIMIT"),
  }
}
