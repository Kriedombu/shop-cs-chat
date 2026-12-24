// SC-1 상담원 로그인 — 데모 계정 단추 둘(고객사 A · B) · 데모 표시(순서 B3 · 시안 C)
// 상태(screens.md 상태 명세): 로딩(누른 단추만 「들어가는 중」 · 두 번 누를 수 없음) · 오류 · 거절(빈도 한도) · 성공(목록으로) · 데모 상태(준비 중 — 단추 비활성)
//   세션이 끝나 온 때(`ended=1` — 서버가 모르는 쿠키 · 쓰는 도중 401)만 경고 띠 「세션이 끝났습니다」(시안 C 권한 없음 · 처음 온 때는 띠 없음)
import { COPY } from "../../copy.js"
import { el, part, setIcons } from "../ui/parts.js"
import { api, safeNext } from "./lib.js"

const T = COPY.inbox
/** 준비 중일 때 다시 볼 간격(ms) — 서버가 뜰 때 시드는 수 초(결정 D-008) */
const READY_POLL_MS = 2000

/** @param {HTMLElement} root */
async function main(root) {
  setIcons(await (await fetch("/ui/icons.json")).json())
  document.title = `${T.loginTitle} · ${T.product}`

  const frame = el("div", "w-frame")
  frame.dataset.frame = "login"
  frame.dataset.focus = "main"
  const body = el("div", "w-body")
  body.dataset.cols = "1"
  const col = el("main", "w-col")
  col.dataset.key = "main"
  col.setAttribute("aria-label", T.loginTitle)
  body.append(col)
  frame.append(body)

  const notice = el("div", "a-slot")
  notice.setAttribute("aria-live", "polite")
  col.append(
    part({
      k: "title",
      lv: 1,
      i: "messages-square",
      t: T.product,
      sub: T.lead,
    }),
    part({
      k: "banner",
      tone: "info",
      i: "flask-conical",
      t: T.demoTitle,
      d: T.demoBody,
    }),
    notice,
  )
  /** @type {HTMLButtonElement[]} */
  const buttons = []
  for (const [account, tenant, v] of [
    ["agent-a", "a", "primary"],
    ["agent-b", "b", "secondary"],
  ]) {
    const b = /** @type {HTMLButtonElement} */ (
      part({
        k: "button",
        v,
        i: "store",
        t: T.enter[/** @type {"a" | "b"} */ (tenant)],
      })
    )
    b.dataset.account = account
    b.addEventListener("click", () => enter(b))
    buttons.push(b)
    col.append(b)
  }
  root.replaceChildren(frame)
  root.removeAttribute("aria-busy")

  /** @param {string} t @param {"danger" | "warning"} tone */
  const show = (t, tone) =>
    notice.replaceChildren(part({ k: "banner", tone, t }))
  if (new URLSearchParams(location.search).get("ended") === "1")
    show(T.loginEnded, "warning")

  /** 준비 중 — 단추를 끄고, 준비되면 다시 켬 */
  async function waitReady() {
    show(COPY.server.notReady, "warning")
    for (const b of buttons) b.disabled = true
    for (;;) {
      await new Promise((r) => setTimeout(r, READY_POLL_MS))
      const r = await fetch("/healthz", { cache: "no-store" }).catch(() => null)
      if (r?.ok) break
    }
    notice.replaceChildren()
    for (const b of buttons) b.disabled = false
  }

  /** @param {HTMLButtonElement} b */
  async function enter(b) {
    const label = /** @type {HTMLElement} */ (b.querySelector(".s-bt"))
    const before = label.textContent
    for (const x of buttons) x.disabled = true
    b.setAttribute("aria-busy", "true")
    label.textContent = T.entering
    notice.replaceChildren()
    const r = await api("/api/session", {
      method: "POST",
      body: { account: b.dataset.account },
    })
    if (r.status === 200) {
      location.assign(
        safeNext(new URLSearchParams(location.search).get("next")),
      )
      return
    }
    b.removeAttribute("aria-busy")
    label.textContent = before
    for (const x of buttons) x.disabled = false
    if (r.status === 503) return waitReady()
    if (r.status === 429) show(T.loginLimited, "warning")
    else show(T.loginFailed, "danger")
  }
}

main(/** @type {HTMLElement} */ (document.getElementById("app")))
