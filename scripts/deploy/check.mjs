// pnpm check:deploy <꼴> — 공개 주소 확인(결정 D-045 K4 · 데모 A 11번 항목과 같은 뜻 — T-46 · T-56 · T-115 · T-120 – T-123)
//   before   배포 앞 세대 · 커밋 기록(서비스가 없으면 「첫 배포 전」) — D5 다시 배포 전후의 앞쪽
//   after    배포 뒤 전부: /healthz · D5 · 정적 파일 · HTTP 확인(probe) · Chrome(제3자 쿠키 막음) 대화 흐름 둘 · 허용 목록 밖 쪽
//            · 브라우저 점검 목록 × 엔진 셋(scripts/browser-check — Playwright)
//            · K3 앞단 수(Render 로그) · D4 오류 줄 0 · 마지막에 꾸민 X-Forwarded-For 빈도 한도(로그인이 1분 막힘)
//   restart  Render 다시 시작 — 열린 인박스 · 위젯이 어떻게 되는지 1–2초마다 적음(T-123)
//   redeploy 같은 커밋 다시 배포 — 앞과 같음 + 세대 바뀜 · 낡은 정적 파일 404 없음(T-123 · D5)
//   sleep    요청을 보내지 않고 최대 25분 — 잠들면 깨어난 뒤까지 · 안 잠들면 그대로 기록(T-115 · T-123)
//   local    배포 전 판정 장치 확인 — 로컬 서버(4314) · 로컬 쇼핑몰 둘(4311 · 4312)에 after의 Render 밖 몫(K3 · D4 · D5 뺌)
//            위반 주입: DEPLOY_LOCAL_SERVER_ENV='{"LAYOUT_PREVIEW":"1"}' 같은 JSON을 서버 환경에 더함(시험 손잡이 — 운영과 무관)
//   기록: .test-tmp/deploy-ops.json(restart · redeploy · sleep 때의 줄 — 재현 기록에 옮김)
import { randomUUID } from "node:crypto"
import { join } from "node:path"
import seed from "../../src/server/seed-data.json" with { type: "json" }
import { launch } from "../../test/e2e/browser.mjs"
import { runChecklist } from "../browser-check/run.mjs"
import { cleanup } from "../../test/helpers/cleanup.mjs"
import { startServer } from "../../test/helpers/server.mjs"
import { shopOrigin, startShops } from "../../test/helpers/shop.mjs"
import {
  head,
  health,
  readState,
  renderService,
  report,
  ROOT,
  say,
  sleep,
  STATE,
  waitHealth,
  writeState,
} from "./common.mjs"
import { conversationFlow, offListFlow, watchers } from "./flows.mjs"
import {
  errorLines,
  healthProblems,
  logOutputLines,
  redeployProblems,
  STATIC_PATHS,
  staticProblems,
  trustProxyProblems,
  xffOf,
} from "./judge.mjs"
import { call, probe } from "./probe.mjs"
import { failLine, sh } from "./sh.mjs"
import {
  LOCAL_BACK_PORT,
  LOCAL_PORT,
  RENDER,
  SHOPS,
  TRUST_PROXY,
} from "./target.mjs"
import { startTlsFront } from "./tls-front.mjs"

/** @typedef {import("./probe.mjs").Base} Base */

/** @type {Base} */
export const PROD_BASE = {
  server: RENDER.origin,
  shops: { a: SHOPS.a.origin, b: SHOPS.b.origin },
}
const OPS = join(ROOT, ".test-tmp/deploy-ops.json")
const ready = (/** @type {{ status: number, body: any }} */ h) =>
  h.status === 200 && h.body?.state === "ready"
const firstLine = (/** @type {unknown} */ e) =>
  String(/** @type {Error} */ (e)?.message ?? e).split("\n")[0]

/**
 * Render 로그 → 앱 줄(꼴을 아직 재지 않음 — 읽지 못하면 던짐)
 * @param {string} id @param {string[]} args
 */
function renderLogs(id, args) {
  const r = sh(
    "render",
    ["logs", "-r", id, "-o", "json", "--confirm", ...args],
    { timeoutMs: 90_000 },
  )
  if (r.code !== 0) throw new Error(failLine("render logs", r))
  return logOutputLines(r.out)
}

