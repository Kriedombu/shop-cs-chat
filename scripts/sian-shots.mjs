// 디자인 게이트 ④ 시안 — /design/sian/sian.html(LAYOUT_PREVIEW=1)을 화면 × 시안 × 폭 × 상태 × 밝음/어두움 모두 그려 검사한다(결정 D-029)
// 먼저 `pnpm build`(테마 CSS) · `pnpm sian:data`(상태 · 아이콘). 사용: `pnpm sian:shots [화면 ID …]`
//   축 좁히기(환경 변수): SIAN_S=a,b · SIAN_W=360,1280 · SIAN_THEME=light · SIAN_STATES=<상태 이름,…> · SIAN_SHOTS=base(기본 — 기본 상태만 그림) | all | none
//   검사: 데이터 오류(모르는 꼴 · 없는 부품 · 없는 아이콘 · 없는 from — sian.js가 #sian[data-errors]에 적음) · 가로 스크롤 · 값 아닌 글([object …] · undefined · NaN) · 같은 글 띠 두 번
//   · 렌더 검사(kriedombu-ui checkRender — 겹친 판 · 주 동작 수 · 글꼴 Pretendard · 잘린 글 · 크기 0 상자) · 배치(와이어프레임과 같은 함수 — 낱말 넘침 · 창 자리 · 가운데)
//   그림은 .shots/sian/<ID>-<시안>-<폭>-<밝음|어두움>.webp(git 밖), 결과는 docs/sian/results.json(문제만 · 축마다 센 수). 하나라도 있으면 종료 1
//   results.json은 이번 실행이 덮은 칸의 문제만 바꿔 쓴다(축 · 화면 ID로 좁혀도) · covered = 폭/테마마다 모든 화면 · 시안 · 상태를 마지막으로 잰 시각
import { spawn } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { checkRender } from "kriedombu-ui/testing"
import { launch, openPage } from "../test/e2e/browser.mjs"
import { contrastCheck } from "./lib/contrast-check.mjs"
import { layoutCheck } from "./lib/layout-check.mjs"
import { assertPortFree } from "./lib/port-free.mjs"
import { shoot } from "./lib/shoot.mjs"
import { stopProc } from "./lib/stop-proc.mjs"

const ROOT = join(import.meta.dirname, "..")
const SHOTS = join(ROOT, ".shots/sian")
const OUT = join(ROOT, "docs/sian")
// 시안 찍기 포트 — 서버 4310 · 쇼핑몰 4311 · 4312 · 와이어프레임 4319 · 시험 4320-4349와 겹치지 않음(결정 D-010 · D-029 · D-040)
const PORT = 4317
const BASE = `http://127.0.0.1:${PORT}`
const HEIGHT = 800
// 고른 시안(M4-④ 「시안C」 · 결정 D-030) — 그려진 글 대비 검사(D5 · 결정 D-031)는 이 시안의 칸에서만 한다
const CHOSEN = "c"

/** @param {string} name @param {string[]} all */
function axis(name, all) {
  const v = process.env[name]
  if (!v) return all
  const pick = v.split(",").map((x) => x.trim())
  const bad = pick.filter((x) => !all.includes(x))
  if (bad.length) throw new Error(`${name}에 없는 값: ${bad.join(" ")}`)
  return pick
}

/** @param {import("puppeteer").Page} page */
function target(page) {
  /** @type {import("kriedombu-ui/testing").EvaluatePage} */
  const t = {
    evaluate: (fn, arg) =>
      /** @type {Promise<any>} */ (page.evaluate(/** @type {any} */ (fn), arg)),
  }
  return t
}

