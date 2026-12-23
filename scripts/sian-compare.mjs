// 디자인 게이트 ④ 부품 대조 — 직접 만든 시안 부품과 kriedombu-ui 같은 역할 부품을 같은 폭 · 같은 글로 나란히 찍고 간격을 잰다(공통 디자인 규칙 4 · 결정 D-029)
// 짝 계약: src/design/sian/gallery.json(역할 · 폭 · 부품). 우리 쪽: /design/sian/gallery.html?s=<시안>(LAYOUT_PREVIEW=1 — 이 스크립트가 띄움)
// kui 쪽: 레포 밖 기준 앱(데모 A의 node_modules로 kriedombu-ui 실제 부품을 그리는 Next 앱). KUI_REF_URL(기본 http://127.0.0.1:4351)에 닿지 않으면
//   KUI_REF_DIR(기준 앱 폴더)을 받아 이 스크립트가 개발 서버를 띄우고 끝에 끈다(기다리는 자식 프로세스 — 백그라운드가 아님)
//   기준 앱은 /?density=&radius=&theme=에서 역할마다 [data-role=<id>]를 그리고, /measure-sel.json에 역할 → 잴 본체 선택자를 준다
//   $portal(메뉴 · 달력 — 몸 아래 포털)은 ?only=<id>로 하나만 띄워 문서 기준으로 · $overlays(창 6)는 /overlays?id=<id>
//   기준 앱은 React가 붙은 뒤 <html data-kui-ready>를 단다 — 붙지 않은 채(서버 HTML만) 재면 메뉴 · 달력이 닫혀 있고 동작이 빠진다(그때는 멈춤)
// 우리 쪽 잴 본체는 gallery.json의 sel(없으면 칸의 첫 부품) · 창은 갤러리 창 보기(gallery.html?ov=<id> — kui와 같은 글)의 .w-win,
//   창 보기 자료(kind)가 없는 꼴(kui 짝 없음)은 그 꼴이 처음 나오는 시안 화면(overlays[].screen)의 .w-win
// 나눠 재기(한 번에 약 20분): SIAN_COMPARE_PART=roles|templates · SIAN_COMPARE_S=a,b(앞 결과와 합침) · SIAN_COMPARE_ONLY=<id,…>(.test-tmp에만)
// 사용: `pnpm sian:compare` → docs/sian/compare.json(잰 값) · docs/sian/compare.md(간격 대조표 — 만든 파일) · .shots/compare/<시안>/<역할>-<ours|kui>.png(git 밖)
import { spawn } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { launch, openPage } from "../test/e2e/browser.mjs"
import { assertPortFree } from "./lib/port-free.mjs"
import { shoot } from "./lib/shoot.mjs"
import { stopProc } from "./lib/stop-proc.mjs"

const ROOT = join(import.meta.dirname, "..")
const SHOTS = join(ROOT, ".shots/compare")
const TSHOTS = join(ROOT, ".shots/templates")
// 템플릿 대조 폭 — 게이트 3폭(공통 디자인 규칙 7)
const WIDTHS = [360, 768, 1280]
// 다시 재기는 틀린 것만 — SIAN_COMPARE_ONLY=<역할 · 창 · 원형 id,…>면 그것만 재고 .test-tmp/compare-only/에 씀(docs는 그대로 · 누락 검사 안 함)
const ONLY = (process.env.SIAN_COMPARE_ONLY ?? "").split(",").filter(Boolean)
// 한 번에 10분 가까이 걸려 둘로 나눠 잴 수 있게 — SIAN_COMPARE_PART=roles(부품 · 창)|templates(템플릿). 재지 않은 쪽은 앞 compare.json 값을 그대로 합쳐 문서 전체를 씀
const PART = process.env.SIAN_COMPARE_PART ?? ""
// 시안도 나눠 잴 수 있게 — SIAN_COMPARE_S=a,b(재지 않은 시안은 앞 compare.json 값)
const ONLY_S = (process.env.SIAN_COMPARE_S ?? "").split(",").filter(Boolean)
if (PART && !["roles", "templates"].includes(PART))
  throw new Error(`SIAN_COMPARE_PART는 roles 또는 templates — ${PART}`)
const OUT = ONLY.length
  ? join(ROOT, ".test-tmp/compare-only")
  : join(ROOT, "docs/sian")