/** 배포 앞 기록 @returns {Promise<number>} */
async function before() {
  const at = new Date().toISOString()
  const svc = renderService()
  if (!svc) {
    writeState(STATE.before, { service: false, at })
    say(
      "· Render 서비스 없음 — 첫 배포 전(다시 배포 전후는 redeploy 꼴에서 잼)",
    )
    return 0
  }
  const h = await waitHealth(RENDER.origin, ready, {
    timeoutMs: 180_000,
    what: "서버 깨우기",
  })
  if (!h.ok)
    return report("배포 앞 /healthz", [
      `3분 안에 준비되지 않음(${h.last.status})`,
    ])
  writeState(STATE.before, {
    service: true,
    at,
    generation: h.last.body?.generation ?? null,
    commit: h.last.body?.commit ?? null,
  })
  say(
    `✓ 배포 앞 기록 — 세대 ${h.last.body?.generation} · 커밋 ${String(h.last.body?.commit).slice(0, 7)}`,
  )
  return 0
}

/**
 * 꾸민 X-Forwarded-For로 빈도 한도를 피하지 못함 — 로그인을 꾸민 주소마다 다르게 25번(한도 20 · 1분) · 429가 나야 맞음
 * @param {Base} base
 */
export async function forgedXffProblems(base) {
  for (let i = 1; i <= 25; i++) {
    const r = await call(base, "/api/session", {
      method: "POST",
      body: { account: seed.agents.a.account },
      // 문서용 주소 대역(TEST-NET-3)
      headers: { "x-forwarded-for": `203.0.113.${i}` },
    })
    if (r.status === 429) return { problems: [], tries: i }
    if (r.status !== 200)
      return { problems: [`로그인 ${i}번째 ${r.status}`], tries: i }
  }
  return {
    problems: [
      "꾸민 X-Forwarded-For 25번 모두 200 — 빈도 한도가 꾸민 주소를 따름(TRUST_PROXY가 앞단 수보다 큼)",
    ],
    tries: 25,
  }
}

/**
 * 배포 뒤 전부 — 로컬 서버에 돌릴 때는 render: false · secure: false(K3 · D4 · D5는 Render 몫)
 * @param {Base} base @param {{ secure: boolean, render: boolean }} o
 * @returns {Promise<number>}
 */
