// 시안 자료를 만들고 검사한다(디자인 게이트 ④ · 결정 D-029)
//   states.json — 명세 상태 표(docs/spec/screens.md 「## 상태 명세」)를 화면 ID마다 { 상태: 칸 글 }로. 칸 머리 「SC-9 · SC-10 쇼핑몰」처럼 여럿이면 모두에
//   icons.json — 부품 자료(parts.json)와 부품 코드가 쓰는 lucide 아이콘 모양만(kriedombu-ui가 쓰는 lucide-react 판 · ISC)
// `node scripts/sian-data.mjs build` 만들기 · `check`(게이트) 만들지 않고 ① 만든 두 파일이 지금 원본과 같음 ② 화면 103개의 모든 영역에 부품이 있음
//   ③ 모르는 꼴 · 묶음 줄 이름 · 없는 아이콘 0 ④ 시안 셋 · 상태 이름이 명세와 같음
import { readFile, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, join, relative } from "node:path"
import { KINDS } from "../src/public/ui/parts.js"

const ROOT = join(import.meta.dirname, "..")
const DIR = join(ROOT, "src/design/sian")
// 아이콘 표는 부품 코드(parts.js)와 함께 앱 공용 자리에 — 시안 견본과 제품 화면이 같은 파일을 씀(결정 D-034)
const UI = join(ROOT, "src/public/ui")
const SPEC = join(ROOT, "docs/spec/screens.md")
const SCREENS = join(ROOT, "src/design/wire/screens.json")

/** 부품 코드(parts.js · sian.js)가 스스로 넣는 아이콘 */
const CODE_ICONS = [
  "external-link",
  "calendar",
  "check",
  "check-check",
  "chevron-down",
  "chevron-left",
  "chevron-right",
  "circle",
  "circle-alert",
  "circle-check",
  "clock",
  "copy",
  "file",
  "image",
  "inbox",
  "info",
  "message-circle",
  "minus",
  "search",
  "sparkles",
  "store",
  "triangle-alert",
  "x",
]

/** 명세 상태 표 → { ID: { 상태: 칸 } } @param {string} md */
export function parseStates(md) {
  const start = md.indexOf("## 상태 명세")
  if (start < 0) throw new Error("명세에 「## 상태 명세」가 없습니다")
  const rest = md.slice(start + 5)
  const end = rest.search(/\n## /)
  const body = end < 0 ? rest : rest.slice(0, end)
  /** @type {Record<string, Record<string, string>>} */
  const out = {}
  /** @type {string[][]} */
  let heads = []
  for (const line of body.split("\n")) {
    if (!line.startsWith("|")) {
      heads = []
      continue
    }
    const cells = line
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim())
    if (cells[0] === "상태") {
      heads = cells.slice(1).map((h) => h.match(/S[CH]-\d+(?:\.\d+)?/g) ?? [])
      continue
    }
    if (/^-+$/.test(cells[0]) || !heads.length) continue
    // 「같음」은 왼쪽 칸(「같음」 · 「—」이 아닌 가장 가까운 칸)과 같다는 뜻 — 그 글을 붙임
    const row = cells.slice(1)
    row.forEach((c, i) => {
      let text = c
      if (/^같음/.test(c)) {
        let j = i - 1
        while (j >= 0 && (/^같음/.test(row[j]) || /^—/.test(row[j]))) j--
        if (j >= 0) text = `${c} → ${row[j]}`
      }
      for (const id of heads[i] ?? []) (out[id] ??= {})[cells[0]] = text
    })
  }
  return out
}

/** lucide 아이콘 모양(아이콘 파일의 __iconData) @param {string} name */
export async function lucide(name) {
  const req = createRequire(
    createRequire(join(ROOT, "package.json")).resolve(
      "kriedombu-ui/package.json",
    ),
  )
  const pkg = dirname(req.resolve("lucide-react/package.json"))
  let text = await readFile(join(pkg, "dist/esm/icons", `${name}.mjs`), "utf8")
  // 옛 이름(별칭)은 새 이름 파일을 다시 내보낸다 — 따라간다
  const alias = text.match(/export \{ default \} from '\.\/([\w-]+)\.mjs'/)
  if (alias)
    text = await readFile(
      join(pkg, "dist/esm/icons", `${alias[1]}.mjs`),
      "utf8",
    )
  const m = text.match(/const __iconData = (\{[\s\S]*?\n\});/)
  if (!m) throw new Error(`아이콘 모양을 읽지 못했습니다: ${name}`)
  // 설치한 패키지의 객체 글(따옴표 없는 키)을 값으로 — 레포 밖 입력이 아님
  const data = new Function(`return ${m[1]}`)()
  return { n: data.node }
}

/** 부품 자료 안의 아이콘 이름(i · ti 칸) @param {unknown} v @param {Set<string>} out */
export function iconsIn(v, out) {
  if (Array.isArray(v)) for (const x of v) iconsIn(x, out)
  else if (v && typeof v === "object")
    for (const [k, x] of Object.entries(v)) {
      if ((k === "i" || k === "ti") && typeof x === "string") out.add(x)
      else if ((k === "i" || k === "ti") && Array.isArray(x)) {
        for (const y of x) if (typeof y === "string") out.add(y)
      } else iconsIn(x, out)
    }
  return out
}

