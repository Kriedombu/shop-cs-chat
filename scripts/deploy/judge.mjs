// 배포 판정 — 순수 함수만(결정 D-045 K5 · test/unit/deploy-judge.test.mjs가 견본과 위반 주입으로 봄)
//   바깥 명령 · 네트워크는 env · prod · check가 부르고, 받은 값이 맞는지는 여기서만 가린다(거짓 초록을 막는 판정 한 곳)
//   돌려주는 값: 문제 목록(빈 배열이면 통과) — 줄마다 사람이 고칠 곳을 알 수 있게
import { SECURITY_HEADERS, widgetCsp } from "../../src/server/pages.js"

/**
 * @typedef {{ id: string, name: string, type?: string, autoDeploy?: string, suspended?: string,
 *   serviceDetails?: { runtime?: string, plan?: string, region?: string, numInstances?: number, url?: string, healthCheckPath?: string } }} RenderService
 * @typedef {typeof import("./target.mjs").RENDER} RenderTarget
 */

/**
 * `render services -o json`의 목록에서 이름이 같은 서비스(없으면 null · 둘 이상이면 던짐)
 * @param {unknown} list @param {string} name @returns {RenderService | null}
 */
export function findService(list, name) {
  if (!Array.isArray(list)) throw new Error("서비스 목록이 배열이 아님")
  const hits = list
    .map((x) => /** @type {{ service?: RenderService }} */ (x)?.service)
    .filter((s) => s?.name === name)
  if (hits.length > 1) throw new Error(`이름이 같은 서비스가 ${hits.length}개`)
  return hits[0] ?? null
}

/**
 * 있는 서비스가 대상(K1)과 같은지 — 다르면 줄마다
 * @param {RenderService} s @param {RenderTarget} t @returns {string[]}
 */
export function serviceProblems(s, t) {
  const d = s.serviceDetails ?? {}
  /** @type {[string, unknown, unknown][]} */
  const want = [
    ["종류", s.type, "web_service"],
    ["런타임", d.runtime, "docker"],
    ["지역", d.region, t.region],
    ["요금제", d.plan, t.plan],
    ["인스턴스 수", d.numInstances, t.instances],
    ["자동 배포", s.autoDeploy, "no"],
    ["상태 확인 경로", d.healthCheckPath, t.healthPath],
    ["주소", d.url, t.origin],
    ["멈춤", s.suspended, "not_suspended"],
  ]
  return want
    .filter(([, got, exp]) => got !== exp)
    .map(([what, got, exp]) => `Render ${what}: ${String(got)} ≠ ${exp}`)
}

/**
 * 서비스를 처음 만들 때의 인자(K1 — 자동 배포 끔 · 환경 변수는 Dockerfile에 있어 넣지 않음)
 * @param {RenderTarget} t @param {string} repo @param {string} branch
 */
export const createArgs = (t, repo, branch) => [
  "services",
  "create",
  "--name",
  t.name,
  "--type",
  "web_service",
  "--runtime",
  "docker",
  "--repo",
  repo,
  "--branch",
  branch,
  "--region",
  t.region,
  "--plan",
  t.plan,
  "--num-instances",
  String(t.instances),
  "--health-check-path",
  t.healthPath,
  "--auto-deploy=false",
  "--confirm",
  "-o",
  "json",
]

/**
 * 배포 앞 확인 — 커밋 안 한 변경 없음 · HEAD가 원격 main과 같음 · 그 커밋의 CI가 통과
 * @param {{ dirty: boolean, head: string, remoteHead: string, ci: { status: string, conclusion: string } | null }} o
 */
export function preflightProblems(o) {
  /** @type {string[]} */
  const out = []
  if (o.dirty) out.push("커밋 안 한 변경이 있음 — 배포는 커밋한 것만")
  if (!o.head || o.head !== o.remoteHead)
    out.push(
      `HEAD(${o.head.slice(0, 7)})가 원격 main(${o.remoteHead.slice(0, 7)})과 다름 — push 뒤에`,
    )
  if (!o.ci) out.push("그 커밋의 CI 실행이 없음")
  else if (o.ci.status !== "completed")
    out.push(`그 커밋의 CI가 아직 끝나지 않음(${o.ci.status})`)
  else if (o.ci.conclusion !== "success")
    out.push(`그 커밋의 CI가 통과가 아님(${o.ci.conclusion})`)
  return out
}

