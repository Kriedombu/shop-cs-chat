// 와이어프레임 · 시안이 함께 쓰는 배치 계산(결정 D-027 · D-029) — screens.json(승인한 와이어프레임 뼈대)에서 화면 하나의 틀 · 셸 · 열 · 영역을 만든다
// 하위 화면은 바탕 화면(base)을 물려받고 그 화면 ID의 부분만 강조(marks) · 더함(add) · 바꿈(replace)

/**
 * @typedef {{ n: string, b: string, l?: number, m?: boolean, row?: Region[], widths?: number[], frames?: string[] }} Region
 *   n 영역 이름 · b 근거(빈도 n/N · 요구 ID · 판정) · l 회색 막대 줄 수(기본 2) · m 이 화면 ID의 부분(강조) · row 가로로 놓는 묶음
 *   widths 그 폭(360 · 768 · 1280)에서만 보임(예: 360에만 있는 뒤로 단추) · frames 그 틀에서만 그림(예: 레일의 문의 보기 목록은 인박스 틀만)
 * @typedef {{ key: "list" | "main" | "side", name: string, regions: Region[], w?: number }} Column
 *   w — 쪽 틀(page)에서 1280 이상일 때 열 폭 비율(기본 1 · 정수). 1280 아래는 위에서 아래로 쌓음
 * @typedef {{ kind: "dialog" | "drawer" | "popover" | "palette" | "sheet" | "toast", name: string, regions: Region[], at?: "rail" | "rail-end", size?: "wide", from?: string }} Overlay
 *   from 창을 여는 영역 이름 — 말풍선은 그 아래(레일이면 오른쪽) · 아래 시트는 그 위에 붙음(CSS anchor positioning · 여는 단추를 덮지 않게)
 * @typedef {{ to: string, after?: string, r: Region }} Add
 *   to 열 키(list · main · side) 또는 셸 칸(top · rail · tabs) · after 그 영역 이름 뒤(없으면 맨 끝 · "^"이면 맨 앞)
 * @typedef {{ n: string, r: Region }} Replace
 * @typedef {{ id: string, name: string, frame?: string, cols?: Column[], focus?: string, width?: string,
 *   overlay?: Overlay, chrome?: string, note?: string, split?: string[], launcher?: boolean, closed?: boolean,
 *   base?: string, marks?: string[], add?: Add[], replace?: Replace[], names?: Record<string, string> }} Screen
 *   names 열 키 → 열 이름(바탕에서 물려받은 열 이름을 바꿈)
 *   launcher — 쪽 오른쪽 아래 여는 단추를 함께 그림 · closed — 위젯 틀에서 창을 닫은 상태(열 상자는 단추 옆 말풍선 자리) · base — 물려받을 바탕 화면 ID(틀 · 셸 · 열 · 폭 · 단추 — 창은 물려받지 않음)
 * @typedef {{ rail: Region[], top: Region[], tabs?: Region[] }} Shell
 * @typedef {{ labels: Record<string, string>, shells: Record<string, Shell>, screens: Screen[] }} Data
 * @typedef {{ frame: string, cols: Column[], focus: string, width?: string, chrome?: string, launcher?: boolean, closed?: boolean,
 *   shell?: Shell }} Layout
 */

/** 강조를 지운 깊은 복사 @param {Region} r @returns {Region} */
export function plain(r) {
  return {
    n: r.n,
    b: r.b,
    l: r.l,
    m: false,
    row: r.row?.map(plain),
    widths: r.widths,
    frames: r.frames,
  }
}

/**
 * 바탕을 따라 올라가 배치를 만든다
 * @param {Data} data @param {Screen} s @param {string[]} errors @param {Set<string>} [seen]
 * @returns {Layout}
 */