/** 꼴 이름(k 칸) 모두 @param {unknown} v @param {string[]} path @param {string[]} bad */
function kindsIn(v, path, bad) {
  if (Array.isArray(v))
    v.forEach((x, i) => kindsIn(x, [...path, String(i)], bad))
  else if (v && typeof v === "object") {
    const o = /** @type {Record<string, unknown>} */ (v)
    if (typeof o.k === "string" && !(o.k in KINDS))
      bad.push(`${path.join(".")} 꼴 ${o.k}`)
    for (const [k, x] of Object.entries(o)) kindsIn(x, [...path, k], bad)
  }
  return bad
}

/** 화면 하나의 모든 영역 이름(셸 · 열 · 창 · 더함 · 바꿈 — 가로 묶음 안 낱 영역) @param {any} data @param {any} s */
function regionNames(data, s) {
  /** @type {Set<string>} */
  const out = new Set()
  const walk = (/** @type {any} */ r) => {
    if (r.row) r.row.forEach(walk)
    else out.add(r.n)
  }
  /** @type {any} */
  let cur = s
  const seen = new Set()
  let frame = s.frame
  let chrome = s.chrome
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id)
    frame ??= cur.frame
    chrome ??= cur.chrome
    cur.cols?.forEach((/** @type {any} */ c) => c.regions.forEach(walk))
    cur.add?.forEach((/** @type {any} */ a) => walk(a.r))
    cur.replace?.forEach((/** @type {any} */ a) => walk(a.r))
    if (cur === s) s.overlay?.regions.forEach(walk)
    cur = cur.base
      ? data.screens.find((/** @type {any} */ x) => x.id === cur.base)
      : null
  }
  const shell = data.shells[chrome ?? frame ?? "page"]
  if (shell)
    for (const k of ["top", "rail", "tabs"])
      shell[k]
        ?.filter(
          (/** @type {any} */ r) =>
            !r.frames || r.frames.includes(frame ?? "page"),
        )
        .forEach(walk)
  // 바꿈(replace)으로 빠진 이름은 남겨도 됨 — 부품이 더 있는 것은 해가 없음
  return out
}

/** @param {any} data @param {any} s @returns {string[]} */
function chainOf(data, s) {
  const ids = [s.id]
  let cur = s
  while (cur.base) {
    cur = data.screens.find((/** @type {any} */ x) => x.id === cur.base)
    if (!cur || ids.includes(cur.id)) break
    ids.push(cur.id)
  }
  return ids
}

async function make() {
  const [md, partsText, galleryText] = await Promise.all([
    readFile(SPEC, "utf8"),
    readFile(join(DIR, "parts.json"), "utf8"),
    readFile(join(DIR, "gallery.json"), "utf8"),
  ])
  const parts = JSON.parse(partsText)
  // 부품 대조 갤러리(gallery.json)의 부품 자료도 같은 아이콘 표를 쓴다 — 빠지면 갤러리 단추 아이콘 칸이 빈 채로 잰다
  const gallery = JSON.parse(galleryText)
  // --with=조각.json,… — 갈래마다 따로 쓴 부품 조각을 합쳐 검사만(레포 파일은 그대로 · 만든 파일 비교는 건너뜀)
  for (const f of withFiles()) {
    const frag = JSON.parse(await readFile(f, "utf8"))
    Object.assign(parts.parts, frag.parts ?? {})
    parts.groups = [...(parts.groups ?? []), ...(frag.groups ?? [])]
  }
  const states = parseStates(md)
  const names = [
    ...new Set([
      ...CODE_ICONS,
      ...iconsIn(parts, new Set()),
      ...iconsIn(gallery, new Set()),
    ]),
  ].sort()
  /** @type {Record<string, unknown>} */
  const icons = {}
  /** @type {string[]} */
  const missing = []
  for (const n of names) {
    try {
      icons[n] = await lucide(n)
    } catch {
      missing.push(n)
    }
  }
  return {
    states: `${JSON.stringify(states, null, 2)}\n`,
    icons: `${JSON.stringify(icons)}\n`,
    missing,
    parts,
    stateObj: states,
  }
}

function withFiles() {
  const a = process.argv.find((x) => x.startsWith("--with="))
  return a ? a.slice(7).split(",").filter(Boolean) : []
}

