// 잠듦 모사 시험 앞단(T-115 · 원문 9번 「서버가 잠드는 경우」 · exceptions.md E81 · E84 · README N62 · 결정 D-044 P3 · P4)
//   Render 무료 앞단처럼: 브라우저 요청을 실제 서버 프로세스(test/helpers/server.mjs)로 넘기고, **들어오는 요청**만 세는 무요청 타이머가 차면 잠든다.
//   서버가 보내는 것(핑 · 이벤트)은 타이머를 늦추지 않는다(E84 — 연결 유지 신호로 깨워 둘 수 없음 · 첫날 실측: SSE를 열어 둬도 901초에 끊김).
//   잠들 때 열린 응답을 ① 끊음(cut — 첫날 실측) 또는 ② 조용함(silent — 연결은 열어 둔 채 더 넘기지 않음 · 받는 쪽 25초 감시가 알아채야 함)으로 두고 서버 프로세스를 끝낸다.
//   잠든 뒤 첫 요청이 새 프로세스를 띄운다(새 세대 · 새 파일 — 첫날 실측 「깨어남도 파일이 사라짐」). 깨어나는 동안 요청을 붙잡아 둔다(wakeDelayMs — Render 약 13.5초를 시험은 짧게).
//   앱에는 잠듦 손잡이가 없다(옛 SCS_FAULT_SLEEP을 바꿈 — 실제 프로세스가 멈췄다 새로 뜨는 것을 흉내).
//   시간 재기(무요청 타이머 · 깨어나는 붙잡기)는 앞단이 흉내 내는 시계라 시험 위생 ③(고정 시간 기다린 뒤 읽기)의 대상이 아니다 — 위생 검사가 이 파일만 뺀다
import http from "node:http"
import { assertPortFree } from "../../scripts/lib/port-free.mjs"
import { startServer } from "./server.mjs"

/**
 * @typedef {"cut" | "silent"} SleepMode
 * @typedef {{ res: import("node:http").ServerResponse, frozen: boolean }} Flow
 */

/**
 * @param {{ port: number, backendPort: number, env: Record<string, string>, idleMs?: number | null, idleMode?: SleepMode, wakeDelayMs?: number }} o
 *   port 브라우저가 붙는 앞단(서버 출처 APP_ORIGIN과 같아야 함) · backendPort 실제 서버 · idleMs 무요청 타이머(null이면 fallAsleep으로만)
 */
export async function startSleepProxy(o) {
  await assertPortFree(o.port)
  /** @type {Awaited<ReturnType<typeof startServer>> | null} */
  let backend = await startServer({ port: o.backendPort, env: o.env })
  await backend.waitEvent("boot.api_open")
  /** 지나간 서버 세대(처음 것부터) @type {string[]} */
  const generations = [generationOf(backend)]
  let idle = { ms: o.idleMs ?? null, mode: o.idleMode ?? "cut" }
  /** @type {Promise<void> | null} */
  let waking = null
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer
  /** @type {Set<Flow>} */
  const flows = new Set()
  const stats = {
    inbound: 0,
    /** 마지막 들어온 요청 뒤 서버가 내보낸 바이트(핑 · 이벤트) — 이것이 있어도 잠들어야 함 */
    outboundSinceInbound: 0,
    /** 잠들 때 그 값(시험이 「핑이 흐르는데 잠듦」을 단언) @type {number[]} */
    outboundAtSleep: [],
    sleeps: 0,
    wakes: 0,
  }
  const agent = new http.Agent({ keepAlive: false })

  const arm = () => {
    clearTimeout(timer)
    if (idle.ms !== null && backend)
      timer = setTimeout(() => void fallAsleep(idle.mode), idle.ms)
  }

  /** 잠듦 — 열린 응답을 끊거나 멈춘 채 두고 서버 프로세스를 끝냄 @param {SleepMode} mode */
  async function fallAsleep(mode) {
    clearTimeout(timer)
    if (!backend) return
    stats.sleeps++
    stats.outboundAtSleep.push(stats.outboundSinceInbound)
    for (const f of flows)
      if (mode === "cut") f.res.socket?.destroy()
      else f.frozen = true
    const b = backend
    backend = null
    await b.stop()
  }

  /** 깨어남 — 한 번만(그사이 온 요청은 같은 약속을 기다림) */
  function wake() {
    waking ??= (async () => {
      if (o.wakeDelayMs) await new Promise((r) => setTimeout(r, o.wakeDelayMs))
      const b = await startServer({ port: o.backendPort, env: o.env })
      // 듣기 시작하면 넘김 — 채우기 동안은 서버가 503(D-008 · Render도 프로세스가 듣기 시작한 뒤의 응답은 앱 몫)
      await b.waitEvent("boot.listen")
      backend = b
      stats.wakes++
      const g = await generationAfter(b)
      generations.push(g)
      waking = null
    })()
    return waking
  }

  const server = http.createServer(async (req, res) => {
    stats.inbound++
    stats.outboundSinceInbound = 0
    if (!backend) await wake()
    arm()
    /** @type {Flow} */
    const flow = { res, frozen: false }
    flows.add(flow)
    res.on("close", () => flows.delete(flow))
    const up = http.request(
      {
        host: "127.0.0.1",
        port: o.backendPort,
        method: req.method,
        path: req.url,
        headers: req.headers,
        agent,
      },
      (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers)
        res.flushHeaders()
        r.on("data", (/** @type {Buffer} */ chunk) => {
          if (flow.frozen) return
          stats.outboundSinceInbound += chunk.length
          res.write(chunk)
        })
        r.on("end", () => {
          if (!flow.frozen) res.end()
        })
        r.on("error", () => {
          if (!flow.frozen) res.socket?.destroy()
        })
      },
    )
    up.on("error", () => {
      if (flow.frozen) return
      if (!res.headersSent) res.writeHead(502).end()
      else res.socket?.destroy()
    })
    req.pipe(up)
    // 브라우저가 끊으면 서버 쪽도 끊음(EventSource 닫기 · 감시가 끊음)
    res.on("close", () => up.destroy())
  })
  await new Promise((r) =>
    server.listen(o.port, "127.0.0.1", () => r(undefined)),
  )
  arm()

  return {
    url: `http://127.0.0.1:${o.port}`,
    stats,
    generations,
    /** 지금 서버(잠들었으면 null) */
    get backend() {
      return backend
    },
    fallAsleep,
    /** 조용히 멈춘 연결(T-110 — 서버는 그대로 · 지금 열린 응답만 더 넘기지 않음 · 받는 쪽 25초 감시가 알아채야 함) */
    stall() {
      for (const f of flows) f.frozen = true
    },
    /** 무요청 타이머를 바꿈(null이면 끔) @param {number | null} ms @param {SleepMode} [mode] */
    setIdle(ms, mode = "cut") {
      idle = { ms, mode }
      arm()
    },
    async stop() {
      clearTimeout(timer)
      for (const f of flows) f.res.socket?.destroy()
      server.closeAllConnections()
      await new Promise((r) => server.close(() => r(undefined)))
      agent.destroy()
      await waking
      await backend?.stop()
      backend = null
    },
  }
}

/** 서버 로그의 세대 @param {Awaited<ReturnType<typeof startServer>>} b */
function generationOf(b) {
  const g = b.lines.find((l) => l.event === "boot.generation")?.generation
  if (typeof g !== "string") throw new Error("세대 줄이 없음")
  return g
}

/** 세대 줄이 나올 때까지(새 프로세스) @param {Awaited<ReturnType<typeof startServer>>} b */
async function generationAfter(b) {
  await b.waitEvent("boot.generation")
  return generationOf(b)
}