/**
 * /healthz 응답 — 200 · 준비 끝 · 도는 커밋(있으면 HEAD와 같음)
 * @param {number} status @param {any} body @param {string | null} head
 */
export function healthProblems(status, body, head) {
  /** @type {string[]} */
  const out = []
  if (status !== 200) out.push(`/healthz ${status}`)
  if (body?.state !== "ready") out.push(`/healthz state ${body?.state}`)
  if (head && body?.commit !== head)
    out.push(
      `/healthz commit ${String(body?.commit).slice(0, 7)} ≠ HEAD ${head.slice(0, 7)}`,
    )
  return out
}

/**
 * 보안 머리글(T-56) — 화면 · API는 SECURITY_HEADERS 그대로 · 위젯 문서는 그 고객사 출처만 frame-ancestors + no-store
 * @param {Headers} h @param {{ kind: "page" | "api" } | { kind: "widget", origins: string[] }} want @param {string} where
 */
export function headerProblems(h, want, where) {
  /** @type {string[]} */
  const out = []
  const csp =
    want.kind === "widget"
      ? widgetCsp(want.origins)
      : SECURITY_HEADERS["Content-Security-Policy"]
  if (h.get("content-security-policy") !== csp)
    out.push(
      `${where}: CSP가 코드와 다름(${String(h.get("content-security-policy")).slice(0, 80)}…)`,
    )
  if (h.get("x-content-type-options") !== "nosniff")
    out.push(`${where}: X-Content-Type-Options 없음`)
  if (h.get("referrer-policy") !== "no-referrer")
    out.push(`${where}: Referrer-Policy ${h.get("referrer-policy")}`)
  if (want.kind === "widget" && !/no-store/.test(h.get("cache-control") ?? ""))
    out.push(`${where}: Cache-Control에 no-store 없음`)
  return out
}

/**
 * 쇼핑몰 쪽 — 200 · 위젯 스크립트가 운영 서버를 가리킴 · 그 고객사 위젯
 * @param {number} status @param {string} html @param {string} server @param {string} widgetId @param {string} where
 */