export async function after(base, o) {
  const started = new Date()
  let bad = 0
  /** @type {string[]} */
  const changed = []
  const commit = o.render ? head() : null
  const h = await waitHealth(base.server, ready, {
    timeoutMs: 180_000,
    what: "서버 깨우기",
  })
  bad += report(
    "/healthz 200 · 준비 · 커밋 = HEAD",
    healthProblems(h.last.status, h.last.body, commit),
  )
  if (o.render && commit) {
    const b = readState(STATE.before)
    if (b?.service === false)
      say(
        "· D5 다시 배포 전후 — 첫 배포라 앞 세대가 없음(check:deploy redeploy에서 잼)",
      )
    else
      bad += report(
        "D5 배포 전후 세대가 바뀜 · 커밋 = HEAD",
        redeployProblems(
          b,
          { generation: h.last.body?.generation, commit: h.last.body?.commit },
          commit,
        ),
      )
  }
  /** @type {string[]} */
  const st = []
  for (const path of STATIC_PATHS) {
    const r = await fetch(base.server + path, {
      signal: AbortSignal.timeout(20_000),
    })
    st.push(...staticProblems(path, r.status, r.headers))
  }
  bad += report("정적 파일 200 · 매번 다시 확인(테마 빌드 포함)", st)

  const p = await probe(base, { secure: o.secure })
  bad += report(
    "HTTP 확인(D1 · D3 · D6 · T-56 머리글 · T-121 견본 404 · 웹훅 서명 · 모의 채널)",
    p.problems,
  )
  for (const n of p.notes) say(`· ${n}`)
  changed.push(...p.changed)

  const browser = await launch({
    blockThirdPartyCookies: true,
    acceptInsecureCerts: Boolean(base.selfSigned),
  })
  try {
    for (const t of /** @type {const} */ (["a", "b"])) {
      const f = await conversationFlow(browser, base, t, o.secure)
      bad += report(
        `D2 · T-46 쇼핑몰 ${t} 위젯 → 인박스(SSE) → 상담원 답 → 위젯(제3자 쿠키 막음 · 콘솔 · 요청)`,
        f.problems,
      )
      for (const n of f.notes) say(`· ${n}`)
      changed.push(...f.changed)
    }
    bad += report(
      "T-121 · T-37 허용 목록 밖 쪽 — 틀이 막힘 · embed.js가 iframe을 뗌",
      await offListFlow(browser, base).catch((e) => [firstLine(e)]),
    )
  } finally {
    await cleanup({ note: say }, [["브라우저 닫기", () => browser.close()]])
  }

  // 브라우저 점검 목록 자동 몫 × 엔진 셋(결정 D-047 — 배포 전은 local · 배포 뒤는 공개 주소)
  const bc = await runChecklist(base, {
    secure: o.secure,
    dir: join(ROOT, `.test-tmp/browser-check-${o.render ? "prod" : "local"}`),
    say,
  })
  bad += report(
    "브라우저 점검 목록 × 엔진 셋(Chromium · Firefox · WebKit)",
    bc.problems,
  )
  changed.push(...bc.changed)

  if (o.render) {
    const svc = renderService()
    if (!svc) bad += report("Render 로그", ["서비스를 찾지 못함"])
    else {
      // K3 — 손님이 X-Forwarded-For를 보내지 않은 요청 하나 → 그 요청 ID의 줄에서 앞단이 붙인 항목 수
      const rid = randomUUID()
      await call(base, "/api/session", { headers: { "x-request-id": rid } })
      /** @type {number | null} */
      let count = null
      let why = ""
      const t0 = Date.now()
      while (count === null && Date.now() - t0 < 120_000) {
        await sleep(10_000)
        try {
          count = xffOf(
            renderLogs(svc.id, [
              "--text",
              rid,
              "--start",
              started.toISOString(),
            ]),
            rid,
          )
        } catch (e) {
          why = firstLine(e)
        }
      }
      bad += report(
        `K3 TRUST_PROXY ${TRUST_PROXY} = 잰 앞단 수`,
        why && count === null ? [why] : trustProxyProblems(count, TRUST_PROXY),
      )
      if (count !== null) say(`· K3 잰 앞단 수 ${count}`)
      // D4 — 확인을 시작한 뒤 오류 수준 앱 줄 0(확인이 일부러 낸 거절은 info)
      try {
        const lines = renderLogs(svc.id, [
          "--start",
          started.toISOString(),
          "--limit",
          "1000",
        ])
        say(`· D4 읽은 앱 줄 ${lines.length}`)
        bad += report(
          "D4 확인하는 동안 오류 수준 서버 줄 0",
          lines.length
            ? errorLines(lines)
            : ["앱 줄을 하나도 읽지 못함 — Render 로그 꼴 확인 필요"],
        )
      } catch (e) {
        bad += report("D4 확인하는 동안 오류 수준 서버 줄 0", [firstLine(e)])
      }
    }
  }

  // 마지막 — 로그인이 1분 막힘
  const x = await forgedXffProblems(base)
  bad += report(
    `빈도 한도는 꾸민 X-Forwarded-For로 피하지 못함(${x.tries}번째에 429)`,
    x.problems,
  )
  changed.push(`로그인 세션 최대 ${x.tries}개(빈도 한도 확인)`)
  say(`· 바꾼 자료 ${changed.length}건 — ${changed.join(" · ")}`)
  return bad
}

/**
 * 다시 시작 · 다시 배포 · 잠듦 — 열린 인박스 A · 쇼핑몰 A 위젯의 모습이 바뀔 때마다 한 줄(T-123)
 * @param {"restart" | "redeploy" | "sleep"} kind @param {Base} base
 * @returns {Promise<number>}
 */