// 대조 포트 — 시안 찍기(4317)와 함께 돌 수 있게 따로(결정 D-010 · D-029)
const PORT = 4318
const BASE = `http://127.0.0.1:${PORT}`
const KUI = process.env.KUI_REF_URL ?? "http://127.0.0.1:4351"

/**
 * @typedef {{ h: number, w: number, padT: number, padL: number, font: number, line: number, radius: number, gap: number, icon: number, weight: number, bw: number, bb: number, bl: number, bg: string, fg: string, bc: string, sh: string }} Box
 * @typedef {{ id: string, name: string, w: number, kui: string | null, sel?: string }} Role
 * @typedef {{ id: string, name: string, w: number, kui: string | null, screen: string, kind?: string }} Over
 * @typedef {{ n: string, ours: string | null, kui: string | null }} RegionPair
 * @typedef {{ id: string, kui: string, example: string, regions: RegionPair[] }} Template
 * @typedef {{ x: number, y: number, w: number, h: number }} Region
 */

/** 기준 앱 — 이미 떠 있으면 그대로, 아니면 KUI_REF_DIR에서 개발 서버를 띄워 measure-sel.json이 열릴 때까지 기다림 */
async function startKui() {
  const ok = async () =>
    (await fetch(`${KUI}/measure-sel.json`).catch(() => null))?.status === 200
  if (await ok()) return { stop: async () => {} }
  const dir = process.env.KUI_REF_DIR
  if (!dir)
    throw new Error(
      `kui 기준 앱(${KUI})에 닿지 않음 — 띄워 두거나 KUI_REF_DIR(기준 앱 폴더)을 준다`,
    )
  const port = new URL(KUI).port || "80"
  await assertPortFree(Number(port))
  const proc = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "dev", "-p", port],
    // 프로세스 묶음 하나로(next dev가 띄우는 next-server · 변환 일꾼까지 한 번에 끔) — 이 스크립트가 끝을 기다림(백그라운드 아님)
    {
      cwd: dir,
      stdio: ["ignore", "ignore", "pipe"],
      env: { ...process.env },
      detached: true,
    },
  )
  const stop = async () => {
    await stopProc(proc)
    try {
      if (proc.pid) process.kill(-proc.pid, "SIGKILL")
    } catch {
      // 묶음이 이미 끝남
    }
  }
  let stderr = ""
  proc.stderr?.on("data", (d) => (stderr += String(d)))
  // 뜨지 못하면 띄운 서버를 끄고 던짐(실패 길에서 포트에 남지 않게)
  try {
    const end = Date.now() + 180000
    for (;;) {
      if (proc.exitCode !== null)
        throw new Error(
          `기준 앱이 끝남(${proc.exitCode}) ${stderr.slice(0, 500)}`,
        )
      if (await ok()) break
      if (Date.now() > end) throw new Error("기준 앱이 180초 안에 뜨지 않음")
      await new Promise((res) => setTimeout(res, 500))
    }
  } catch (e) {
    await stop()
    throw e
  }
  return { stop }
}

