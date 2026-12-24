// 그려진 글 대비 검사(디자인 D5 — 결정 D-031) — page.evaluate에 넘기는 함수라 바깥 이름을 쓰지 않는다
//   틀(.w-frame) 안 보이는 글 조각마다 글색과 실제 바탕(조상 배경색을 차례로 겹쳐 합성)의 대비를 WCAG 2 상대 휘도로 잰다
//   기준: 보통 글 4.5 · 큰 글(24px 이상 · 굵게 18.66px 이상) 3(WCAG 1.4.3 AA). 꺼진 컨트롤(disabled · aria-disabled)과 그 칸 상자 안 글(앞붙이 · 뒤붙이)은 WCAG가 뺀다
//   입력 칸이 비어 있으면 자리 글(::placeholder)도 잰다. 색은 캔버스에 칠해 읽는다(oklch · color-mix 꼴도 sRGB로)
//   바탕에 그림(background-image)이 깔린 글은 잴 수 없어 「바탕 그림」으로 따로 센다(빼지 않고 보고)

/**
 * @returns {{ low: string[], unknown: string[] }}
 */
export function contrastCheck() {
  const cv = document.createElement("canvas")
  cv.width = cv.height = 1
  const cx = /** @type {CanvasRenderingContext2D} */ (
    cv.getContext("2d", { willReadFrequently: true })
  )
  /** @param {string} c @returns {[number, number, number, number]} */
  const rgba = (c) => {
    cx.clearRect(0, 0, 1, 1)
    cx.fillStyle = "#000"
    cx.fillStyle = c
    cx.fillRect(0, 0, 1, 1)
    const d = cx.getImageData(0, 0, 1, 1).data
    return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0, (d[3] ?? 0) / 255]
  }
  /** 위 색(a)을 아래 색(b — 불투명)에 겹침 @param {number[]} a @param {number[]} b */
  const over = (a, b) => {
    const t = a[3] ?? 1
    return [0, 1, 2].map((i) => (a[i] ?? 0) * t + (b[i] ?? 0) * (1 - t))
  }
  /** @param {number[]} c */
  const lum = (c) => {
    const f = (/** @type {number} */ v) => {
      const s = v / 255
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * f(c[0] ?? 0) + 0.7152 * f(c[1] ?? 0) + 0.0722 * f(c[2] ?? 0)
  }
  /** @param {number[]} a @param {number[]} b */
  const ratio = (a, b) => {
    const x = lum(a)
    const y = lum(b)
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
  }
  // 맨 아래 바탕 — 문서 뿌리의 배경(투명이면 흰색)
  const rootBg = rgba(
    getComputedStyle(document.documentElement).backgroundColor,
  )
  const base = rootBg[3] > 0 ? over(rootBg, [255, 255, 255]) : [255, 255, 255]

  /** 바탕 — 그림이 있으면 null @param {Element} e @returns {number[] | null} */
  const backOf = (e) => {
    /** @type {number[][]} */
    const layers = []
    /** @type {Element | null} */
    let up = e
    while (up) {
      const cs = getComputedStyle(up)
      if (cs.backgroundImage !== "none") return null
      const c = rgba(cs.backgroundColor)
      if (c[3] > 0) {
        layers.push(c)
        if (c[3] >= 1) break
      }
      up = up.parentElement
    }
    let bg = base
    for (const l of layers.reverse()) bg = over(l, bg)
    return bg
  }
  /** 조상 불투명도 곱 @param {Element} e */
  const alphaOf = (e) => {
    let a = 1
    /** @type {Element | null} */
    let up = e
    while (up) {
      a *= Number(getComputedStyle(up).opacity)
      up = up.parentElement
    }
    return a
  }
  /** @param {Element} e */
  const hiddenSr = (e) => {
    /** @type {Element | null} */
    let up = e
    while (up) {
      if (getComputedStyle(up).clipPath === "inset(50%)") return true
      up = up.parentElement
    }
    return false
  }
  /** @param {CSSStyleDeclaration} cs */
  const large = (cs) => {
    const px = Number.parseFloat(cs.fontSize)
    return px >= 24 || (px >= 18.66 && Number(cs.fontWeight) >= 700)
  }

  /** @type {Set<string>} */
  const low = new Set()
  /** @type {Set<string>} */
  const unknown = new Set()
  /** @param {Element} e @param {string} text @param {string} color @param {CSSStyleDeclaration} cs */
  const judge = (e, text, color, cs) => {
    const bg = backOf(e)
    const name = text.trim().replace(/\s+/g, " ").slice(0, 24)
    if (!bg) {
      unknown.add(`바탕 그림 “${name}”`)
      return
    }
    const fg = rgba(color)
    fg[3] = (fg[3] ?? 1) * alphaOf(e)
    const r = ratio(over(fg, bg), bg)
    const min = large(cs) ? 3 : 4.5
    if (r < min) low.add(`대비 ${r.toFixed(2)} < ${min} “${name}”`)
  }

  for (const e of document.querySelectorAll(".w-frame *")) {
    if (!(e instanceof HTMLElement)) continue
    if (e.closest(":disabled, [aria-disabled='true']")) continue
    // 꺼진 입력 칸의 앞붙이 · 뒤붙이(「원」 등 — 입력 요소 밖 글)도 그 컴포넌트의 글(SC-3.23 성공 + 경고)
    if (e.closest(".s-control")?.querySelector(":disabled")) continue
    const box = e.getBoundingClientRect()
    if (box.width < 4 || box.height < 4) continue
    const cs = getComputedStyle(e)
    if (cs.visibility !== "visible" || cs.display === "none") continue
    if (
      (e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement) &&
      e.placeholder &&
      !e.value
    ) {
      if (!hiddenSr(e))
        judge(e, e.placeholder, getComputedStyle(e, "::placeholder").color, cs)
      continue
    }
    const own = [...e.childNodes]
      .filter((n) => n.nodeType === Node.TEXT_NODE)
      .map((n) => n.textContent ?? "")
      .join("")
    const text =
      own.trim() ||
      (e instanceof HTMLInputElement && e.type !== "hidden" ? e.value : "") ||
      (e instanceof HTMLTextAreaElement ? e.value : "")
    if (!text.trim()) continue
    if (hiddenSr(e)) continue
    judge(e, text, cs.color, cs)
  }
  return { low: [...low], unknown: [...unknown] }
}