export function layout(data, s, errors, seen = new Set()) {
  /** @type {Layout} */
  let lay
  if (s.base) {
    const b = data.screens.find((x) => x.id === s.base)
    if (!b || seen.has(s.base)) {
      errors.push(`base ${s.base}`)
      lay = { frame: s.frame ?? "page", cols: [], focus: "main" }
    } else {
      seen.add(s.id)
      const up = layout(data, b, errors, seen)
      lay = {
        ...up,
        // 바탕의 강조는 지운다 — 이 화면 ID의 부분만 남긴다
        cols: up.cols.map((c) => ({ ...c, regions: c.regions.map(plain) })),
      }
    }
  } else
    lay = {
      frame: s.frame ?? "page",
      cols: (s.cols ?? []).map((c) => ({ ...c, regions: [...c.regions] })),
      focus: s.focus ?? "main",
      width: s.width,
      chrome: s.chrome,
      launcher: s.launcher,
      closed: s.closed,
    }
  if (s.base) {
    if (s.frame) lay.frame = s.frame
    if (s.cols)
      lay.cols = s.cols.map((c) => ({ ...c, regions: [...c.regions] }))
    if (s.focus) lay.focus = s.focus
    if (s.width) lay.width = s.width
    if (s.chrome && s.chrome !== lay.chrome) {
      lay.chrome = s.chrome
      lay.shell = undefined
    }
    if (s.launcher !== undefined) lay.launcher = s.launcher
    if (s.closed !== undefined) lay.closed = s.closed
  }
  const sh = data.shells[lay.chrome ?? lay.frame]
  if (!lay.shell && sh)
    lay.shell = {
      top: sh.top.map(plain),
      rail: sh.rail.map(plain),
      tabs: sh.tabs?.map(plain),
    }
  else if (lay.shell)
    lay.shell = {
      top: lay.shell.top.map(plain),
      rail: lay.shell.rail.map(plain),
      tabs: lay.shell.tabs?.map(plain),
    }
  apply(lay, s, errors)
  for (const c of lay.cols) if (s.names?.[c.key]) c.name = s.names[c.key]
  return lay
}

/** 모든 영역 목록(바꿀 수 있는 배열과 자리) @param {Layout} lay */
export function lists(lay) {
  /** @type {Record<string, Region[]>} */
  const out = {}
  for (const c of lay.cols) out[c.key] = c.regions
  if (lay.shell) {
    out.top = lay.shell.top
    out.rail = lay.shell.rail
    if (lay.shell.tabs) out.tabs = lay.shell.tabs
  }
  return out
}

/** 이름으로 영역 찾기(가로 묶음 안까지) @param {Region[]} list @param {string} n @returns {{ arr: Region[], i: number } | null} */
export function find(list, n) {
  for (let i = 0; i < list.length; i++) {
    if (list[i].n === n) return { arr: list, i }
    const row = list[i].row
    if (row) {
      const hit = find(row, n)
      if (hit) return hit
    }
  }
  return null
}

/** @param {Layout} lay @param {Screen} s @param {string[]} errors */
export function apply(lay, s, errors) {
  const all = lists(lay)
  const anywhere = (/** @type {string} */ n) => {
    for (const list of Object.values(all)) {
      const hit = find(list, n)
      if (hit) return hit
    }
    return null
  }
  for (const rep of s.replace ?? []) {
    const hit = anywhere(rep.n)
    if (!hit) errors.push(`replace ${rep.n}`)
    else hit.arr[hit.i] = { m: true, ...rep.r }
  }
  for (const a of s.add ?? []) {
    const list = all[a.to]
    if (!list) {
      errors.push(`add ${a.to}`)
      continue
    }
    const r = { m: true, ...a.r }
    if (a.after === "^") list.unshift(r)
    else if (a.after) {
      const hit = find(list, a.after)
      if (!hit) errors.push(`add after ${a.after}`)
      else hit.arr.splice(hit.i + 1, 0, r)
    } else list.push(r)
  }
  for (const n of s.marks ?? []) {
    const hit = anywhere(n)
    if (!hit) errors.push(`mark ${n}`)
    else hit.arr[hit.i] = { ...hit.arr[hit.i], m: true }
  }
}