export function shopProblems(status, html, server, widgetId, where) {
  /** @type {string[]} */
  const out = []
  if (status !== 200) out.push(`${where}: ${status}`)
  if (!html.includes(`${server}/embed.js`))
    out.push(`${where}: 위젯 스크립트가 ${server}/embed.js가 아님`)
  if (!html.includes(`data-widget="${widgetId}"`))
    out.push(`${where}: 위젯 식별자 ${widgetId} 없음`)
  if (/http:\/\//.test(html.replace(/http:\/\/www\.w3\.org[^"]*/g, "")))
    out.push(`${where}: http:// 주소가 섞임(혼합 콘텐츠)`)
  return out
}

/**
 * 앞단 겹 수(K3) — 손님이 X-Forwarded-For를 보내지 않은 요청에 앞단이 붙인 항목 수 = 맞는 TRUST_PROXY
 * @param {number | null} count @param {number} trustProxy
 */
export function trustProxyProblems(count, trustProxy) {
  if (count === null)
    return ["요청 줄을 Render 로그에서 찾지 못함 — TRUST_PROXY를 재지 못함"]
  if (count !== trustProxy)
    return [
      `TRUST_PROXY ${trustProxy} ≠ 잰 앞단 수 ${count} — Dockerfile · target.mjs를 ${count}로 고치고 다시 배포`,
    ]
  return []
}

/**
 * 다시 배포 전후(D5) — 세대가 바뀌고 커밋이 HEAD
 * @param {{ generation: string, commit: string | null } | null} before @param {{ generation: string, commit: string | null }} after @param {string} head
 */
export function redeployProblems(before, after, head) {
  /** @type {string[]} */
  const out = []
  if (!before) out.push("배포 앞 기록(check:deploy before)이 없음")
  else if (before.generation === after.generation)
    out.push(`세대가 그대로(${after.generation}) — 새 프로세스가 아님`)
  if (after.commit !== head)
    out.push(`도는 커밋 ${String(after.commit).slice(0, 7)} ≠ HEAD`)
  return out
}

/**
 * 기대한 응답 상태 · 오류 코드(D3 · D6)
 * @param {string} what @param {number} status @param {any} body @param {number} want @param {string} [code]
 */
export function statusProblems(what, status, body, want, code) {
  if (status !== want) return [`${what}: ${status} ≠ ${want}`]
  if (code && body?.error !== code)
    return [`${what}: 오류 코드 ${body?.error} ≠ ${code}`]
  return []
}

/**
 * 실행기 요약 줄 — 문제가 없으면 「✓」 하나 · 있으면 「✗」 줄마다
 * @param {string} what @param {string[]} problems
 */
export const lines = (what, problems) =>
  problems.length ? problems.map((p) => `✗ ${what} — ${p}`) : [`✓ ${what}`]

/** 화면이 부르는 정적 파일(테마는 Docker 빌드 때 만듦 — git 밖) */
export const STATIC_PATHS = [
  "/theme.css",
  "/tokens.css",
  "/ui/parts.css",
  "/app/inbox.js",
  "/app/lib.js",
]

/**
 * 정적 파일(배포 뒤 점검 — 정적 경로 · 캐시) — 200 · 해시 없는 이름이라 오래 저장하면 다시 배포 뒤 낡은 파일이 남음 → 매번 다시 확인(max-age=0 · no-cache · no-store)
 * @param {string} path @param {number} status @param {Headers} h
 */
export function staticProblems(path, status, h) {
  /** @type {string[]} */
  const out = []
  if (status !== 200) out.push(`${path}: ${status}`)
  const cc = h.get("cache-control") ?? ""
  if (!/max-age=0\b|no-cache|no-store/.test(cc))
    out.push(
      `${path}: Cache-Control「${cc}」 — 다시 배포 뒤 낡은 파일이 남을 수 있음`,
    )
  return out
}

/**
 * Render 로그 출력(JSON — 꼴을 아직 재지 않음)에서 앱이 찍은 줄(log.js 한 줄 JSON)만 — 문자열을 모두 훑어 event가 있는 객체로 읽히는 것
 * @param {unknown} v
 * @returns {Array<Record<string, any>>}
 */
export function appLines(v) {
  /** @type {Array<Record<string, any>>} */
  const out = []
  /** @param {unknown} x */
  const walk = (x) => {
    if (typeof x === "string") {
      const i = x.indexOf("{")
      if (i < 0) return
      try {
        walk(JSON.parse(x.slice(i)))
      } catch {
        // 앱 줄이 아님(Render 빌드 · 플랫폼 줄)
      }
    } else if (Array.isArray(x)) x.forEach(walk)
    else if (x && typeof x === "object") {
      if (typeof (/** @type {any} */ (x).event) === "string")
        out.push(/** @type {Record<string, any>} */ (x))
      else Object.values(x).forEach(walk)
    }
  }
  walk(v)
  return out
}

/**
 * render logs -o json의 표준 출력 — 한 덩어리 JSON이든 줄마다 JSON이든(꼴을 아직 재지 않음)
 * @param {string} out
 */
export function logOutputLines(out) {
  try {
    return appLines(JSON.parse(out))
  } catch {
    return appLines(out.split("\n"))
  }
}

/**
 * K3 — 이 요청 ID의 api.request 줄의 xffCount(없으면 null)
 * @param {Array<Record<string, any>>} lines @param {string} requestId
 */
export function xffOf(lines, requestId) {
  const l = lines.find(
    (x) => x.event === "api.request" && x.requestId === requestId,
  )
  const n = l?.xffCount ?? l?.detail?.xffCount
  return typeof n === "number" ? n : null
}

/**
 * D4 — 오류 수준 앱 줄(확인이 일부러 낸 거절은 info — 오류 수준은 서버 잘못뿐)
 * @param {Array<Record<string, any>>} lines
 */
export const errorLines = (lines) =>
  lines
    .filter((l) => l.level === "error")
    .map((l) => `${l.t ?? "?"} ${l.event} ${String(l.msg ?? "").slice(0, 80)}`)
