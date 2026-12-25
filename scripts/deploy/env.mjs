// pnpm deploy:env — 배포 환경 확인(결정 D-045 K2: 운영에 넣을 비밀이 없어 「비밀 넣기」가 아니라 환경 확인)
//   ① CLI 로그인(render · vercel · gh — 출력은 찍지 않음: Render whoami에 메일이 있음) ② Render 서비스가 있으면 대상과 같은지
//   ③ Dockerfile ENV = 운영 설정 · 금지 · 비밀 이름 없음 ④ 로컬 Docker 빌드 → 컨테이너(포트 4314) /healthz 200 · 커밋 · 견본 404 · 보안 머리글 · 정적 파일(테마) 200 · 캐시
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { assertPortFree } from "../lib/port-free.mjs"
import {
  head,
  renderService,
  report,
  ROOT,
  say,
  waitHealth,
} from "./common.mjs"
import {
  headerProblems,
  healthProblems,
  serviceProblems,
  STATIC_PATHS,
  staticProblems,
  statusProblems,
} from "./judge.mjs"
import { failLine, sh } from "./sh.mjs"
import { dockerEnvProblems, LOCAL_PORT, RENDER } from "./target.mjs"

const IMAGE = "shop-cs-chat:deploy-check"
const CONTAINER = "shop-cs-chat-deploy-check"

/** @returns {Promise<number>} 문제 수 */
export async function deployEnv() {
  let bad = 0
  for (const [what, cmd, args] of /** @type {const} */ ([
    ["Render CLI 로그인", "render", ["whoami", "-o", "json"]],
    ["Vercel CLI 로그인", "vercel", ["whoami"]],
    ["GitHub CLI 로그인", "gh", ["auth", "status"]],
  ])) {
    const r = sh(cmd, [...args], { timeoutMs: 60_000 })
    bad += report(what, r.code === 0 ? [] : [failLine(cmd, r)])
  }

  try {
    const s = renderService()
    if (!s) say("· Render 서비스 없음 — 첫 배포(pnpm deploy:prod)가 만듦")
    else
      bad += report("Render 서비스가 대상과 같음", serviceProblems(s, RENDER))
  } catch (e) {
    bad += report("Render 서비스 목록", [
      String(/** @type {Error} */ (e).message),
    ])
  }

  bad += report(
    "Dockerfile ENV = 운영 설정 · 금지 · 비밀 이름 없음",
    dockerEnvProblems(readFileSync(join(ROOT, "Dockerfile"), "utf8")),
  )

  const info = sh("docker", ["info", "--format", "{{.ServerVersion}}"], {
    timeoutMs: 30_000,
  })
  if (info.code !== 0)
    return (
      bad +
      report("Docker에 닿음", [
        `${failLine("docker info", info)} — Docker Desktop을 켭니다`,
      ])
    )
  try {
    await assertPortFree(LOCAL_PORT)
  } catch (e) {
    return (
      bad +
      report(`포트 ${LOCAL_PORT} 빔`, [
        String(/** @type {Error} */ (e).message),
      ])
    )
  }
  console.log("… Docker 이미지 빌드(몇 분)")
  const t0 = Date.now()
  const build = sh("docker", ["build", "-t", IMAGE, "."], {
    cwd: ROOT,
    timeoutMs: 20 * 60_000,
  })
  if (build.code !== 0)
    return bad + report("Docker 빌드", [failLine("docker build", build)])
  say(`✓ Docker 빌드 ${Math.round((Date.now() - t0) / 1000)}초`)
  const commit = head()
  sh("docker", ["rm", "-f", CONTAINER], { timeoutMs: 30_000 })
  const run = sh(
    "docker",
    [
      "run",
      "-d",
      "--rm",
      "--name",
      CONTAINER,
      "-p",
      `127.0.0.1:${LOCAL_PORT}:10000`,
      "-e",
      "PORT=10000",
      "-e",
      `RENDER_GIT_COMMIT=${commit}`,
      IMAGE,
    ],
    { timeoutMs: 60_000 },
  )
  if (run.code !== 0)
    return bad + report("컨테이너 띄우기", [failLine("docker run", run)])
  try {
    const base = `http://127.0.0.1:${LOCAL_PORT}`
    const h = await waitHealth(base, (x) => x.status === 200, {
      timeoutMs: 60_000,
      everyMs: 1_000,
      what: "컨테이너 준비",
    })
    bad += report(
      "컨테이너 /healthz 200 · 커밋 = HEAD",
      h.ok
        ? healthProblems(h.last.status, h.last.body, commit)
        : [`60초 안에 준비되지 않음(${h.last.status})`],
    )
    for (const path of ["/design/", "/public/ui/parts.js"]) {
      const r = await fetch(base + path, {
        signal: AbortSignal.timeout(10_000),
      })
      bad += report(
        `컨테이너 견본 ${path} 404`,
        statusProblems(path, r.status, null, 404),
      )
    }
    const login = await fetch(`${base}/login`, {
      signal: AbortSignal.timeout(10_000),
    })
    bad += report("컨테이너 /login 200 · 보안 머리글", [
      ...statusProblems("/login", login.status, null, 200),
      ...headerProblems(login.headers, { kind: "page" }, "/login"),
    ])
    /** @type {string[]} */
    const st = []
    for (const path of STATIC_PATHS) {
      const r = await fetch(base + path, {
        signal: AbortSignal.timeout(10_000),
      })
      st.push(...staticProblems(path, r.status, r.headers))
    }
    bad += report("컨테이너 정적 파일 200 · 매번 다시 확인(테마 빌드 포함)", st)
    const user = sh("docker", ["exec", CONTAINER, "id", "-u"], {
      timeoutMs: 30_000,
    })
    bad += report(
      "컨테이너가 root로 돌지 않음",
      user.out.trim() === "0" || user.code !== 0
        ? [`uid ${user.out.trim()}`]
        : [],
    )
  } finally {
    sh("docker", ["rm", "-f", CONTAINER], { timeoutMs: 60_000 })
  }
  return bad
}
