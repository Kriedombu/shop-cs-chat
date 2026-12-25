// pnpm deploy:prod — 서버(Render) + 쇼핑몰 둘(Vercel) 배포(결정 D-045 K1)
//   🛑 처음 돌리는 것이 첫 배포 승인(M7) — Render 서비스가 없으면 만든다(Docker · 인스턴스 1 · 자동 배포 끔 · 환경 변수는 Dockerfile)
//   ① 배포 앞 확인: 커밋 안 한 변경 없음 · HEAD = 원격 main · 그 커밋의 CI 통과(게이트를 지난 커밋만 — A D-041과 같은 뜻)
//   ② Render: 있으면 대상과 같은지 → `deploys create --commit HEAD --wait` · 없으면 만듦(첫 배포는 Render가 main을 바로 빌드)
//      → /healthz의 커밋이 HEAD가 될 때까지
//   ③ 쇼핑몰: 테마 빌드 → 임시 폴더에 쇼핑몰 둘(위젯 서버 = 운영 주소) → `vercel deploy <폴더> --prod --project <이름>`(링크 파일이 레포에 생기지 않게 임시 폴더에서)
//      → 대상 주소가 200 · 운영 서버의 embed.js · 그 위젯
//   ④ 위젯 문서 CSP가 그 고객사 쇼핑몰 출처만(T-56) · 기록 .test-tmp/deploy-state.json
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import seed from "../../src/server/seed-data.json" with { type: "json" }
import {
  head,
  health,
  renderService,
  report,
  ROOT,
  say,
  sleep,
  STATE,
  waitHealth,
  writeState,
} from "./common.mjs"
import {
  createArgs,
  headerProblems,
  healthProblems,
  preflightProblems,
  serviceProblems,
  shopProblems,
} from "./judge.mjs"
import { failLine, parseJson, sh } from "./sh.mjs"
import { BRANCH, RENDER, REPO, SHOPS } from "./target.mjs"

const GH_REPO = REPO.replace("https://github.com/", "")

