// 부품 대조 갤러리 — gallery.json의 역할마다 시안 부품 하나를 그 역할의 폭으로 그린다(디자인 게이트 ④ 공통 디자인 규칙 4 · 결정 D-029)
// 짝 kriedombu-ui 부품은 레포 밖 기준 앱이 같은 gallery.json · 같은 글로 그린다 — scripts/sian-compare.mjs가 두 쪽을 나란히 찍고 잰다
// 주소: gallery.html?s=a&theme=light — 역할마다 <section data-role="<id>"> · 폭은 --g-w(px 수 · 1px = space-1 / 4)

import {
  el,
  part,
  setIcons,
  tableOf,
  toastWin,
  winSlot,
} from "../../public/ui/parts.js"

/** @typedef {import("../../public/ui/parts.js").Part} Part */
/** @typedef {{ id: string, name: string, w: number, kui: string | null, part?: Part, cols?: Part[] }} Role */
/** @typedef {{ id: string, name: string, w: number, kui: string | null, kind?: string, parts?: Part[], t?: string, d?: string }} Over */

/**
 * 창 보기(?ov=<id>) — 화면 하나만 한 틀(.w-frame)에 그 창을 열린 채로. 창 자리 · 폭 규칙은 시안 화면과 같은 frame.css · parts.css
 * @param {Over} o @param {string} [close] 알림 닫기 단추 이름(parts.json copy.close) @returns {HTMLElement}
 */
function overlayFrame(o, close) {
  const frame = el("div", "w-frame g-ovf")
  if (o.kind === "toast") {
    frame.append(toastWin(o.t ?? "", o.d, close))
    return frame
  }
  const wrap = el("div", "w-ov")
  wrap.dataset.kind = o.kind ?? "dialog"
  const win = el("section", "w-win s-win")
  win.setAttribute("role", "dialog")
  win.setAttribute("aria-label", o.name)
  for (const p of o.parts ?? []) win.append(part(p))
  winSlot(wrap.dataset.kind, win)
  wrap.append(win)
  frame.append(wrap)
  return frame
}

async function main() {
  const base = new URL(".", import.meta.url)
  const [gallery, parts, icons] = await Promise.all(
    ["gallery.json", "parts.json", "../../public/ui/icons.json"].map((f) =>
      fetch(new URL(f, base), { cache: "no-store" }).then((r) => r.json()),
    ),
  )
  setIcons(icons)
  // 자료 오류 글은 견본 자료(parts.json labels) — 화면 글을 코드에 두지 않음(문구 검사)
  const L = parts.labels
  const q = new URLSearchParams(location.search)
  const s = q.get("s") ?? "a"
  const look = parts.sian[s] ?? parts.sian.a
  const html = document.documentElement
  html.dataset.theme = q.get("theme") ?? "light"
  html.dataset.sian = s
  html.dataset.density = look.density
  html.dataset.radius = look.radius
  document.title = `${look.name} · ${parts.labels.gallery}`
  const root = /** @type {HTMLElement} */ (document.getElementById("gallery"))
  /** @type {string[]} */
  const errors = []
  const ov = q.get("ov")
  if (ov) {
    const o = /** @type {Over[]} */ (gallery.overlays).find((x) => x.id === ov)
    if (!o?.kind) errors.push(`${ov}: ${L.ovMissing}`)
    else {
      root.dataset.ov = ov
      try {
        root.append(overlayFrame(o, parts.copy?.close))
      } catch (e) {
        errors.push(`${ov}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
    if (root.querySelector("[data-unknown]")) errors.push(`${ov}: ${L.unknown}`)
    for (const v of root.querySelectorAll("svg[data-missing]"))
      errors.push(
        `${ov}: ${L.noIcon} ${v instanceof SVGElement ? v.dataset.i : ""}`,
      )
    if (errors.length) root.dataset.errors = errors.join(" · ")
    root.removeAttribute("aria-busy")
    return
  }
  root.append(el("h1", "g-title", `${look.name} · ${parts.labels.gallery}`))
  for (const role of /** @type {Role[]} */ (gallery.roles)) {
    const item = el("div", "g-item")
    item.append(el("p", "g-name", `${role.name} · ${role.kui ?? "—"}`))
    const sec = el("section", "g-role")
    sec.dataset.role = role.id
    sec.style.setProperty("--g-w", String(role.w))
    // 그리지 못한 역할은 #gallery[data-errors]에 적어 대조 스크립트가 막게(자료 꼴이 parts.js와 다를 때)
    try {
      if (role.cols) {
        const wrap = el("div", "s-tablew")
        wrap.append(tableOf(role.cols, []))
        sec.append(wrap)
      } else if (role.part) sec.append(part(role.part))
    } catch (e) {
      errors.push(`${role.id}: ${e instanceof Error ? e.message : String(e)}`)
    }
    if (sec.querySelector("[data-unknown]"))
      errors.push(`${role.id}: ${L.unknown}`)
    // 아이콘 표(icons.json)에 없는 이름 — 빈 칸을 잰 채 지나가지 않게(scripts/sian-data.mjs가 gallery.json 아이콘도 모음)
    for (const v of sec.querySelectorAll("svg[data-missing]"))
      errors.push(
        `${role.id}: ${L.noIcon} ${v instanceof SVGElement ? v.dataset.i : ""}`,
      )
    item.append(sec)
    root.append(item)
  }
  if (errors.length) root.dataset.errors = errors.join(" · ")
  root.removeAttribute("aria-busy")
}

main()