async function main() {
  const mode = process.argv[2] ?? "check"
  const out = await make()
  /** @type {string[]} */
  const problems = out.missing.map((n) => `없는 아이콘 ${n}`)
  if (mode === "build") {
    await writeFile(join(DIR, "states.json"), out.states)
    await writeFile(join(UI, "icons.json"), out.icons)
  } else if (!withFiles().length) {
    for (const [f, want] of [
      [join(DIR, "states.json"), out.states],
      [join(UI, "icons.json"), out.icons],
    ]) {
      const have = await readFile(f, "utf8").catch(() => "")
      if (have !== want)
        problems.push(`${relative(ROOT, f)}가 원본과 다름 — pnpm sian:data`)
    }
  }
  const data = JSON.parse(await readFile(SCREENS, "utf8"))
  const parts = out.parts
  kindsIn(parts.parts, ["parts"], problems)
  kindsIn(parts.shop ?? [], ["shop"], problems)
  // 묶음 줄 이름은 와이어프레임 영역(가로 묶음 이름 포함)이어야 함
  const allNames = new Set()
  const walkAll = (/** @type {any} */ r) => {
    if (r.n) allNames.add(r.n)
    r.row?.forEach(walkAll)
  }
  for (const sh of Object.values(data.shells))
    for (const list of Object.values(/** @type {any} */ (sh)))
      /** @type {any[]} */ (list).forEach(walkAll)
  for (const s of data.screens) {
    s.cols?.forEach((/** @type {any} */ c) => c.regions.forEach(walkAll))
    s.overlay?.regions.forEach(walkAll)
    s.add?.forEach((/** @type {any} */ a) => walkAll(a.r))
    s.replace?.forEach((/** @type {any} */ a) => walkAll(a.r))
  }
  const moreNames = new Set(
    (parts.groups ?? []).map((/** @type {any} */ g) => g.more).filter(Boolean),
  )
  for (const g of parts.groups ?? []) {
    for (const n of [...g.regions, ...(g.more ? [g.more] : [])])
      if (!allNames.has(n)) problems.push(`묶음 줄에 없는 영역 ${n}`)
    // 첫 줄을 고른 줄로 그리는 화면(사슬) — 없는 화면 ID면 늘 고르지 않음이 되어 조용히 틀림
    if (
      g.cur !== undefined &&
      !data.screens.some((/** @type {any} */ s) => s.id === g.cur)
    )
      problems.push(`묶음 줄 cur에 없는 화면 ID ${g.cur}`)
  }
  // 지금 구역 표 — 화면 ID · 메뉴 이름 · 항목 이름이 실제로 있어야 함(틀리면 조용히 늘 기본 구역)
  const here = parts.here ?? { menus: [], screens: {} }
  const hereItems = new Set(
    here.menus.flatMap((/** @type {string} */ m) =>
      (parts.parts[m]?.items ?? []).map((/** @type {any} */ it) => it.t),
    ),
  )
  for (const m of here.menus)
    if (!parts.parts[m]) problems.push(`지금 구역 표에 없는 메뉴 ${m}`)
  for (const [id, t] of Object.entries(here.screens)) {
    if (!data.screens.some((/** @type {any} */ s) => s.id === id))
      problems.push(`지금 구역 표에 없는 화면 ID ${id}`)
    if (!hereItems.has(t))
      problems.push(`지금 구역 표에 없는 항목 ${id} → ${t}`)
  }
  for (const key of Object.keys(parts.parts)) {
    const at = key.indexOf("/")
    if (
      at > 0 &&
      !data.screens.some((/** @type {any} */ s) => s.id === key.slice(0, at))
    )
      problems.push(`없는 화면 ID로 덮음 ${key}`)
  }
  let covered = 0
  // --only=SC-2,SC-3 — 그 화면만 덮음 검사(자료를 갈래마다 쓰는 동안)
  const only = process.argv
    .find((a) => a.startsWith("--only="))
    ?.slice(7)
    .split(",")
  for (const s of data.screens) {
    if (only && !only.includes(s.id)) continue
    const ids = chainOf(data, s)
    for (const n of regionNames(data, s))
      if (
        !moreNames.has(n) &&
        !ids.some((id) => `${id}/${n}` in parts.parts) &&
        !(n in parts.parts)
      )
        problems.push(`${s.id} 부품 없음 「${n}」`)
    if (!out.stateObj[s.id]) problems.push(`${s.id} 명세 상태 없음`)
    covered++
  }
  const want = [
    "기본",
    "로딩",
    "빈",
    "오류",
    "거절",
    "성공",
    "성공 + 경고",
    "권한 없음",
    "데모 상태",
  ]
  for (const st of want)
    if (!parts.states?.includes(st)) problems.push(`상태 이름 없음 ${st}`)
  if (!parts.states?.includes("넘침")) problems.push("상태 이름 없음 넘침")
  for (const k of ["a", "b", "c"])
    if (!parts.sian?.[k]) problems.push(`시안 없음 ${k}`)
  if (problems.length) {
    console.error(`시안 자료 문제 ${problems.length}건`)
    for (const p of problems.slice(0, 80)) console.error(`  ${p}`)
    if (problems.length > 80) console.error(`  … 외 ${problems.length - 80}건`)
    process.exit(1)
  }
  console.log(
    `시안 자료 ${mode === "build" ? "만듦" : "통과"}: 화면 ${covered} · 부품 ${Object.keys(parts.parts).length} · 아이콘 ${Object.keys(JSON.parse(out.icons)).length}`,
  )
}

if (import.meta.url === `file://${process.argv[1]}`) await main()