/** @returns {Promise<number>} 문제 수 */
export async function deployProd() {
  // ① 배포 앞 확인
  const commit = head()
  const dirty =
    sh("git", ["status", "--porcelain"], { cwd: ROOT }).out.trim() !== ""
  const remote = sh("git", ["ls-remote", "origin", `refs/heads/${BRANCH}`], {
    cwd: ROOT,
    timeoutMs: 60_000,
  })
  const remoteHead = remote.out.split(/\s/)[0] ?? ""
  const ciR = sh(
    "gh",
    [
      "run",
      "list",
      "-R",
      GH_REPO,
      "--commit",
      commit,
      "-L",
      "1",
      "--json",
      "status,conclusion",
    ],
    { timeoutMs: 60_000 },
  )
  /** @type {{ status: string, conclusion: string } | null} */
  let ci
  try {
    ci = ciR.code === 0 ? (parseJson(ciR.out)[0] ?? null) : null
  } catch {
    // 읽지 못한 출력은 「CI 없음」으로 — preflightProblems가 막음
    ci = null
  }
  const pre = preflightProblems({ dirty, head: commit, remoteHead, ci })
  if (report(`배포 앞 확인(HEAD ${commit.slice(0, 7)})`, pre)) return pre.length

  // ② Render
  let bad = 0
  /** @type {import("./judge.mjs").RenderService | null} */
  let svc
  try {
    svc = renderService()
  } catch (e) {
    return report("Render 서비스 목록", [
      String(/** @type {Error} */ (e).message),
    ])
  }
  let created = false
  if (!svc) {
    say("· Render 서비스 없음 — 만듦(첫 배포 · M7)")
    const c = sh("render", createArgs(RENDER, REPO, BRANCH), {
      timeoutMs: 5 * 60_000,
    })
    if (c.code !== 0)
      return report("Render 서비스 만들기", [
        failLine("render services create", c),
      ])
    try {
      svc = renderService()
    } catch (e) {
      return report("만든 서비스 다시 읽기", [
        String(/** @type {Error} */ (e).message),
      ])
    }
    if (!svc) return report("만든 서비스 다시 읽기", ["목록에 없음"])
    created = true
  }
  const sp = serviceProblems(svc, RENDER)
  if (report("Render 서비스가 대상과 같음", sp)) return sp.length
  const t0 = Date.now()
  if (!created) {
    console.log(`… Render 배포 ${commit.slice(0, 7)}(몇 분 — 빌드 · 상태 확인)`)
    const d = sh(
      "render",
      [
        "deploys",
        "create",
        svc.id,
        "--commit",
        commit,
        "--wait",
        "--confirm",
        "-o",
        "text",
      ],
      {
        timeoutMs: 30 * 60_000,
      },
    )
    if (d.code !== 0)
      return report("Render 배포", [failLine("render deploys create", d)])
  }
  const up = await waitHealth(
    RENDER.origin,
    (h) => h.status === 200 && h.body?.commit === commit,
    {
      timeoutMs: (created ? 25 : 5) * 60_000,
      everyMs: 10_000,
      what: "새 커밋이 도는 것",
    },
  )
  bad += report(
    `Render /healthz 커밋 = HEAD(${Math.round((Date.now() - t0) / 1000)}초)`,
    up.ok
      ? healthProblems(up.last.status, up.last.body, commit)
      : [
          `한도 안에 바뀌지 않음 — ${up.last.status} ${JSON.stringify(up.last.body).slice(0, 120)}`,
        ],
  )
  if (!up.ok) return bad

  // ③ 쇼핑몰
  const theme = sh(process.execPath, ["scripts/theme.mjs", "build"], {
    cwd: ROOT,
    timeoutMs: 120_000,
  })
  if (theme.code !== 0)
    return bad + report("테마 빌드", [failLine("theme build", theme)])
  const tmp = mkdtempSync(join(tmpdir(), "scs-shops-"))
  try {
    const built = sh(process.execPath, ["scripts/shop-build.mjs"], {
      cwd: ROOT,
      timeoutMs: 120_000,
      env: { ...process.env, SHOP_SERVER_ORIGIN: RENDER.origin, SHOP_OUT: tmp },
    })
    if (built.code !== 0)
      return bad + report("쇼핑몰 빌드", [failLine("shop-build", built)])
    for (const t of /** @type {const} */ (["a", "b"])) {
      const dir = join(tmp, t)
      const html = readFileSync(join(dir, "index.html"), "utf8")
      const local = shopProblems(
        200,
        html,
        RENDER.origin,
        seed.widgets[t],
        `쇼핑몰 ${t} 빌드`,
      )
      if (report(`쇼핑몰 ${t} 빌드가 운영 서버를 가리킴`, local))
        return bad + local.length
      console.log(`… Vercel 배포 ${SHOPS[t].project}`)
      const v = sh(
        "vercel",
        [
          "deploy",
          dir,
          "--prod",
          "--yes",
          "--project",
          SHOPS[t].project,
          "--create-if-missing",
          "--json",
        ],
        { cwd: tmp, timeoutMs: 10 * 60_000 },
      )
      if (v.code !== 0) {
        bad += report(`Vercel 배포 ${t}`, [failLine("vercel deploy", v)])
        continue
      }
      // 붙은 주소가 대상 주소가 될 때까지(별칭은 배포 뒤 몇 초)
      const t1 = Date.now()
      /** @type {string[]} */
      let ps = ["아직 보지 않음"]
      while (Date.now() - t1 < 120_000) {
        const res = await fetch(`${SHOPS[t].origin}/`, {
          signal: AbortSignal.timeout(15_000),
        }).catch(() => null)
        ps = res
          ? shopProblems(
              res.status,
              await res.text(),
              RENDER.origin,
              seed.widgets[t],
              SHOPS[t].origin,
            )
          : ["닿지 않음"]
        if (!ps.length) break
        await sleep(5_000)
      }
      bad += report(`쇼핑몰 ${t} 공개 주소 ${SHOPS[t].origin}`, ps)
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }

  // ④ 위젯 문서 CSP — 그 고객사 쇼핑몰 출처만
  for (const t of /** @type {const} */ (["a", "b"])) {
    const w = await fetch(`${RENDER.origin}/w/${seed.widgets[t]}`, {
      signal: AbortSignal.timeout(15_000),
    })
    bad += report(
      `위젯 문서 ${t} frame-ancestors = ${SHOPS[t].origin}`,
      headerProblems(
        w.headers,
        { kind: "widget", origins: [SHOPS[t].origin] },
        `위젯 문서 ${t}`,
      ),
    )
  }
  const now = await health(RENDER.origin)
  writeState(STATE.prod, {
    at: new Date().toISOString(),
    head: commit,
    serviceId: svc.id,
    created,
    generation: now.body?.generation ?? null,
  })
  return bad
}