async function startServer() {
  await assertPortFree(PORT)
  const dir = mkdtempSync(join(tmpdir(), "scs-compare-"))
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
    const r = await fetch(`${BASE}/design/sian/gallery.json`).catch(() => null)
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

/**
 * 역할 하나를 잰다 — 본체 요소의 상자 · 안쪽 여백 · 모서리 · 틈 · 선 두께 · 배경 · 선 색, 첫 글의 글자 크기 · 줄 높이 · 굵기 · 글 색, 첫 아이콘 크기(px · 반올림)
 * @param {{ role: string, sel: string, doc?: boolean }} a 문서 기준(doc)이면 sel을 문서 전체에서
 * @returns {Box | null}
 */
function measure(a) {
  const sec = a.doc
    ? document
    : document.querySelector(`[data-role="${a.role}"]`)
  if (!sec) return null
  const main = a.sel
    ? sec.querySelector(a.sel)
    : sec instanceof Element
      ? sec.firstElementChild
      : null
  if (!(main instanceof Element)) return null
  const cs = getComputedStyle(main)
  const r = main.getBoundingClientRect()
  /** @type {Element | null} */
  let text = null
  const walk = document.createTreeWalker(main, NodeFilter.SHOW_TEXT)
  for (let n = walk.nextNode(); n; n = walk.nextNode())
    if ((n.textContent ?? "").trim() && n.parentElement) {
      text = n.parentElement
      break
    }
  const ts = text ? getComputedStyle(text) : cs
  // 아이콘 = 아이콘 크기(40px 이하)의 첫 SVG · 스피너 · 상태 점 — 그래프 · 그림 SVG는 아이콘이 아님
  const svg = [
    ...main.querySelectorAll(
      "svg, .s-spin, .s-bdot, [class*='kui-busy'], [class*='kui-spin']",
    ),
  ].find((v) => {
    const w = v.getBoundingClientRect().width
    return w > 0 && w <= 40
  })
  const px = (/** @type {string} */ v) => Math.round(parseFloat(v) || 0)
  const clear = (/** @type {string} */ v) =>
    /rgba\(.*,\s*0\)$|transparent/.test(v)
  // 겉모양(배경 · 그림자 · 모서리)이 같은 크기의 바깥 상자에 있으면 그것을 봄 — kui 겹판은 바깥 .kui-popover에 둠
  let skin = cs
  if (clear(cs.backgroundColor) && cs.boxShadow === "none")
    for (
      let up = main.parentElement;
      up && up !== sec && up !== document.body;
      up = up.parentElement
    ) {
      const ur = up.getBoundingClientRect()
      if (
        Math.abs(ur.width - r.width) > 1 ||
        Math.abs(ur.height - r.height) > 1
      )
        break
      const us = getComputedStyle(up)
      if (!clear(us.backgroundColor) || us.boxShadow !== "none") {
        skin = us
        break
      }
    }
  // 틈 = 보이는 첫 두 내용 조각(자식 요소 · 글 조각) 사이 실제 거리 — 같은 줄이면 가로 · 아니면 세로.
  //   조각이 둘 미만이면 0(두 쪽을 같은 법으로) · 격자 줄바꿈으로 거리가 음수면 계산된 gap
  /** @type {DOMRect[]} */
  const bits = []
  for (const n of main.childNodes) {
    if (bits.length === 2) break
    if (n instanceof Element) {
      const q = n.getBoundingClientRect()
      if (
        q.width > 0 &&
        q.height > 0 &&
        getComputedStyle(n).position !== "absolute"
      )
        bits.push(q)
    } else if (n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim()) {
      const rg = document.createRange()
      rg.selectNodeContents(n)
      bits.push(rg.getBoundingClientRect())
    }
  }
  let gap = 0
  if (bits.length === 2) {
    const [p, q] = bits
    const row = q.top < p.bottom - 1 && q.bottom > p.top + 1
    gap = Math.round(row ? q.left - p.right : q.top - p.bottom)
    if (gap < 0) gap = px(cs.columnGap === "normal" ? cs.rowGap : cs.columnGap)
  }
  // 선 — 네 변 중 두께가 있는 첫 변의 색. 변이 모두 0이면 가상 요소(::before · ::after)로 그린 선
  const sides = /** @type {const} */ (["Top", "Right", "Bottom", "Left"])
  let bw = px(cs.borderTopWidth)
  let bc =
    sides
      .filter((d) => px(cs[`border${d}Width`]))
      .map((d) => cs[`border${d}Color`])[0] ?? "none"
  if (bc === "none")
    for (const at of ["::before", "::after"]) {
      const ps = getComputedStyle(main, at)
      if (ps.content === "none") continue
      const t = sides.find((d) => px(ps[`border${d}Width`]))
      if (t) {
        bw = px(ps[`border${t}Width`])
        bc = ps[`border${t}Color`]
        break
      }
      const hh = parseFloat(ps.height)
      if (hh > 0 && hh <= 2 && !clear(ps.backgroundColor)) {
        bw = Math.round(hh)
        bc = ps.backgroundColor
        break
      }
    }
  return {
    h: Math.round(r.height),
    w: Math.round(r.width),
    padT: px(cs.paddingTop),
    padL: px(cs.paddingLeft),
    font: px(ts.fontSize),
    line: px(ts.lineHeight === "normal" ? "0" : ts.lineHeight),
    radius: px(skin.borderTopLeftRadius),
    gap,
    icon: svg ? Math.round(svg.getBoundingClientRect().width) : 0,
    weight: Math.round(parseFloat(ts.fontWeight) || 0),
    bw,
    bb: px(cs.borderBottomWidth),
    bl: px(cs.borderLeftWidth),
    // 색은 계산된 값(rgb) — 투명 배경은 「없음」으로 맞춤
    bg: clear(skin.backgroundColor) ? "none" : skin.backgroundColor,
    fg: ts.color,
    bc,
    sh: skin.boxShadow === "none" ? "none" : "있음",
  }
}

/**
 * 화면 정리 원형 표에서 원형 → 화면 목록 · 기준 화면(●) — 같은 것을 두 곳에 적지 않게 계약(templates)은 이것을 읽는다
 * @returns {Promise<Record<string, { screens: string[], base: string }>>}
 */
async function readKinds() {
  const md = await readFile(join(ROOT, "docs/화면-정리.md"), "utf8")
  /** @type {Record<string, { screens: string[], base: string }>} */
  const out = {}
  for (const line of md.split("\n")) {
    const m = /^\|\s*(W\d+)\s*\|[^|]*\|([^|]*)\|\s*●\s*(\S+)\s*\|/.exec(line)
    if (m)
      out[m[1]] = {
        screens: m[2]
          .split("·")
          .map((x) => x.trim())
          .filter(Boolean),
        base: m[3],
      }
  }
  return out
}

/**
 * 영역 상자(px · 반올림) — 보이지 않거나(크기 0) 없는 영역은 null. frame이면 우리 틀(.w-frame) 왼쪽 위 기준, 아니면 문서 기준
 * @param {{ sels: (string | null)[], frame?: boolean }} a
 * @returns {(Region | null)[]}
 */
function boxes(a) {
  const f = a.frame ? document.querySelector(".w-frame") : null
  const o = f
    ? f.getBoundingClientRect()
    : { left: -window.scrollX, top: -window.scrollY }
  return a.sels.map((sel) => {
    const e = sel ? document.querySelector(sel) : null
    if (!e) return null
    const r = e.getBoundingClientRect()
    if (!r.width || !r.height) return null
    return {
      x: Math.round(r.left - o.left),
      y: Math.round(r.top - o.top),
      w: Math.round(r.width),
      h: Math.round(r.height),
    }
  })
}

/** 영역 칸 — 「x · 폭×높이」, 없으면 「없음」 @param {Region | null} r */
const regionText = (r) => (r ? `${r.x} · ${r.w}×${r.h}` : "없음")

/** @typedef {"h" | "padT" | "padL" | "font" | "radius" | "gap" | "icon" | "weight" | "bw" | "bb" | "bl"} NumKey */

/** @param {Box | null} a @param {Box | null} b @param {NumKey} k */
function cell(a, b, k) {
  if (!a || !b) return "—"
  const d = a[k] - b[k]
  return d === 0 ? `${a[k]}` : `${a[k]} (${d > 0 ? "+" : ""}${d})`
}

/** 색 칸 — 다른 것만 이름으로(배경 · 글 · 선) @param {Box | null} a @param {Box | null} b */
function colors(a, b) {
  if (!a || !b) return "—"
  const diff = /** @type {const} */ ([
    ["bg", "배경"],
    ["fg", "글"],
    ["bc", "선"],
    ["sh", "그림자"],
  ])
    .filter(([k]) => a[k] !== b[k])
    .map(([, n]) => n)
  return diff.length ? diff.join(" · ") : "같음"
}

/**
 * 기준 앱 쪽을 열고 React가 붙을 때까지 기다림(html[data-kui-ready]) · 글꼴까지
 * @param {Awaited<ReturnType<typeof openPage>>} p @param {string} url
 */
async function openKui(p, url) {
  await p.goto(url, { waitUntil: "networkidle0" })
  await p
    .waitForSelector("html[data-kui-ready]", { timeout: 60000 })
    .catch(() => {
      throw new Error(
        `기준 앱에 React가 붙지 않음(${url}) — 서버 HTML만으로는 재지 않는다(allowedDevOrigins · 스크립트 오류를 본다)`,
      )
    })
  await p.evaluate(() => document.fonts.ready.then(() => undefined))
}

async function main() {
  /** @type {{ roles: Role[], overlays: Over[], templates: Template[] }} */
  const gallery = JSON.parse(
    await readFile(join(ROOT, "src/design/sian/gallery.json"), "utf8"),
  )
  /** @type {{ sian: Record<string, { name: string, density: string, radius: string }> }} */
  const parts = JSON.parse(
    await readFile(join(ROOT, "src/design/sian/parts.json"), "utf8"),
  )
  const kuiApp = await startKui()
  /** @type {Record<string, string> & { $portal: Record<string, string>, $overlays: Record<string, string | null> }} */
  const kuiSel = await (await fetch(`${KUI}/measure-sel.json`)).json()

  if (ONLY.length) {
    const pick = (/** @type {{ id: string }} */ r) => ONLY.includes(r.id)
    gallery.roles = gallery.roles.filter(pick)
    gallery.overlays = gallery.overlays.filter(pick)
    gallery.templates = gallery.templates.filter(pick)
  } else if (PART !== "templates")
    await rm(SHOTS, { recursive: true, force: true })
  await mkdir(OUT, { recursive: true })
  /** @type {Record<string, Record<string, { ours: Box | null, kui: Box | null }>>} */
  const result = {}
  /** @type {Record<string, Record<string, Record<number, { kui: (Region | null)[], base: string, ours: Record<string, (Region | null)[]> }>>>} */
  const tresult = {}
  if (PART || ONLY_S.length) {
    const old = JSON.parse(await readFile(join(OUT, "compare.json"), "utf8"))
    Object.assign(tresult, old.templates)
    Object.assign(result, old.result)
  }
  /** 이번에 잴 시안 */
  const sians = Object.entries(parts.sian).filter(
    ([s]) => !ONLY_S.length || ONLY_S.includes(s),
  )
  const server = await startServer().catch(async (e) => {
    await kuiApp.stop()
    throw e
  })
  const browser = await launch()
  try {
    for (const [s, look] of PART === "templates" ? [] : sians) {
      await mkdir(join(SHOTS, s), { recursive: true })
      const ours = await openPage(browser)
      const kui = await openPage(browser)
      for (const p of [ours, kui])
        await p.setViewport({ width: 1280, height: 800 })
      await ours.goto(`${BASE}/design/sian/gallery.html?s=${s}`, {
        waitUntil: "networkidle0",
      })
      await ours.waitForSelector("#gallery:not([aria-busy])")
      const bad = await ours.evaluate(
        () => document.getElementById("gallery")?.dataset.errors ?? "",
      )
      if (bad) throw new Error(`갤러리를 그리지 못함 — ${bad}`)
      await openKui(
        kui,
        `${KUI}/?density=${look.density}&radius=${look.radius}&theme=light&sian=${s}&open=0`,
      )
      await ours.evaluate(() => document.fonts.ready.then(() => undefined))
      const axes = `density=${look.density}&radius=${look.radius}&theme=light&sian=${s}`
      for (const role of gallery.roles) {
        const a = await ours.evaluate(measure, {
          role: role.id,
          sel: role.sel ?? "",
        })
        // 포털 판(메뉴 · 달력)은 그 역할만 띄운 쪽에서 문서 기준으로
        const portal = kuiSel.$portal?.[role.id]
        /** @type {Awaited<ReturnType<typeof openPage>> | null} */
        let solo = null
        if (role.kui && portal) {
          solo = await openPage(browser)
          await solo.setViewport({ width: 1280, height: 800 })
          await openKui(solo, `${KUI}/?${axes}&only=${role.id}`)
          await solo.waitForSelector(portal)
        }
        const b = !role.kui
          ? null
          : solo
            ? await solo.evaluate(measure, {
                role: role.id,
                sel: portal ?? "",
                doc: true,
              })
            : await kui.evaluate(measure, {
                role: role.id,
                sel: kuiSel[role.id] ?? "",
              })
        // 포털 역할의 kui 그림은 열린 쪽에서 — 여는 단추와 열린 판을 함께 담는 사각형
        if (solo && portal) {
          const clip = await solo.evaluate(
            (a) => {
              const rs = [
                document.querySelector(`[data-role="${a.role}"]`),
                document.querySelector(a.portal),
              ]
                .filter((e) => e instanceof Element)
                .map((e) => e.getBoundingClientRect())
              const x = Math.min(...rs.map((r) => r.left))
              const y = Math.min(...rs.map((r) => r.top))
              return {
                x,
                y,
                width: Math.max(...rs.map((r) => r.right)) - x,
                height: Math.max(...rs.map((r) => r.bottom)) - y,
              }
            },
            { role: role.id, portal },
          )
          await shoot(solo, () =>
            solo.screenshot({
              clip,
              path: /** @type {`${string}.png`} */ (
                join(SHOTS, s, `${role.id}-kui.png`)
              ),
            }),
          )
        }
        await solo?.close()
        ;(result[role.id] ??= {})[s] = { ours: a, kui: b }
        for (const [p, side] of /** @type {const} */ ([
          [ours, "ours"],
          [kui, "kui"],
        ])) {
          if (side === "kui" && (!role.kui || portal)) continue
          const h = await p.$(`[data-role="${role.id}"]`)
          if (h)
            await shoot(p, () =>
              h.screenshot({
                path: /** @type {`${string}.png`} */ (
                  join(SHOTS, s, `${role.id}-${side}.png`)
                ),
              }),
            )
        }
      }
      await ours.close()
      await kui.close()
      // 창 6 — 우리 쪽은 갤러리 창 보기(kui와 같은 글 · 짝 없는 꼴은 그 꼴이 처음 나오는 시안 화면), kui 쪽은 기준 앱 겹침 쪽(같은 폭)
      for (const o of gallery.overlays) {
        const page = await openPage(browser)
        await page.setViewport({ width: o.w, height: 800 })
        if (o.kind) {
          await page.goto(
            `${BASE}/design/sian/gallery.html?s=${s}&ov=${o.id}`,
            { waitUntil: "networkidle0" },
          )
          await page.waitForSelector("#gallery:not([aria-busy])")
          const bad = await page.evaluate(
            () => document.getElementById("gallery")?.dataset.errors ?? "",
          )
          if (bad) throw new Error(`창 보기를 그리지 못함 — ${bad}`)
        } else {
          await page.goto(
            `${BASE}/design/sian/sian.html?id=${encodeURIComponent(o.screen)}&s=${s}`,
            { waitUntil: "networkidle0" },
          )
          await page.waitForSelector("#sian:not([aria-busy])")
        }
        await page.evaluate(() => document.fonts.ready.then(() => undefined))
        const sel = ".w-ov .w-win"
        const a = await page.evaluate(measure, { role: o.id, sel, doc: true })
        const h = await page.$(sel)
        if (h)
          await shoot(page, () =>
            h.screenshot({
              path: /** @type {`${string}.png`} */ (
                join(SHOTS, s, `${o.id}-ours.png`)
              ),
            }),
          )
        await page.close()
        const ksel = kuiSel.$overlays?.[o.id]
        /** @type {Box | null} */
        let b = null
        if (o.kui && ksel) {
          const kp = await openPage(browser)
          await kp.setViewport({ width: o.w, height: 800 })
          await openKui(kp, `${KUI}/overlays?id=${o.id}&${axes}`)
          await kp.waitForSelector(ksel)
          b = await kp.evaluate(measure, { role: o.id, sel: ksel, doc: true })
          const kh = await kp.$(ksel)
          if (kh)
            await shoot(kp, () =>
              kh.screenshot({
                path: /** @type {`${string}.png`} */ (
                  join(SHOTS, s, `${o.id}-kui.png`)
                ),
              }),
            )
          await kp.close()
        }
        ;(result[o.id] ??= {})[s] = { ours: a, kui: b }
      }
    }
    // 템플릿 대조 — 원형마다 kui 예제 쪽과 그 원형의 모든 시안 화면을 3폭에서 영역 상자로 잰다(화면 정리 「옮긴 배치가 템플릿과 같은지는 시안 단계의 나란히 캡처로」)
    const kinds = await readKinds()
    for (const [s, look] of PART === "roles" ? [] : sians) {
      const axes = `density=${look.density}&radius=${look.radius}&theme=light&sian=${s}`
      await mkdir(join(TSHOTS, s), { recursive: true })
      for (const t of gallery.templates) {
        const kind = kinds[t.id]
        if (!kind) throw new Error(`화면 정리에 원형 ${t.id}가 없음`)
        for (const w of WIDTHS) {
          const kp = await openPage(browser)
          await kp.setViewport({ width: w, height: 800 })
          await openKui(kp, `${KUI}${t.example}?${axes}`)
          // 개발 서버 표시(오류 · 경고 알림)는 템플릿 그림에서 뺀다 — 무엇이 떴는지는 따로(협업 요청)
          await kp.evaluate(() =>
            document
              .querySelectorAll("nextjs-portal")
              .forEach((e) => e.remove()),
          )
          const kuiBoxes = await kp.evaluate(boxes, {
            sels: t.regions.map((r) => r.kui),
          })
          await shoot(kp, () =>
            kp.screenshot({
              fullPage: true,
              path: /** @type {`${string}.png`} */ (
                join(TSHOTS, s, `${t.id}-${w}-kui.png`)
              ),
            }),
          )
          await kp.close()
          const op = await openPage(browser)
          await op.setViewport({ width: w, height: 800 })
          await op.goto(
            `${BASE}/design/sian/sian.html?id=${encodeURIComponent(kind.base)}&s=${s}`,
            { waitUntil: "networkidle0" },
          )
          await op.waitForSelector("#sian:not([aria-busy])")
          await op.evaluate(() => document.fonts.ready.then(() => undefined))
          /** @type {Record<string, (Region | null)[]>} */
          const per = {}
          // 기준 화면을 마지막에 그려 그대로 찍는다
          for (const id of [
            ...kind.screens.filter((x) => x !== kind.base),
            kind.base,
          ]) {
            await op.evaluate(
              (o) => {
                const win = /** @type {any} */ (window)
                win.sianRender(o)
              },
              { id, s },
            )
            per[id] = await op.evaluate(boxes, {
              sels: t.regions.map((r) => r.ours),
              frame: true,
            })
          }
          const h = await op.$(".w-frame")
          if (h)
            await shoot(op, () =>
              h.screenshot({
                path: /** @type {`${string}.png`} */ (
                  join(TSHOTS, s, `${t.id}-${w}-ours.png`)
                ),
              }),
            )
          await op.close()
          ;((tresult[t.id] ??= {})[s] ??= {})[w] = {
            kui: kuiBoxes,
            base: kind.base,
            ours: per,
          }
        }
      }
    }
  } finally {
    await browser.close()
    await server.stop()
    await kuiApp.stop()
  }

  // 레포 서식(prettier)으로 써서 서식 검사가 결과 파일을 다시 쓰게 하지 않는다(sian:shots와 같음)
  const { format } = await import("prettier")
  /** @param {string} name @param {string} text */
  const put = async (name, text) =>
    writeFile(
      join(OUT, name),
      await format(text, { filepath: join(OUT, name) }),
    )
  await put(
    "compare.json",
    JSON.stringify(
      {
        kui: KUI.replace(/\/\/[^/]+/, "//<기준 앱>"),
        result,
        templates: tresult,
      },
      null,
      2,
    ) + "\n",
  )
  // 간격 대조표 — 칸마다 「우리 값 (우리 − kui)」. 시안마다 밀도 · 모서리가 달라 kui도 같은 축으로 그린 값과 견준다
  /** @type {NumKey[]} */
  const keys = [
    "h",
    "padT",
    "padL",
    "font",
    "weight",
    "radius",
    "bw",
    "bb",
    "bl",
    "gap",
    "icon",
  ]
  const head = [
    "높이",
    "위 여백",
    "왼 여백",
    "글자",
    "굵기",
    "모서리",
    "위 선",
    "아래 선",
    "왼 선",
    "틈",
    "아이콘",
    "색 다름",
  ]
  const lines = [
    "<!-- 만든 파일 — pnpm sian:compare(scripts/sian-compare.mjs). 손으로 고치지 않는다 -->",
    "",
    "# 부품 간격 대조표",
    "",
    "직접 만든 시안 부품과 kriedombu-ui 같은 역할 부품을 같은 폭 · 같은 글로 그려 잰 값입니다(px · 반올림). 칸은 「시안 값 (시안 − kui)」 — 괄호가 없으면 같습니다. 틈은 보이는 첫 두 내용 조각(자식 요소 · 글 조각) 사이 실제 거리(조각이 하나면 0), 선은 위 · 아래 · 왼 변 두께(변이 모두 0이면 가상 요소로 그린 선), 배경 · 그림자 · 모서리는 같은 크기의 바깥 상자에 있으면 그 상자 값입니다. kui도 시안과 같은 밀도 · 모서리 축으로 그렸습니다. 짝은 [gallery.json](../../src/design/sian/gallery.json)",
    "",
  ]
  for (const [s, look] of Object.entries(parts.sian)) {
    lines.push(`## ${look.name} (${look.density} · ${look.radius})`, "")
    lines.push(`| 역할 | kui 짝 | ${head.join(" | ")} |`)
    lines.push(`| --- | --- | ${head.map(() => "---").join(" | ")} |`)
    for (const role of [...gallery.roles, ...gallery.overlays]) {
      const v = result[role.id]?.[s]
      lines.push(
        `| ${role.name} | ${role.kui ?? "짝 없음"} | ${keys.map((k) => cell(v?.ours ?? null, v?.kui ?? null, k)).join(" | ")} | ${colors(v?.ours ?? null, v?.kui ?? null)} |`,
      )
    }
    lines.push("")
  }
  // 템플릿 대조표 — 원형마다 3폭 × 영역: kui 예제 · 기준 화면(●) 값, 그리고 같은 원형 화면 중 영역 상자가 기준 화면과 다른 화면
  lines.push(
    "# 템플릿 대조표",
    "",
    "화면 정리가 원형마다 고른 kriedombu-ui 템플릿의 예제 쪽(패키지 `dist/examples` — 화면 정리가 고른 꼴과 다르면 기준 앱의 변형 쪽)과 시안 화면을 같은 폭에서 영역 상자(왼쪽 x · 폭×높이 px)로 잰 값입니다. 우리 값은 틀 왼쪽 위 기준입니다. 「없음」은 그 폭에서 그 영역이 없거나 보이지 않는 것. 「기준 화면과 다른 화면」은 같은 원형의 다른 화면 가운데 그 영역의 x · 폭이 기준 화면과 다른 것(높이는 내용 따라 다름)입니다.",
    "",
  )
  for (const [s, look] of Object.entries(parts.sian)) {
    lines.push(`## ${look.name} — 템플릿`, "")
    for (const t of gallery.templates) {
      const byW = tresult[t.id]?.[s]
      if (!byW) continue
      const base = byW[WIDTHS[0]]?.base ?? ""
      lines.push(
        `### ${t.id} · ${t.kui} — 기준 화면 ${base} · 예제 \`${t.example}\``,
        "",
        "| 영역 | 폭 | kui | 시안(기준 화면) | 기준 화면과 다른 화면 |",
        "| --- | --- | --- | --- | --- |",
      )
      t.regions.forEach((r, i) => {
        for (const w of WIDTHS) {
          const v = byW[w]
          if (!v) continue
          const mine = v.ours[v.base]?.[i] ?? null
          const odd = Object.entries(v.ours)
            .filter(([id, b]) => {
              const x = b[i] ?? null
              return (
                id !== v.base &&
                (!x !== !mine ||
                  (x && mine && (x.x !== mine.x || x.w !== mine.w)))
              )
            })
            .map(([id]) => id)
          lines.push(
            `| ${r.n} | ${w} | ${regionText(v.kui[i] ?? null)} | ${regionText(mine)} | ${odd.length ? odd.join(" · ") : "—"} |`,
          )
        }
      })
      lines.push("")
    }
  }
  await put("compare.md", lines.join("\n"))
  const missing = [...gallery.roles, ...gallery.overlays].filter((r) =>
    Object.keys(parts.sian).some(
      (s) => !result[r.id]?.[s]?.ours || (r.kui && !result[r.id]?.[s]?.kui),
    ),
  )
  // 템플릿 — 화면 정리에서 템플릿을 고른 원형(「템플릿 없음」이 아닌 것)이 모두 계약에 있어야 하고, 3폭 모두 잰 것
  const md = await readFile(join(ROOT, "docs/화면-정리.md"), "utf8")
  const withTemplate = [...md.matchAll(/^\|\s*(W\d+)\s*\|(.*)$/gm)]
    .filter((m) => !m[2].includes("템플릿 없음"))
    .map((m) => m[1])
  const tmissing = (ONLY.length ? [] : withTemplate).filter(
    (id) =>
      !gallery.templates.some((t) => t.id === id) ||
      Object.keys(parts.sian).some((s) =>
        WIDTHS.some((w) => !tresult[id]?.[s]?.[w]),
      ),
  )
  if (missing.length || tmissing.length) {
    if (missing.length)
      console.error(`못 잰 역할: ${missing.map((r) => r.id).join(" ")}`)
    if (tmissing.length)
      console.error(`계약이 없거나 못 잰 템플릿 원형: ${tmissing.join(" ")}`)
    process.exitCode = 1
  } else
    console.log(
      `잼 — 역할 ${gallery.roles.length} · 창 ${gallery.overlays.length} · 템플릿 원형 ${gallery.templates.length} × 시안 ${Object.keys(parts.sian).length} → ${OUT.slice(ROOT.length + 1)}/compare.md`,
    )
}

await main()
