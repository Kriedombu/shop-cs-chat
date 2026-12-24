// 와이어프레임(wire-shots) · 시안(sian-shots)이 함께 쓰는 배치 검사 — page.evaluate에 넘기는 함수라 바깥 이름을 쓰지 않는다
// 두 견본은 같은 틀 클래스(.w-frame · .w-body · .w-col · .w-rail · .w-win · .w-ov · anchor-name --w-from)를 쓴다(결정 D-027 · D-029)
//   낱말 넘침 — 칸이 좁아 낱말 하나가 칸 폭에 안 들어감(글자가 한 자씩 꺾임). 낱말 안에서 꺾지 않게 하고 재어 봄
//     wire: 영역 상자(.w-r)의 이름 · 본문 · sian: 틀 안 글 잎(자식 요소가 아이콘뿐인 글) — 한 줄 말줄임(text-overflow: ellipsis)은 뜻한 자름 · 아주 긴 낱말(한글 10자 · 그 밖 20자 — 넘침 값)은 어디서나 꺾는 꼴이라 뺌
//   창 화면 밖 · 창 잘림(창 안 스크롤에 숨음) · 창 틀 밖 · 창 첫 화면 밖(여는 영역에 붙지 않은 창) · 여는 단추 가림(붙은 창)
//   머리 줄 꺾임(sian) — 제목 · 아이콘 단추 · 얼굴만 든 줄에서 아이콘 단추가 제목 아래 줄로 떨어짐
//   가운데 아님 — 폭을 정한 쪽 · 포털 · 로그인 틀의 열 묶음은 좌우 여백이 같음
//   shown — 그 화면 ID의 부분(강조 · 창 · 바탕 전체)이 보임

/**
 * @param {{ mode: "wire" | "sian" }} opt
 * @returns {{ layout: string[], shown: boolean }}
 */