export async function operate(kind, base) {
  const svc = renderService()
  if (!svc) return report(`${kind}`, ["Render 서비스 없음 — 배포 뒤에 돌림"])
  const h0 = await waitHealth(base.server, ready, {
    timeoutMs: 180_000,
    what: "서버 깨우기",
  })
  if (!h0.ok) return report(`${kind} 앞 /healthz`, [`${h0.last.status}`])
  const gen0 = h0.last.body?.generation
  const commit0 = h0.last.body?.commit
  let bad = 0
  /** @type {string[]} */
  const notes = []
  /** @type {Array<Record<string, unknown>>} */
  const timeline = []
  const browser = await launch()
  try {
    const w = await watchers(browser, base, true)
    const t0 = Date.now()
    let prev = ""
    /** @param {string} server */
    const mark = async (server) => {
      const s = await w.snap()
      const key = `${s.path} ${s.ended} ${s.band} ${s.widget} ${server}`
      if (key !== prev) {
        const row = { s: Math.round((Date.now() - t0) / 1000), ...s, server }
        timeline.push(row)
        say(
          `· ${row.s}초 인박스 ${s.path}${s.ended ? "(ended=1)" : ""} 띠 ${s.band} · 위젯 ${s.widget} · 서버 ${server}`,
        )
        prev = key
      }
      return s
    }
    await mark("앞 세대")
    if (kind === "restart") {
      const r = sh("render", ["restart", svc.id, "--confirm"], {
        timeoutMs: 120_000,
      })
      if (r.code !== 0)
        bad += report("render restart", [failLine("render restart", r)])
    } else if (kind === "redeploy") {
      const r = sh(
        "render",
        [
          "deploys",
          "create",
          svc.id,
          "--commit",
          head(),
          "--confirm",
          "-o",
          "json",
        ],
        { timeoutMs: 120_000 },
      )
      if (r.code !== 0)
        bad += report("render deploys create", [
          failLine("render deploys create", r),
        ])
    }
    let gen1 = gen0
    let commit1 = commit0
    let changedAt = -1
    const limitMs = { restart: 600_000, redeploy: 1_500_000, sleep: 1_500_000 }[
      kind
    ]
    for (;;) {
      const el = Date.now() - t0
      let server = "(요청 안 함)"
      if (kind !== "sleep") {
        const h = await health(base.server)
        if (h.body?.generation) {
          gen1 = h.body.generation
          commit1 = h.body.commit
        }
        server =
          `${h.status} ${h.body?.state ?? ""} ${gen1 === gen0 ? "앞 세대" : "새 세대"}`.trim()
      }
      const s = await mark(server)
      if (
        changedAt < 0 &&
        (s.band !== "live" ||
          s.widget !== "live" ||
          !s.path.startsWith("/inbox"))
      )
        changedAt = el
      const settled = s.path.startsWith("/login") && s.widget === "lost"
      if (settled && (kind === "sleep" || gen1 !== gen0)) break
      if (kind === "sleep" && changedAt < 0 && el > limitMs) {
        notes.push(
          "25분 동안 열린 쪽의 모습이 바뀌지 않음 — 잠들지 않았거나 잠든 것을 알아채지 못함(그대로 기록)",
        )
        break
      }
      if (changedAt >= 0 && el - changedAt > 300_000 && kind === "sleep") {
        bad += report("잠듦 뒤 모습", [
          "바뀐 뒤 5분 안에 인박스 다시 로그인 · 위젯 「복구되지 않음」에 닿지 않음",
        ])
        break
      }
      if (kind !== "sleep" && el > limitMs) {
        bad += report(`${kind} 뒤 모습`, [
          `${Math.round(limitMs / 60_000)}분 안에 새 세대 · 인박스 다시 로그인 · 위젯 「복구되지 않음」이 모두 서지 않음`,
        ])
        break
      }
      await sleep(kind === "sleep" ? 10_000 : 1_500)
    }
    if (kind === "sleep" && changedAt >= 0) {
      const h = await waitHealth(base.server, ready, {
        timeoutMs: 180_000,
        what: "깨어남",
      })
      gen1 = h.last.body?.generation ?? gen1
      if (gen1 === gen0)
        notes.push(
          "깨어난 뒤에도 세대가 같음 — 잠들지 않고 연결만 끊겼을 수 있음",
        )
    }
    if (kind === "redeploy")
      bad += report(
        "D5 다시 배포 — 세대 바뀜 · 커밋 = HEAD",
        redeployProblems(
          { generation: gen0, commit: commit0 },
          { generation: gen1, commit: commit1 },
          head(),
        ),
      )
    // 서버가 내려간 동안의 5xx · 끊긴 요청은 기대한 것 — 기록만. 정적 파일 404 · 잡지 못한 쪽 오류는 문제
    for (const b of w.bad()) {
      if (/정적 파일 404|쪽 오류/.test(b)) bad += report(`${kind} 중 쪽`, [b])
      else notes.push(b)
    }
    for (const n of notes) say(`· ${n}`)
    await w.close()
  } catch (e) {
    bad += report(kind, [firstLine(e)])
  } finally {
    await cleanup({ note: say }, [["브라우저 닫기", () => browser.close()]])
  }
  const ops = readState(OPS) ?? []
  ops.push({ kind, at: new Date().toISOString(), gen0, timeline, notes })
  writeState(OPS, ops)
  return bad
}

