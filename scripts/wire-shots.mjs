// 디자인 게이트 ② 와이어프레임 — /design/wire/wire.html?id=<화면 ID>(LAYOUT_PREVIEW=1)를 360 · 768 · 1280으로 찍는다(결정 D-027)
// 먼저 `pnpm build`(테마 CSS). 사용: `pnpm wire:shots [화면 ID …]` → docs/wire/<ID>-<폭>.webp + docs/wire/results.json(WebP 품질 75 — 309장을 PNG로 두면 약 83MB라 공개 레포에 무거움 · 글은 또렷함)
//   검사: 가로 스크롤 · 렌더 검사(kriedombu-ui checkRender — 글꼴은 시안 단계에서 정하므로 빼고 셈) · 격자 마지막 줄이 덜 찬 묶음 · 화면 데이터 빠짐 · 데이터 오류(없는 바탕 · 영역 이름)
//   · 배치(낱말 넘침 — 칸이 좁아 글자가 한 자씩 꺾임 · 창이 첫 화면 · 화면 폭 밖 · 창 잘림 · 창이 틀 밖 · 창이 여는 단추를 덮음 · 한 열이 가운데가 아님) · 강조 없음(세 폭 어디에도 그 화면 ID의 부분이 안 보임)
//   하나라도 있으면 종료 1. 화면 ID를 주면 그 화면만 찍고 results.json은 그 화면만 고쳐 쓴다
import { spawn } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { checkRender } from "kriedombu-ui/testing"
import { launch, openPage } from "../test/e2e/browser.mjs"
import { assertPortFree } from "./lib/port-free.mjs"
import { stopProc } from "./lib/stop-proc.mjs"

const ROOT = join(import.meta.dirname, "..")
const OUT = join(ROOT, "docs/wire")
const DATA = join(ROOT, "src/design/wire/screens.json")
// 견본 찍기 포트 — 서버 4310 · 쇼핑몰 4311 · 4312 · 시험 4320-4339와 겹치지 않음(결정 D-010 · D-027)
const PORT = 4319
const BASE = `http://127.0.0.1:${PORT}`
const WIDTHS = [360, 768, 1280]
const HEIGHT = 800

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
  const dir = mkdtempSync(join(tmpdir(), "scs-wire-"))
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
    const r = await fetch(`${BASE}/design/wire/screens.json`).catch(() => null)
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