export function layoutCheck(opt) {
  /** @param {Element} e */
  const seen = (e) => {
    const r = e.getBoundingClientRect()
    return r.width > 0 && r.height > 0
  }
  /** @param {Element} e */
  const nameOf = (e) =>
    e.querySelector(".w-n")?.textContent ??
    (opt.mode === "sian"
      ? (e.textContent ?? "").trim().slice(0, 24)
      : String(e.className))
  /** @type {string[]} */
  const layout = []
  // 낱말 안에서 꺾지 않게 하는 잠깐 규칙 — 구성 스타일시트(CSSOM)라 제품 화면의 CSP(style-src 'self')에 막히지 않음(<style> 주입은 막힘)
  const probe = new CSSStyleSheet()
  const scope = opt.mode === "wire" ? ".w-r" : ".w-frame"
  probe.replaceSync(
    `${scope}, ${scope} * { overflow-wrap: normal !important; word-break: keep-all !important; }`,
  )
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, probe]
  if (opt.mode === "wire") {
    for (const box of document.querySelectorAll(".w-r"))
      if (
        [...box.querySelectorAll(":scope > .w-n, :scope > .w-b")].some(
          (t) => seen(t) && t.scrollWidth > t.clientWidth + 1,
        )
      )
        layout.push(`낱말 넘침 ${nameOf(box)}`)
  } else {
    /** @type {Set<string>} */
    const hit = new Set()
    for (const t of document.querySelectorAll(".w-frame *")) {
      if (!(t instanceof HTMLElement) || !seen(t)) continue
      // 시각적으로 숨긴 글(아이콘만 보이는 레일의 이름 · 수 · 좁은 표 머리 — clip-path inset(50%) 또는 몇 px 상자)은 뺌
      const box = t.getBoundingClientRect()
      if (box.width < 4 || box.height < 4) continue
      /** @type {Element | null} */
      let up = t
      let hidden = false
      while (up && !hidden) {
        hidden = getComputedStyle(up).clipPath === "inset(50%)"
        up = up.parentElement
      }
      if (hidden) continue
      if ([...t.children].some((c) => c.tagName.toLowerCase() !== "svg"))
        continue
      if (!(t.textContent ?? "").trim()) continue
      const cs = getComputedStyle(t)
      if (cs.textOverflow === "ellipsis" || cs.display === "inline") continue
      // 아주 긴 낱말(한글 10자 · 그 밖 20자 이상 — 넘침 상태 이름 · 이메일 · 주소)은 어디서나 꺾는 것이 kui 꼴(DetailList overflow-wrap: anywhere) — 뺌
      const longest = (t.textContent ?? "")
        .split(/\s+/)
        .reduce((a, b) => (b.length > a.length ? b : a), "")
      if (/[가-힣]/.test(longest) ? longest.length >= 10 : longest.length >= 20)
        continue
      if (t.scrollWidth > t.clientWidth + 1) hit.add(nameOf(t))
    }
    for (const n of hit) layout.push(`낱말 넘침 ${n}`)
    // 머리 줄 꺾임 — 제목 · 아이콘 단추 · 얼굴만 든 줄(위젯 머리 등)에서 아이콘 단추가 제목 아래 줄로 떨어짐(SC-8.1 · SC-8.4 360)
    const head = ".s-title, .s-titlew, .s-ibtn, .s-av"
    for (const row of document.querySelectorAll(
      ".w-frame :is(.s-row, .s-hrow)",
    )) {
      const kids = [...row.children].filter(seen)
      if (!kids.length || kids.some((k) => !k.matches(head))) continue
      const title = kids.find((k) => k.matches(".s-title, .s-titlew"))
      if (!title) continue
      const tb = title.getBoundingClientRect().bottom
      if (
        kids.some(
          (k) =>
            k.matches(".s-ibtn") && k.getBoundingClientRect().top >= tb - 1,
        )
      )
        layout.push(`머리 줄 꺾임 ${nameOf(title)}`)
    }
  }
  document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
    (x) => x !== probe,
  )
  const from = [...document.querySelectorAll("[data-n]")].find(
    (e) =>
      e instanceof HTMLElement &&
      e.style.getPropertyValue("anchor-name") === "--w-from",
  )
  for (const w of document.querySelectorAll(".w-win")) {
    if (!seen(w)) continue
    const r = w.getBoundingClientRect()
    const anchored =
      w.closest(".w-ov")?.hasAttribute("data-from") && from && seen(from)
    if (r.left < -1 || r.right > innerWidth + 1)
      layout.push(`창 화면 밖 ${w.getAttribute("aria-label")}`)
    if (w.scrollHeight > w.clientHeight + 1)
      layout.push(`창 잘림 ${w.getAttribute("aria-label")}`)
    const fr = w.closest(".w-frame")?.getBoundingClientRect()
    if (fr && r.bottom > fr.bottom + 1)
      layout.push(`창 틀 밖 ${w.getAttribute("aria-label")}`)
    // 모바일 틀은 폰 화면 한 장 — 그 알림은 틀 아래 끝(아래 탭 위)이 자리(틀이 첫 화면보다 길어도)
    const phoneToast =
      opt.mode === "sian" &&
      w.closest(".w-ov")?.getAttribute("data-kind") === "toast" &&
      w.closest(".w-frame")?.getAttribute("data-frame") === "mobile"
    if (!anchored && !phoneToast && r.top >= innerHeight)
      layout.push(`창 첫 화면 밖 ${w.getAttribute("aria-label")}`)
    if (anchored && from) {
      const a = from.getBoundingClientRect()
      const x = Math.min(r.right, a.right) - Math.max(r.left, a.left)
      const y = Math.min(r.bottom, a.bottom) - Math.max(r.top, a.top)
      if (x > 2 && y > 2) layout.push(`여는 단추 가림 ${nameOf(from)}`)
    }
  }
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
      const l = Math.min(...cols.map((c) => c.getBoundingClientRect().left))
      const rr = Math.max(...cols.map((c) => c.getBoundingClientRect().right))
      if (Math.abs(l - left - (f.right - rr)) > 2) layout.push("가운데 아님")
    }
  }
  const shown =
    [...document.querySelectorAll("[data-mark], .w-win")].some(seen) ||
    document.querySelector(".w-frame[data-whole]") !== null
  return { layout, shown }
}