async function startServer() {
  await assertPortFree(PORT)
  const dir = mkdtempSync(join(tmpdir(), "scs-sian-"))
  const proc = spawn(process.execPath, ["src/server/main.js"], {
    cwd: ROOT,
    stdio: ["ignore", "ignore", "pipe"],
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: "127.0.0.1",
      LAYOUT_PREVIEW: "1",
      SCS_DB_PATH: join(dir, "db.sqlite"),
    },
  })
  let stderr = ""
  proc.stderr?.on("data", (d) => (stderr += String(d)))
  const end = Date.now() + 30000
  for (;;) {
    if (proc.exitCode !== null)
      throw new Error(`서버가 끝남(${proc.exitCode}) ${stderr.slice(0, 500)}`)
    const r = await fetch(`${BASE}/design/sian/parts.json`).catch(() => null)
    if (r?.status === 200) break
    if (r?.status === 404)
      throw new Error("견본이 404 — LAYOUT_PREVIEW가 서버에 닿지 않음")
    if (Date.now() > end) throw new Error("30초 안에 뜨지 않음")
    await new Promise((res) => setTimeout(res, 200))
  }
  return {
    stop: async () => {
      await stopProc(proc)
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

/** @param {string} id */
const fileId = (id) => id.replace(/[^A-Za-z0-9.-]/g, "_")

/**
 * @typedef {{ screen: string, s: string, width: number, state: string, theme: string, problems: string[] }} Problem
 */

async function main() {
  /** @type {{ screens: { id: string }[] }} */
  const data = JSON.parse(
    await readFile(join(ROOT, "src/design/wire/screens.json"), "utf8"),
  )
  /** @type {{ states: string[], sian: Record<string, unknown> }} */
  const parts = JSON.parse(
    await readFile(join(ROOT, "src/design/sian/parts.json"), "utf8"),
  )
  const only = process.argv.slice(2)
  const unknown = only.filter((id) => !data.screens.some((s) => s.id === id))
  if (unknown.length) throw new Error(`screens.json에 없는 ID: ${unknown}`)
  const screens = (
    only.length ? data.screens.filter((s) => only.includes(s.id)) : data.screens
  ).map((s) => s.id)
  const looks = axis("SIAN_S", Object.keys(parts.sian))
  const widths = axis("SIAN_W", ["360", "768", "1280"]).map(Number)
  const themes = axis("SIAN_THEME", ["light", "dark"])
  const states = axis("SIAN_STATES", parts.states)
  const shots = axis("SIAN_SHOTS", ["base", "all", "none"])[0] ?? "base"

  if (!only.length) await rm(SHOTS, { recursive: true, force: true })
  await mkdir(SHOTS, { recursive: true })
  await mkdir(OUT, { recursive: true })

  /** @type {Problem[]} */
  const problems = []
  let count = 0
  const started = Date.now()
  const server = await startServer()
  const browser = await launch()
  try {
    // 폭마다 페이지 하나 — 셋을 함께 돌린다(새로 불러오지 않고 sianRender로 다시 그림)
    await Promise.all(
      widths.map(async (width) => {
        const page = await openPage(browser)
        await page.setViewport({ width, height: HEIGHT })
        await page.emulateMediaFeatures([
          { name: "prefers-reduced-motion", value: "reduce" },
        ])
        const url = `${BASE}/design/sian/sian.html?id=${encodeURIComponent(screens[0] ?? "SH-1")}`
        const res = await page.goto(url, { waitUntil: "networkidle0" })
        if (res?.status() !== 200) throw new Error(`${url} → ${res?.status()}`)
        await page.waitForSelector("#sian:not([aria-busy])")
        await page.evaluate(() => document.fonts.ready.then(() => undefined))
        for (const id of screens)
          for (const s of looks)
            for (const theme of themes)
              for (const state of states) {
                const state0 = await page.evaluate(
                  (o) => {
                    const w = /** @type {any} */ (window)
                    w.sianRender(o)
                    const root = document.getElementById("sian")
                    return {
                      errors: root?.getAttribute("data-errors") ?? "",
                      missing: root?.hasAttribute("data-missing") ?? false,
                      scrollWidth: document.documentElement.scrollWidth,
                      clientWidth: document.documentElement.clientWidth,
                      // 값이 아닌 것을 글로 쓴 흔적(부품 객체 · 빠진 칸) — 글 · 칸 이름(data-h) · 이름표(aria-label)
                      junk: [
                        root?.textContent ?? "",
                        ...[
                          ...(root?.querySelectorAll(
                            "[data-h], [aria-label], [title]",
                          ) ?? []),
                        ].flatMap((e) => [
                          e.getAttribute("data-h") ?? "",
                          e.getAttribute("aria-label") ?? "",
                          e.getAttribute("title") ?? "",
                        ]),
                      ]
                        .join("\n")
                        .match(/\[object \w+\]|\bundefined\b|\bNaN\b/g),
                      // 같은 글의 안내 띠가 한 화면에 둘(자동 상태 띠 + 상태 조건 영역 등)
                      twice: (() => {
                        const seen = new Set()
                        const dup = new Set()
                        for (const t of root?.querySelectorAll(
                          ".s-banner .s-bt2",
                        ) ?? []) {
                          const k = (t.textContent ?? "").trim()
                          if (seen.has(k)) dup.add(k)
                          seen.add(k)
                        }
                        return [...dup]
                      })(),
                    }
                  },
                  { id, s, theme, state, mark: false },
                )
                const placed = await page.evaluate(layoutCheck, {
                  mode: /** @type {const} */ ("sian"),
                })
                const check = await checkRender(target(page), {
                  maxPrimary: 2,
                })
                const contrast =
                  s === CHOSEN
                    ? await page.evaluate(contrastCheck)
                    : { low: [], unknown: [] }
                /** @type {string[]} */
                const found = []
                if (state0.missing) found.push("데이터 없음")
                if (state0.errors) found.push(`데이터 오류 ${state0.errors}`)
                if (state0.scrollWidth > state0.clientWidth)
                  found.push("가로 스크롤")
                if (state0.twice.length)
                  found.push(`같은 띠 두 번 ${state0.twice.join(" · ")}`)
                if (state0.junk)
                  found.push(
                    `값 아닌 글 ${[...new Set(state0.junk)].join(" · ")}`,
                  )
                found.push(...placed.layout.map((x) => `배치 ${x}`))
                found.push(...check.violations.map((x) => `검사 ${x}`))
                found.push(...contrast.low, ...contrast.unknown)
                count++
                if (found.length)
                  problems.push({
                    screen: id,
                    s,
                    width,
                    state,
                    theme,
                    problems: found,
                  })
                if (
                  shots === "all" ||
                  (shots === "base" && state === parts.states[0])
                ) {
                  const name =
                    shots === "all"
                      ? `${fileId(id)}-${s}-${width}-${theme}-${parts.states.indexOf(state)}.webp`
                      : `${fileId(id)}-${s}-${width}-${theme}.webp`
                  await shoot(page, () =>
                    page.screenshot({
                      path: join(SHOTS, name),
                      type: "webp",
                      quality: 75,
                      fullPage: true,
                    }),
                  )
                }
              }
        await page.close()
      }),
    )
  } finally {
    await browser.close()
    await server.stop()
  }

  /** @param {Problem} a @param {Problem} b */
  const order = (a, b) =>
    a.screen.localeCompare(b.screen, "en", { numeric: true }) ||
    a.s.localeCompare(b.s) ||
    a.width - b.width ||
    a.theme.localeCompare(b.theme) ||
    parts.states.indexOf(a.state) - parts.states.indexOf(b.state)
  // 결과 — 이번 실행이 덮은 칸(화면 × 시안 × 폭 × 테마 × 상태)의 문제만 바꾸고 나머지는 앞 결과를 둔다(한 번에 다 돌면 Claude 도구 시간 한도를 넘어 폭마다 나눠 돎).
  // 폭 · 테마마다 「모든 화면 · 시안 · 상태를 마지막으로 잰 시각」(covered)을 적어, 결과가 어느 칸까지 덮었는지 보인다
  /** @type {{ problems: Problem[], covered?: Record<string, string> }} */
  const prev = JSON.parse(
    await readFile(join(OUT, "results.json"), "utf8").catch(
      () => '{"problems":[]}',
    ),
  )
  /** @param {Problem} p */
  const inRun = (p) =>
    screens.includes(p.screen) &&
    looks.includes(p.s) &&
    widths.includes(p.width) &&
    themes.includes(p.theme) &&
    states.includes(p.state)
  const all = [...prev.problems.filter((p) => !inRun(p)), ...problems].sort(
    order,
  )
  const covered = { ...(prev.covered ?? {}) }
  const whole =
    screens.length === data.screens.length &&
    looks.length === Object.keys(parts.sian).length &&
    states.length === parts.states.length
  if (whole)
    for (const w of widths)
      for (const t of themes) covered[`${w}/${t}`] = new Date().toISOString()
  // 레포 서식(prettier)으로 써서 서식 검사가 결과 파일을 다시 쓰게 하지 않는다
  const { format } = await import("prettier")
  await writeFile(
    join(OUT, "results.json"),
    await format(
      JSON.stringify({
        axes: {
          screens: data.screens.length,
          sian: Object.keys(parts.sian),
          widths: [360, 768, 1280],
          themes: ["light", "dark"],
          states: parts.states,
        },
        covered: Object.fromEntries(Object.entries(covered).sort()),
        problems: all,
      }),
      { parser: "json" },
    ),
  )
  // 이번 실행의 문제 전체(축을 좁힌 실행도) — git 밖
  await writeFile(
    join(SHOTS, "last.json"),
    JSON.stringify(problems.sort(order), null, 2) + "\n",
  )
  const sec = Math.round((Date.now() - started) / 1000)
  for (const p of problems.sort(order).slice(0, 60))
    console.error(
      `${p.screen} ${p.s} ${p.width} ${p.theme} ${p.state}: ${p.problems.join(" · ")}`,
    )
  if (problems.length > 60) console.error(`… 그 밖 ${problems.length - 60}건`)
  if (problems.length) {
    console.error(
      `문제 ${problems.length}건 / 그림 ${count} · ${sec}초 — docs/sian/results.json`,
    )
    process.exitCode = 1
  } else
    console.log(
      `통과 — 그림 ${count}(화면 ${screens.length} × 시안 ${looks.length} × 폭 ${widths.length} × ${themes.length} × 상태 ${states.length}) · ${sec}초`,
    )
}

await main()