async function main() {
  /** @type {{ screens: { id: string }[] }} */
  const data = JSON.parse(await readFile(DATA, "utf8"))
  const only = process.argv.slice(2)
  const unknown = only.filter((id) => !data.screens.some((s) => s.id === id))
  if (unknown.length) throw new Error(`screens.json에 없는 ID: ${unknown}`)
  const screens = only.length
    ? data.screens.filter((s) => only.includes(s.id))
    : data.screens
  if (!only.length) await rm(OUT, { recursive: true, force: true })
  await mkdir(OUT, { recursive: true })

  /** @type {Record<string, unknown>[]} */
  let results = []
  if (only.length)
    results = JSON.parse(
      await readFile(join(OUT, "results.json"), "utf8").catch(() => "[]"),
    ).filter((/** @type {{ screen: string }} */ r) => !only.includes(r.screen))

  const server = await startServer()
  const browser = await launch()
  try {
    for (const s of screens)
      for (const width of WIDTHS) {
        const page = await openPage(browser)
        await page.setViewport({ width, height: HEIGHT })
        await page.emulateMediaFeatures([
          { name: "prefers-reduced-motion", value: "reduce" },
        ])
        const url = `${BASE}/design/wire/wire.html?id=${encodeURIComponent(s.id)}`
        const res = await page.goto(url, { waitUntil: "networkidle0" })
        if (res?.status() !== 200) throw new Error(`${url} → ${res?.status()}`)
        await page.waitForSelector("#wire:not([aria-busy])")
        const state = await page.evaluate(() => ({
          missing: document.querySelector("#wire[data-missing]") !== null,
          // 데이터 오류(없는 바탕 · 없는 영역 이름) — wire.js가 #wire[data-errors]에 적음
          errors:
            document.querySelector("#wire")?.getAttribute("data-errors") ?? "",
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          // 격자 마지막 줄이 덜 찬 묶음 — 칸 수가 열 수로 나누어떨어지지 않음
          orphans: [...document.querySelectorAll(".w-body, .w-row")]
            .filter((g) => getComputedStyle(g).display === "grid")
            .map((g) => ({
              cols: getComputedStyle(g)
                .gridTemplateColumns.split(" ")
                .filter(Boolean).length,
              // 흐름 밖(absolute · fixed — 768 서랍 등)은 격자 칸을 차지하지 않으므로 세지 않음
              n: [...g.children].filter((c) => {
                const cs = getComputedStyle(c)
                return (
                  cs.display !== "none" &&
                  !["absolute", "fixed"].includes(cs.position)
                )
              }).length,
            }))
            .filter((g) => g.cols > 1 && g.n > 1 && g.n % g.cols !== 0)
            .map((g) => `${g.n}/${g.cols}`),
          ...(() => {
            /** @param {Element} e */
            const seen = (e) => {
              const r = e.getBoundingClientRect()
              return r.width > 0 && r.height > 0
            }
            /** @param {Element} e */
            const nameOf = (e) =>
              e.querySelector(".w-n")?.textContent ?? e.className
            /** @type {string[]} */
            const layout = []
            // 낱말 넘침 — 칸이 좁아 낱말 하나가 칸 폭에 안 들어감(글자가 한 자씩 꺾임). 낱말 안에서 꺾지 않게 하고 재어 봄
            const probe = document.createElement("style")
            probe.textContent =
              ".w-r, .w-r * { overflow-wrap: normal !important; word-break: keep-all !important; }"
            document.head.append(probe)
            for (const box of document.querySelectorAll(".w-r"))
              if (
                [...box.querySelectorAll(":scope > .w-n, :scope > .w-b")].some(
                  (t) => seen(t) && t.scrollWidth > t.clientWidth + 1,
                )
              )
                layout.push(`낱말 넘침 ${nameOf(box)}`)
            probe.remove()
            // 창 자리 — 여는 영역(from)에 붙지 않은 창은 첫 화면 안 · 붙은 창은 여는 영역을 덮지 않음 · 모두 화면 폭 안
            const from = [...document.querySelectorAll("[data-n]")].find(
              (e) =>
                e instanceof HTMLElement &&
                e.style.getPropertyValue("anchor-name") === "--w-from",
            )
            for (const w of document.querySelectorAll(".w-win")) {
              if (!seen(w)) continue
              const r = w.getBoundingClientRect()
              const anchored =
                w.closest(".w-ov")?.hasAttribute("data-from") &&
                from &&
                seen(from)
              if (r.left < -1 || r.right > innerWidth + 1)
                layout.push(`창 화면 밖 ${w.getAttribute("aria-label")}`)
              // 창 잘림 — 창 안 부분이 창 안 스크롤에 숨음(그림에 안 보임) · 창이 틀 아래로 넘침(덮개 밖)
              if (w.scrollHeight > w.clientHeight + 1)
                layout.push(`창 잘림 ${w.getAttribute("aria-label")}`)
              const fr = w.closest(".w-frame")?.getBoundingClientRect()
              if (fr && r.bottom > fr.bottom + 1)
                layout.push(`창 틀 밖 ${w.getAttribute("aria-label")}`)
              if (!anchored && r.top >= innerHeight)
                layout.push(`창 첫 화면 밖 ${w.getAttribute("aria-label")}`)
              if (anchored && from) {
                const a = from.getBoundingClientRect()
                const x = Math.min(r.right, a.right) - Math.max(r.left, a.left)
                const y = Math.min(r.bottom, a.bottom) - Math.max(r.top, a.top)
                if (x > 2 && y > 2)
                  layout.push(`여는 단추 가림 ${nameOf(from)}`)
              }
            }
            // 한 열 가운데 — 폭을 정한 쪽 · 포털 · 로그인 틀의 열 묶음은 좌우 여백이 같음
            const frame = document.querySelector(".w-frame")
            if (
              frame instanceof HTMLElement &&
              (frame.dataset.width ||
                ["portal", "login"].includes(frame.dataset.frame ?? ""))
            ) {
              const cols = [
                ...document.querySelectorAll(".w-frame > .w-body > .w-col"),
              ].filter(seen)
              const rail = document.querySelector(".w-frame > .w-rail")
              const f = frame.getBoundingClientRect()
              const left =
                rail && seen(rail) ? rail.getBoundingClientRect().right : f.left
              if (cols.length) {
                const l = Math.min(
                  ...cols.map((c) => c.getBoundingClientRect().left),
                )
                const rr = Math.max(
                  ...cols.map((c) => c.getBoundingClientRect().right),
                )
                if (Math.abs(l - left - (f.right - rr)) > 2)
                  layout.push("가운데 아님")
              }
            }
            const shown =
              [...document.querySelectorAll("[data-mark], .w-win")].some(
                seen,
              ) || document.querySelector(".w-frame[data-whole]") !== null
            return { layout, shown }
          })(),
        }))
        const check = await checkRender(target(page), {
          maxPrimary: 2,
          font: false,
        })
        const file = `${fileId(s.id)}-${width}.webp`
        await page.screenshot({
          path: join(OUT, file),
          type: "webp",
          quality: 75,
          fullPage: true,
        })
        const horizontalScroll = state.scrollWidth > state.clientWidth
        results.push({
          screen: s.id,
          width,
          file,
          missing: state.missing,
          errors: state.errors,
          horizontalScroll,
          orphans: state.orphans,
          layout: state.layout,
          shown: state.shown,
          violations: check.violations.length,
          rules: [...new Set(check.violations)],
        })
        console.log(
          `${file} 가로 스크롤 ${horizontalScroll ? "있음" : "0"} · 검사 ${check.violations.length} · 덜 찬 줄 ${state.orphans.length} · 배치 ${state.layout.length}${state.layout.length ? ` (${state.layout.join(" · ")})` : ""}${state.missing ? " · 데이터 없음" : ""}${state.errors ? ` · 데이터 오류 ${state.errors}` : ""}`,
        )
        await page.close()
      }
  } finally {
    await browser.close()
    await server.stop()
  }
  results.sort((a, b) =>
    String(a.screen) === String(b.screen)
      ? Number(a.width) - Number(b.width)
      : String(a.screen).localeCompare(String(b.screen), "en", {
          numeric: true,
        }),
  )
  await writeFile(
    join(OUT, "results.json"),
    JSON.stringify(results, null, 2) + "\n",
  )
  // 강조 없음 — 세 폭 어디에서도 그 화면 ID의 부분(강조 · 창 · 바탕 전체)이 보이지 않음
  const unmarked = screens
    .map((s) => s.id)
    .filter((id) => !results.some((r) => r.screen === id && r.shown))
  if (unmarked.length) console.error(`강조 없음: ${unmarked.join(" ")}`)
  const bad = results.filter(
    (r) =>
      r.missing ||
      r.errors ||
      r.horizontalScroll ||
      r.violations ||
      /** @type {string[]} */ (r.orphans).length ||
      /** @type {string[]} */ (r.layout ?? []).length ||
      unmarked.includes(String(r.screen)),
  )
  if (bad.length) {
    console.error(`문제 ${bad.length}건 — docs/wire/results.json`)
    process.exitCode = 1
  } else console.log(`통과 — 화면 ${screens.length} × 폭 ${WIDTHS.length}`)
}

await main()