/** 로컬 쇼핑몰 포트(개발 포트 — D-010) */
const LOCAL_SHOP_PORTS = { a: 4311, b: 4312 }

/** 배포 전 판정 장치 확인 @returns {Promise<number>} */
async function local() {
  // 브라우저 · 확인 요청은 HTTPS 앞단(LOCAL_PORT)으로 — 세션 쿠키 __Host- · Secure를 엔진 셋이 같은 조건으로 받게(tls-front.mjs)
  const server = `https://127.0.0.1:${LOCAL_PORT}`
  const extra = JSON.parse(process.env.DEPLOY_LOCAL_SERVER_ENV ?? "{}")
  if (Object.keys(extra).length)
    say(`· 위반 주입 — 서버 환경에 ${Object.keys(extra).join(" · ")}`)
  // node fetch(HTTP 확인 · 만든 대화 닫기)가 자체 서명 인증서를 받게 — 이 꼴 동안만 · 상대는 127.0.0.1의 앞단뿐(끝나면 되돌림)
  const tlsBefore = process.env.NODE_TLS_REJECT_UNAUTHORIZED
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"
  /** @type {Awaited<ReturnType<typeof startTlsFront>> | null} */
  let front = null
  /** @type {Awaited<ReturnType<typeof startServer>> | null} */
  let sv = null
  /** @type {Awaited<ReturnType<typeof startShops>> | null} */
  let shops = null
  try {
    front = await startTlsFront({
      port: LOCAL_PORT,
      target: `http://127.0.0.1:${LOCAL_BACK_PORT}`,
    })
    sv = await startServer({
      port: LOCAL_BACK_PORT,
      env: {
        APP_ORIGIN: server,
        SHOP_ORIGINS_A: shopOrigin("a", LOCAL_SHOP_PORTS.a),
        SHOP_ORIGINS_B: shopOrigin("b", LOCAL_SHOP_PORTS.b),
        ...extra,
      },
    })
    await sv.waitEvent("boot.api_open")
    shops = await startShops({
      server,
      shops: [
        { key: "a", port: LOCAL_SHOP_PORTS.a },
        { key: "b", port: LOCAL_SHOP_PORTS.b },
      ],
    })
    // secure: false — 쇼핑몰 쪽은 로컬 http라 혼합 콘텐츠 · http 요청 줄은 운영(after)에서만 봄
    return await after(
      {
        server,
        shops: { a: shops.url.a, b: shops.url.b },
        selfSigned: true,
      },
      { secure: false, render: false },
    )
  } finally {
    await cleanup({ note: say }, [
      ["쇼핑몰 닫기", () => shops?.stop()],
      ["서버 끄기", () => sv?.stop()],
      ["HTTPS 앞단 닫기", () => front?.stop()],
    ])
    if (tlsBefore === undefined) delete process.env.NODE_TLS_REJECT_UNAUTHORIZED
    else process.env.NODE_TLS_REJECT_UNAUTHORIZED = tlsBefore
  }
}

/** @param {string | undefined} mode @returns {Promise<number>} */
export async function checkDeploy(mode) {
  if (mode === "before") return before()
  if (mode === "local") return local()
  if (mode === "after") return after(PROD_BASE, { secure: true, render: true })
  if (mode === "restart" || mode === "redeploy" || mode === "sleep")
    return operate(mode, PROD_BASE)
  return report("check:deploy", [
    `꼴을 모름(${mode}) — before · after · restart · redeploy · sleep · local`,
  ])
}
