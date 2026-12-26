// SC-4 처리 목록 · SC-4.1 처리 건 상세 · SC-4.2 입금 대조 · SC-4.3 접수 창 · 옆 칸 「처리 건」 카드(순서 B13 · 결정 D-050 R8 – R12)
//   인박스 셸(inbox.js)이 쪽 틀 · 열을 만들고 이 모듈이 그 안을 그린다 — 자료는 API로 받고(스냅샷에 없음),
//   이벤트 return.updated · deposit.updated · 새 스냅샷이 오면 보이는 쪽을 새로 받는다(R7). 옆 칸 카드만 스냅샷 returns에서 그림
//   늦게 온 응답은 버림 — 쪽을 그릴 때마다 차례 번호(view.seq)를 올리고, 받은 뒤 번호가 같을 때만 그림
//   단계 표는 서버와 같은 파일(ui/return-stages.js) — 단추는 표의 「됨」만 보이고, 막힘의 근거는 서버 409
import { COPY } from "../../copy.js"
import { el, icon, part, tableOf, winSlot } from "../ui/parts.js"
import { KINDS, STAGES, forwardStage, pathOf } from "../ui/return-stages.js"
import { api, focusIfStill, messageOf, stamp } from "./lib.js"

const R = COPY.returns
const O = COPY.orders

/** @typedef {import("../ui/return-stages.js").Kind} Kind */
/** @typedef {import("../ui/return-stages.js").Stage} Stage */
/** @typedef {"matched" | "amount_mismatch" | "missing" | "unowned"} Result */
/** 처리 건 요약(api.md) @typedef {{ id: string, no: number, kind: Kind, orderNo: string, stage: Stage, amountDue: number, reconResult: Exclude<Result, "unowned"> | null, product: string, customer: string, conversationId: string, createdAt: string, updatedAt: string, version: number }} Case */
/** @typedef {{ id: string, amount: number, depositorLabel: string, depositedAt: string, link: "auto" | "manual" | null }} Deposit */
/** @typedef {{ id: string, no: number, kind: Kind, amountDue: number, stage: Stage, customer: string, orderNo: string }} PairCase */
/** @typedef {{ deposit: Deposit | null, case: PairCase | null, result: Result }} Row */
/** @typedef {{ frame: () => HTMLElement, go: (path: string) => void, toast: (t: string) => void, sectionTitle: (box: Element) => Element }} Ctx */

/** 한 쪽 줄 수(가정 A4) */
const PAGE_ROWS = 20
const REASON_MAX = 500
const AMOUNT_MAX = 10_000_000
const ORDER_NO = /^[A-Za-z0-9-]{1,32}$/
/** @type {Result[]} */
const RESULTS = ["matched", "amount_mismatch", "missing", "unowned"]

/** @type {Record<Stage, string>} */
const STAGE_TONE = {
  received: "neutral",
  pickup_requested: "info",
  picked_up: "info",
  inspecting: "info",
  awaiting_deposit: "warning",
  done: "success",
  rejected: "danger",
}
/** @type {Record<Result, string>} */
const RESULT_TONE = {
  matched: "success",
  amount_mismatch: "warning",
  missing: "danger",
  unowned: "neutral",
}
/** @type {Record<Kind, string>} */
const KIND_ICON = {
  exchange: "package-open",
  return: "undo-2",
  refund: "receipt",
}

/** 글자 수(코드 포인트) @param {string} s */
const chars = (s) => [...s].length
/** @param {Element} root @param {string} sel */
const sub = (root, sel) => /** @type {HTMLElement} */ (root.querySelector(sel))
/** @param {HTMLElement} slot @param {Element | null} e */
const put = (slot, e) => slot.replaceChildren(...(e ? [e] : []))
/** 목록 주소 @param {Stage | null} stage */
const listUrl = (stage) => `/inbox/returns${stage ? `?stage=${stage}` : ""}`
/** 대조 주소 @param {Result | null} result */
const depositsUrl = (result) =>
  `/inbox/deposits${result ? `?result=${result}` : ""}`
/** 주소의 값 하나(모르는 값이면 null) @template {string} V @param {string} key @param {V[]} known @returns {V | null} */
function queryOf(key, known) {
  const v = new URLSearchParams(location.search).get(key)
  return v && known.includes(/** @type {V} */ (v)) ? /** @type {V} */ (v) : null
}

/** 단계 알약(표지 data-stage — 시험 위생 ⑳) @param {Stage} s */
function stageBadge(s) {
  const b = /** @type {HTMLElement} */ (
    part({ k: "badge", t: R.stage[s], tone: STAGE_TONE[s], dot: true })
  )
  b.dataset.stage = s
  return b
}
/** 대조 결과 알약(표지 data-result) @param {Result} r */
function resultBadge(r) {
  const b = /** @type {HTMLElement} */ (
    part({ k: "badge", t: R.result[r], tone: RESULT_TONE[r] })
  )
  b.dataset.result = r
  return b
}
/** 「손으로 이음」 알약 */
function manualBadge() {
  const b = /** @type {HTMLElement} */ (
    part({ k: "badge", t: R.manual, tone: "neutral", v: "outline" })
  )
  b.dataset.manual = ""
  return b
}
/** 쪽 안 링크(새 탭 · 가운데 누름은 브라우저에 맡김) @param {Ctx} ctx @param {HTMLElement} a @param {string} path */
function linkTo(ctx, a, path) {
  a.setAttribute("href", path)
  a.addEventListener("click", (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    ctx.go(path)
  })
  return a
}
/** 쪽 제목 줄 — h1(초점 받음) + 모의 알약 @param {string} t @param {string} mock */
function pageHead(t, mock) {
  const head = el("div", "s-row")
  const title = /** @type {HTMLElement} */ (part({ k: "title", lv: 1, t }))
  title.setAttribute("tabindex", "-1")
  head.append(
    title,
    part({ k: "badge", tone: "accent", i: "flask-conical", t: mock }),
  )
  return { head, h1: title }
}
/** 탭 줄(알약) — 화살표로 옮김 · 고르면 on(i) @param {string} label @param {{ t: string, n: number }[]} items @param {number} sel @param {string} panelId @param {(i: number) => void} on */
function tabRow(label, items, sel, panelId, on) {
  const tabs = /** @type {HTMLElement} */ (
    part({ k: "tabs", v: "pill", label, items, sel })
  )
  const all = /** @type {HTMLButtonElement[]} */ ([
    ...tabs.querySelectorAll("[role='tab']"),
  ])
  all.forEach((b, i) => {
    b.type = "button"
    b.id = `${panelId}-tab-${i}`
    b.tabIndex = i === sel ? 0 : -1
    b.setAttribute("aria-controls", panelId)
    b.addEventListener("click", () => on(i))
    b.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return
      e.preventDefault()
      const j =
        (i + (e.key === "ArrowRight" ? 1 : -1) + all.length) % all.length
      all[j].focus()
      on(j)
    })
  })
  return tabs
}
/** 고른 탭 표시만 바꿈(초점 · 단추를 지킴) @param {Element} tabs @param {number} sel @param {HTMLElement} panel */
function markTabs(tabs, sel, panel) {
  tabs.querySelectorAll("[role='tab']").forEach((b, i) => {
    const tab = /** @type {HTMLElement} */ (b)
    tab.setAttribute("aria-selected", i === sel ? "true" : "false")
    tab.tabIndex = i === sel ? 0 : -1
    if (i === sel) panel.setAttribute("aria-labelledby", b.id)
  })
}
/** 탭 수 배지만 바꿈 @param {Element} tabs @param {number[]} counts */
function countTabs(tabs, counts) {
  tabs.querySelectorAll("[role='tab'] .s-count").forEach((c, i) => {
    c.textContent = String(counts[i] ?? 0)
  })
}
/** 띠 + 동작 단추(kui Alert — 동작은 글 아래) @param {string} tone @param {string} t @param {Element} [act] */
function bannerWith(tone, t, act) {
  const b = part({ k: "banner", tone, t })
  if (act) sub(b, ".s-bb").append(act)
  return b
}
/** 쪽 넘김(20줄 — 가정 A4) @param {number} total @param {number} cur @param {(n: number) => void} on */
function pager(total, cur, on) {
  const pages = Math.ceil(total / PAGE_ROWS)
  if (pages <= 1) return null
  const from = (cur - 1) * PAGE_ROWS + 1
  const nav = part({
    k: "pager",
    label: R.pager,
    t: R.range(from, Math.min(total, cur * PAGE_ROWS), total),
    pages: Array.from({ length: pages }, (_, i) => i + 1),
    cur,
    prev: R.prev,
    next: R.next,
  })
  nav.querySelectorAll("button.s-pg").forEach((b) => {
    const btn = /** @type {HTMLButtonElement} */ (b)
    btn.type = "button"
    const to =
      btn.dataset.nav === "prev"
        ? cur - 1
        : btn.dataset.nav === "next"
          ? cur + 1
          : Number(btn.textContent)
    if (to < 1 || to > pages) btn.disabled = true
    else if (to !== cur) btn.addEventListener("click", () => on(to))
  })
  return nav
}
/** 표 감싸개(좁으면 줄마다 쌓은 카드 — parts.css sianTable) @param {Element} table */
function tableBox(table) {
  const w = el("div", "s-tablew")
  w.append(table)
  return w
}

/**
 * @param {Ctx} ctx
 */
export function createReturns(ctx) {
  /** 보이는 쪽 · 차례 번호(늦은 응답 버림) */
  const view = {
    /** @type {"list" | "detail" | "deposits" | null} */ kind: /** @type {"list" | "detail" | "deposits" | null} */ (
      null
    ),
    seq: 0,
    /** @type {string | null} */ id: /** @type {string | null} */ (null),
    /** 단계를 바꾸는 중(그동안 이벤트로 다시 받지 않음 — 끝나면 받음) */
    busy: false,
    /** 바쁜 동안 온 바뀜 */
    stale: false,
  }
  /** SC-4 목록 상태 */
  const list = {
    /** @type {Case[] | null} */ items: /** @type {Case[] | null} */ (null),
    /** @type {Stage | null} */ stage: /** @type {Stage | null} */ (null),
    page: 1,
    /** @type {Record<string, HTMLElement>} */ $: {},
  }
  /** SC-4.2 대조 상태 */
  const recon = {
    /** @type {{ rows: Row[], summary: Record<Result, { count: number, amount: number }> } | null} */ data: /** @type {any} */ (
      null
    ),
    /** @type {Result | null} */ result: /** @type {Result | null} */ (null),
    /** @type {Record<string, HTMLElement>} */ $: {},
    /** 열린 서랍 다시 채우기 @type {(() => void) | null} */ drawer:
      /** @type {(() => void) | null} */ (null),
  }
  /** SC-4.1 상세 상태 @type {Record<string, HTMLElement>} */
  const detail$ = {}

  // ───── SC-4 처리 목록 ─────

  /** @param {HTMLElement} col @param {boolean} focus */
  function listPage(col, focus) {
    view.kind = "list"
    view.id = null
    const seq = ++view.seq
    list.stage = queryOf("stage", STAGES)
    list.page = 1
    const { head, h1 } = pageHead(R.title, R.mock)
    const panel = el("div", "a-retpanel")
    panel.id = "a-returns-panel"
    panel.setAttribute("role", "tabpanel")
    const tabs = tabRow(
      R.stageTabs,
      [{ t: R.all, n: 0 }, ...STAGES.map((s) => ({ t: R.stage[s], n: 0 }))],
      list.stage ? STAGES.indexOf(list.stage) + 1 : 0,
      panel.id,
      (i) => {
        list.stage = i === 0 ? null : STAGES[i - 1]
        list.page = 1
        history.replaceState(null, "", listUrl(list.stage))
        markTabs(tabs, i, panel)
        drawList()
      },
    )
    const band = el("div", "a-slot")
    const notice = el("div", "a-slot")
    notice.setAttribute("role", "status")
    const total = el("p", "s-hint a-total")
    const body = el("div", "a-slot")
    const pages = el("div", "a-slot")
    panel.append(total, body, pages)
    Object.assign(list.$, { tabs, band, notice, total, body, pages, panel })
    markTabs(tabs, list.stage ? STAGES.indexOf(list.stage) + 1 : 0, panel)
    col.replaceChildren(head, tabs, band, notice, panel)
    put(body, part({ k: "skeleton", l: 6, v: "table" }))
    if (focus) h1.focus()
    void loadList(seq)
  }

  /** @param {number} seq */
  async function loadList(seq) {
    const r = await api("/api/inbox/returns")
    if (seq !== view.seq) return
    if (r.status !== 200) {
      list.items = null
      const retry = /** @type {HTMLButtonElement} */ (
        part({ k: "button", v: "secondary", sz: "sm", t: R.retry })
      )
      retry.addEventListener("click", () => {
        put(list.$.body, part({ k: "skeleton", l: 6, v: "table" }))
        put(list.$.notice, null)
        void loadList(view.seq)
      })
      put(list.$.notice, bannerWith("danger", R.loadFailed, retry))
      put(list.$.body, null)
      return
    }
    list.items = /** @type {Case[]} */ (r.data.items)
    drawList()
  }

  /** 목록 그리기 — 탭 수 · 경고 띠 · 총 수 · 표 · 쪽 넘김 */
  function drawList() {
    const items = list.items
    if (!items) return
    const counts = [
      items.length,
      ...STAGES.map((s) => items.filter((x) => x.stage === s).length),
    ]
    countTabs(list.$.tabs, counts)
    const bad = items.filter(
      (x) => x.reconResult === "amount_mismatch" || x.reconResult === "missing",
    ).length
    if (bad) {
      const a = linkTo(
        ctx,
        /** @type {HTMLElement} */ (part({ k: "link", t: R.toDeposits })),
        "/inbox/deposits",
      )
      put(list.$.band, bannerWith("warning", R.mismatchBand(bad), a))
    } else put(list.$.band, null)
    const shown = items.filter((x) => !list.stage || x.stage === list.stage)
    list.$.total.textContent = R.total(shown.length)
    const pages = Math.max(1, Math.ceil(shown.length / PAGE_ROWS))
    if (list.page > pages) list.page = pages
    if (!shown.length) {
      put(
        list.$.body,
        part({
          k: "empty",
          i: "package-open",
          t: items.length ? R.emptyStage : R.empty,
        }),
      )
      put(list.$.pages, null)
      return
    }
    const rows = shown.slice((list.page - 1) * PAGE_ROWS, list.page * PAGE_ROWS)
    put(list.$.body, tableBox(listTable(rows)))
    put(
      list.$.pages,
      pager(shown.length, list.page, (n) => {
        list.page = n
        drawList()
        focusIfStill(null, list.$.total)
      }),
    )
  }

  /** @param {Case[]} rows */
  function listTable(rows) {
    const table = tableOf(
      [
        {
          k: "col",
          h: R.col.orderNo,
          v: rows.map((x) => ({ k: "link", t: x.orderNo })),
        },
        {
          k: "col",
          h: R.col.createdAt,
          v: rows.map((x) => stamp(x.createdAt)),
        },
        { k: "col", h: R.col.kind, v: rows.map((x) => R.kind[x.kind]) },
        { k: "col", h: R.col.product, v: rows.map((x) => x.product) },
        { k: "col", h: R.col.customer, v: rows.map((x) => x.customer) },
        {
          k: "col",
          h: R.col.amountDue,
          num: true,
          v: rows.map((x) => O.won(x.amountDue)),
        },
        { k: "col", h: R.col.recon, v: rows.map(() => "") },
        { k: "col", h: R.col.stage, v: rows.map(() => "") },
        { k: "col", h: R.col.action, v: rows.map(() => "") },
      ],
      [],
    )
    table.querySelectorAll("tbody tr").forEach((tr, i) => {
      const x = rows[i]
      const row = /** @type {HTMLElement} */ (tr)
      row.dataset.id = x.id
      const tds = /** @type {HTMLElement[]} */ ([...tr.children])
      linkTo(ctx, sub(tds[0], "a"), `/inbox/returns/${x.id}`)
      tds[6].replaceChildren(
        x.reconResult
          ? resultBadge(x.reconResult)
          : document.createTextNode(R.noRecon),
      )
      tds[7].replaceChildren(stageBadge(x.stage))
      tds[8].replaceChildren(nextCell(x))
    })
    return table
  }

  /** 줄 끝 다음 단계 — 테두리 단추 하나 · 입금 기다림인데 맞지 않으면 글 · 끝 · 거절은 비움 @param {Case} x */
  function nextCell(x) {
    const to = forwardStage(x.stage, x.amountDue, x.reconResult === "matched")
    if (!to) {
      if (x.stage === "awaiting_deposit")
        return part({ k: "text", tone: "muted", size: "x", t: R.waitDeposit })
      return document.createTextNode("")
    }
    const b = /** @type {HTMLButtonElement} */ (
      part({ k: "button", v: "secondary", sz: "sm", t: R.to(R.stage[to]) })
    )
    b.dataset.next = to
    b.addEventListener("click", () => void moveFromList(x, to, b))
    return b
  }

  /** @param {Case} x @param {Stage} to @param {HTMLButtonElement} b */
  async function moveFromList(x, to, b) {
    const seq = view.seq
    b.disabled = true
    b.setAttribute("aria-busy", "true")
    sub(b, ".s-bt").textContent = R.moving
    view.busy = true
    const r = await api(`/api/inbox/returns/${x.id}/stage`, {
      method: "POST",
      body: { stage: to, version: x.version },
    })
    view.busy = false
    if (seq !== view.seq) return
    if (r.status === 200) {
      put(list.$.notice, null)
      ctx.toast(R.moved(R.stage[to]))
    } else
      put(
        list.$.notice,
        part({
          k: "banner",
          tone: r.status === 409 ? "warning" : "danger",
          t:
            r.status === 409
              ? (r.data?.message ?? R.moveFailed)
              : messageOf(r, R.moveFailed),
        }),
      )
    view.stale = false
    // 줄은 새로 받은 목록으로(다른 탭의 바뀜도 함께) — 같은 줄의 단추로 초점
    await loadList(seq)
    if (seq !== view.seq) return
    const again = /** @type {HTMLElement | null} */ (
      list.$.body.querySelector(`tr[data-id="${x.id}"] button`) ??
        list.$.body.querySelector(`tr[data-id="${x.id}"] a`)
    )
    focusIfStill(list.$.body, again)
  }

  // ───── SC-4.1 처리 건 상세 ─────

  /** @param {string} id @param {HTMLElement} main @param {HTMLElement} side @param {boolean} focus */
  function detailPage(id, main, side, focus) {
    view.kind = "detail"
    view.id = id
    const seq = ++view.seq
    const back = /** @type {HTMLElement} */ (
      part({ k: "link", i: "arrow-left", t: R.back })
    )
    linkTo(ctx, back, "/inbox/returns")
    const body = el("div", "a-slot a-retdetail")
    const notice = el("div", "a-slot")
    notice.setAttribute("role", "status")
    Object.assign(detail$, { main, side, body, notice, back })
    main.replaceChildren(back, body)
    put(body, part({ k: "skeleton", l: 8 }))
    side.replaceChildren(part({ k: "skeleton", l: 4 }))
    void loadDetail(seq, focus)
  }

  /** @param {number} seq @param {boolean} focus */
  async function loadDetail(seq, focus) {
    const id = /** @type {string} */ (view.id)
    const r = await api(`/api/inbox/returns/${id}`)
    if (seq !== view.seq) return
    if (r.status === 404) {
      document.title = `${R.notFound} · ${COPY.inbox.product}`
      const h = /** @type {HTMLElement} */ (
        part({ k: "title", lv: 1, t: R.notFound })
      )
      h.setAttribute("tabindex", "-1")
      detail$.body.replaceChildren(
        h,
        part({ k: "empty", i: "package-open", t: COPY.errors.not_found }),
      )
      detail$.side.replaceChildren()
      if (focus) focusIfStill(detail$.main, h)
      return
    }
    if (r.status !== 200) {
      const retry = /** @type {HTMLButtonElement} */ (
        part({ k: "button", v: "secondary", sz: "sm", t: R.retry })
      )
      retry.addEventListener("click", () => {
        put(detail$.body, part({ k: "skeleton", l: 8 }))
        void loadDetail(view.seq, true)
      })
      detail$.body.replaceChildren(bannerWith("danger", R.detailFailed, retry))
      return
    }
    drawDetail(r.data)
    if (focus) focusIfStill(detail$.main, sub(detail$.body, "h1"))
  }

  /** @param {any} d 상세(api.md) */
  function drawDetail(d) {
    /** @type {Case} */
    const c = d
    document.title = `${R.caseNo(c.no)} · ${COPY.inbox.product}`
    const head = el("div", "s-row a-rethead")
    const title = /** @type {HTMLElement} */ (
      part({ k: "title", lv: 1, t: R.caseNo(c.no) })
    )
    title.setAttribute("tabindex", "-1")
    const acts = el("div", "s-row a-retacts")
    /** @type {Stage[]} */
    const next = d.next
    if (next.includes("rejected")) {
      const reject = /** @type {HTMLButtonElement} */ (
        part({ k: "button", v: "secondary", tone: "danger", t: R.reject })
      )
      reject.dataset.next = "rejected"
      reject.addEventListener("click", async () => {
        // 사용자가 확인 창에 답한 뒤에만 보냄
        if (await confirmReject(reject))
          void moveFromDetail(c, "rejected", reject)
      })
      acts.append(reject)
    }
    const forward = next.find((s) => s !== "rejected")
    if (forward) {
      const b = /** @type {HTMLButtonElement} */ (
        part({ k: "button", v: "primary", t: R.to(R.stage[forward]) })
      )
      b.dataset.next = forward
      b.addEventListener("click", () => void moveFromDetail(c, forward, b))
      acts.append(b)
    } else if (c.stage === "awaiting_deposit")
      acts.append(
        part({ k: "text", tone: "muted", size: "x", t: R.waitDeposit }),
      )
    head.append(title, stageBadge(c.stage), acts)
    const meta = part({
      k: "text",
      tone: "muted",
      size: "x",
      t: `${R.col.createdAt} ${stamp(c.createdAt)} · ${R.kind[c.kind]}`,
    })

    // 단계 띠(R2) — 받을 금액 0이면 입금 기다림 칸 없음 · 끝 칸 이름은 종류마다 · 거절이면 거절된 단계 뒤에 「거절」
    /** @type {{ kind: string, stage: Stage, agentName: string | null, depositAmount: number | null, at: string }[]} */
    const hist = d.history
    const reached = new Map(
      hist.filter((h) => h.kind === "stage").map((h) => [h.stage, stamp(h.at)]),
    )
    const path = pathOf(c.amountDue)
    const nameOf = (/** @type {Stage} */ s) =>
      s === "done" ? R.doneStep[c.kind] : R.stage[s]
    /** @type {{ t: string, d?: string, st?: string }[]} */
    let items
    let cur
    if (c.stage === "rejected") {
      const at =
        hist.filter((h) => h.kind === "stage" && h.stage !== "rejected").at(-1)
          ?.stage ?? "received"
      const upto = path.slice(0, path.indexOf(at) + 1)
      items = [
        ...upto.map((s) => ({ t: nameOf(s), d: reached.get(s), st: "done" })),
        { t: R.stage.rejected, d: reached.get("rejected"), st: "fail" },
      ]
      cur = items.length - 1
    } else {
      items = path.map((s) => ({ t: nameOf(s), d: reached.get(s) }))
      cur = path.indexOf(c.stage)
      if (c.stage === "done") items = items.map((x) => ({ ...x, st: "done" }))
    }
    const steps = part({ k: "steps", label: R.steps, cur, items })

    const pickup = d.pickup.status
    const facts = ctx.sectionTitle(
      part({
        k: "kv",
        items: [
          [R.reason, d.reason],
          [
            R.pickup,
            [
              {
                k: "badge",
                t: R.pickupStatus[
                  /** @type {"before" | "waiting" | "done"} */ (pickup)
                ],
                tone:
                  pickup === "done"
                    ? "success"
                    : pickup === "waiting"
                      ? "info"
                      : "neutral",
                i: "truck",
              },
              " ",
              { k: "badge", t: R.mockPickup, tone: "accent", v: "outline" },
            ],
          ],
        ],
      }),
    )
    const goods = ctx.sectionTitle(
      part({
        k: "list",
        title: R.items,
        items: d.order.items.map((/** @type {any} */ i) => ({
          i: "package",
          t: O.item(i.name, i.qty),
        })),
      }),
    )
    const amounts = ctx.sectionTitle(
      part({
        k: "kv",
        title: R.amounts,
        items: [
          [R.orderAmount, O.won(d.order.amount)],
          [R.amountDue, { k: "text", strong: true, t: O.won(c.amountDue) }],
        ],
      }),
    )
    const reconBox = ctx.sectionTitle(reconCard(d))
    const log = ctx.sectionTitle(
      part({
        k: "timeline",
        title: R.history,
        items: hist.map((h) => historyItem(h, d)),
      }),
    )
    const notice = detail$.notice
    detail$.body.replaceChildren(
      head,
      meta,
      notice,
      steps,
      facts,
      goods,
      amounts,
      reconBox,
      log,
    )
    detail$.body.dataset.stage = c.stage

    // 옆 칸 — 손님 → 배송 주소 → 원주문 → 원래 대화(R9 · 와이어프레임 W5-4)
    const side = detail$.side
    const toConv = /** @type {HTMLElement} */ (
      part({ k: "link", i: "message-circle", t: R.toConversation })
    )
    linkTo(ctx, toConv, `/inbox/c/${c.conversationId}`)
    side.replaceChildren(
      ctx.sectionTitle(
        part({
          k: "kv",
          title: R.customer,
          items: [
            [R.customer, c.customer],
            [
              R.channel,
              COPY.inbox.channel[
                /** @type {"web" | "store" | "email"} */ (d.channel)
              ],
            ],
          ],
        }),
      ),
      ctx.sectionTitle(
        part({
          k: "kv",
          title: R.address,
          items: [[R.address, d.order.address]],
        }),
      ),
      ctx.sectionTitle(
        part({
          k: "kv",
          title: R.order,
          ti: "shopping-bag",
          items: [
            [O.no, d.order.orderNo],
            [O.amount, O.won(d.order.amount)],
            [
              O.payment,
              O.paymentStatus[
                /** @type {keyof typeof O.paymentStatus} */ (
                  d.order.paymentStatus
                )
              ] ?? d.order.paymentStatus,
            ],
            [O.orderedAt, stamp(d.order.orderedAt)],
          ],
        }),
      ),
      toConv,
    )
  }

  /** 입금 대조 결과 칸 @param {any} d */
  function reconCard(d) {
    /** @type {any[]} */
    const items = []
    if (d.amountDue === 0) items.push({ k: "para", t: R.reconNone })
    else if (!d.deposit && !d.reconResult)
      items.push({ k: "para", t: R.reconWaiting })
    const box = /** @type {HTMLElement} */ (
      part({ k: "card", title: R.recon, items })
    )
    if (d.reconResult || d.deposit) {
      const row = el("div", "s-row a-reconrow")
      if (d.reconResult) row.append(resultBadge(d.reconResult))
      if (d.deposit) {
        row.append(
          part({ k: "text", strong: true, t: O.won(d.deposit.amount) }),
          part({
            k: "text",
            tone: "muted",
            size: "x",
            t: R.depositLine(d.deposit.depositorLabel, stamp(d.deposit.at)),
          }),
        )
        if (d.deposit.link === "manual") row.append(manualBadge())
      }
      const b = box.querySelector(".s-cb") ?? box
      b.append(row)
    }
    return box
  }

  /** 처리 기록 한 줄(옛것 위) @param {{ kind: string, stage: Stage, agentName: string | null, depositAmount: number | null, at: string }} h @param {any} d */
  function historyItem(h, d) {
    const at = stamp(h.at)
    if (h.kind === "link")
      return h.agentName
        ? {
            i: "link",
            t: R.hLink(h.agentName, O.won(h.depositAmount ?? 0)),
            at,
          }
        : { i: "wallet", t: R.hAuto, at }
    if (h.stage === "received")
      return {
        i: "file-plus",
        t: R.hReceived(
          h.agentName ?? "",
          R.kind[/** @type {Kind} */ (d.kind)],
          d.reason,
        ),
        at,
      }
    return {
      i: h.stage === "rejected" ? "circle-x" : "arrow-right",
      tone: h.stage === "rejected" ? "danger" : undefined,
      t: R.hStage(h.agentName ?? "", R.stage[h.stage]),
      at,
    }
  }

  /** @param {Case} c @param {Stage} to @param {HTMLButtonElement} b */
  async function moveFromDetail(c, to, b) {
    const seq = view.seq
    b.disabled = true
    b.setAttribute("aria-busy", "true")
    sub(b, ".s-bt").textContent = R.moving
    view.busy = true
    const r = await api(`/api/inbox/returns/${c.id}/stage`, {
      method: "POST",
      body: { stage: to, version: c.version },
    })
    view.busy = false
    if (seq !== view.seq) return
    const tone =
      r.status === 200 ? "success" : r.status === 409 ? "warning" : "danger"
    const t =
      r.status === 200
        ? R.moved(R.stage[to])
        : r.status === 409
          ? (r.data?.message ?? R.moveFailed)
          : messageOf(r, R.moveFailed)
    put(detail$.notice, part({ k: "banner", tone, t }))
    view.stale = false
    await loadDetail(seq, false)
    if (seq !== view.seq) return
    // 누른 단추 자리(다음 단추 · 없으면 제목)로
    const again = /** @type {HTMLElement | null} */ (
      detail$.body.querySelector(".a-retacts button.s-btn[data-v='primary']") ??
        detail$.body.querySelector("h1")
    )
    focusIfStill(detail$.main, again)
  }

  /** 거절 확인 창(SC-4.4 꼴 — 「거절하면 되돌릴 수 없습니다」) @param {HTMLButtonElement} from @returns {Promise<boolean>} */
  function confirmReject(from) {
    return new Promise((done) => {
      const dlg = /** @type {HTMLDialogElement} */ (
        el("dialog", "w-ov a-dialog")
      )
      dlg.dataset.kind = "dialog"
      const win = el("section", "w-win s-win")
      const title = /** @type {HTMLElement} */ (
        part({ k: "title", lv: 2, t: R.rejectTitle })
      )
      title.id = "a-reject-title"
      dlg.setAttribute("aria-labelledby", title.id)
      const cancel = /** @type {HTMLButtonElement} */ (
        part({ k: "button", v: "secondary", t: R.cancel })
      )
      const yes = /** @type {HTMLButtonElement} */ (
        part({ k: "button", v: "danger", t: R.rejectConfirm })
      )
      cancel.autofocus = true
      const acts = el("div", "s-cf")
      acts.append(cancel, yes)
      win.append(
        title,
        part({ k: "banner", tone: "warning", t: R.rejectBody }),
        acts,
      )
      winSlot("dialog", win)
      dlg.append(win)
      let answered = false
      const finish = (/** @type {boolean} */ ok) => {
        if (answered) return
        answered = true
        dlg.close()
        dlg.remove()
        if (!ok) from.focus()
        done(ok)
      }
      cancel.addEventListener("click", () => finish(false))
      yes.addEventListener("click", () => finish(true))
      dlg.addEventListener("cancel", (e) => {
        e.preventDefault()
        finish(false)
      })
      ctx.frame().append(dlg)
      dlg.showModal()
    })
  }

  // ───── SC-4.2 입금 대조 ─────

  /** @param {HTMLElement} col @param {boolean} focus */
  function depositsPage(col, focus) {
    view.kind = "deposits"
    view.id = null
    const seq = ++view.seq
    recon.result = queryOf("result", RESULTS)
    const { head, h1 } = pageHead(R.depositsTitle, R.depositsMock)
    const stats = el("div", "a-slot")
    const panel = el("div", "a-retpanel")
    panel.id = "a-deposits-panel"
    panel.setAttribute("role", "tabpanel")
    const sel = recon.result ? RESULTS.indexOf(recon.result) + 1 : 0
    const tabs = tabRow(
      R.resultTabs,
      [{ t: R.all, n: 0 }, ...RESULTS.map((x) => ({ t: R.result[x], n: 0 }))],
      sel,
      panel.id,
      (i) => {
        recon.result = i === 0 ? null : RESULTS[i - 1]
        history.replaceState(null, "", depositsUrl(recon.result))
        markTabs(tabs, i, panel)
        drawDeposits()
      },
    )
    const notice = el("div", "a-slot")
    notice.setAttribute("role", "status")
    const body = el("div", "a-slot")
    panel.append(body)
    Object.assign(recon.$, { stats, tabs, notice, body, panel })
    markTabs(tabs, sel, panel)
    col.replaceChildren(head, stats, tabs, notice, panel)
    put(body, part({ k: "skeleton", l: 6, v: "table" }))
    if (focus) h1.focus()
    void loadDeposits(seq)
  }

  /** @param {number} seq */
  async function loadDeposits(seq) {
    const r = await api("/api/inbox/deposits")
    if (seq !== view.seq) return
    if (r.status !== 200) {
      recon.data = null
      const retry = /** @type {HTMLButtonElement} */ (
        part({ k: "button", v: "secondary", sz: "sm", t: R.retry })
      )
      retry.addEventListener("click", () => {
        put(recon.$.body, part({ k: "skeleton", l: 6, v: "table" }))
        put(recon.$.notice, null)
        void loadDeposits(view.seq)
      })
      put(recon.$.notice, bannerWith("danger", R.depositsFailed, retry))
      put(recon.$.body, null)
      return
    }
    recon.data = r.data
    drawDeposits()
    recon.drawer?.()
  }

  function drawDeposits() {
    const data = recon.data
    if (!data) return
    const s = data.summary
    put(
      recon.$.stats,
      part({
        k: "stats",
        items: RESULTS.map((x) => ({
          label: R.result[x],
          v: R.count(s[x].count),
          d: O.won(s[x].amount),
          tone: RESULT_TONE[x],
        })),
      }),
    )
    countTabs(recon.$.tabs, [
      data.rows.length,
      ...RESULTS.map((x) => s[x].count),
    ])
    const rows = data.rows.filter(
      (x) => !recon.result || x.result === recon.result,
    )
    if (!rows.length) {
      put(
        recon.$.body,
        part({
          k: "empty",
          i: "wallet",
          t: data.rows.length ? R.depositsEmptyResult : R.depositsEmpty,
        }),
      )
      return
    }
    put(recon.$.body, tableBox(depositTable(rows)))
  }

  /** @param {Row[]} rows */
  function depositTable(rows) {
    const table = tableOf(
      [
        { k: "col", h: R.dcol.deposit, num: true, v: rows.map(() => "") },
        { k: "col", h: R.dcol.case, v: rows.map(() => "") },
        { k: "col", h: R.dcol.result, v: rows.map(() => "") },
        { k: "col", h: R.dcol.action, v: rows.map(() => "") },
      ],
      [],
    )
    table.querySelectorAll("tbody tr").forEach((tr, i) => {
      const x = rows[i]
      const row = /** @type {HTMLElement} */ (tr)
      row.dataset.result = x.result
      if (x.deposit) row.dataset.deposit = x.deposit.id
      if (x.case) row.dataset.case = x.case.id
      // 금액 다름 · 입금 없음 줄은 강조(R10)
      if (x.result === "amount_mismatch" || x.result === "missing")
        row.dataset.tone = RESULT_TONE[x.result]
      const tds = /** @type {HTMLElement[]} */ ([...tr.children])
      tds[0].replaceChildren(
        x.deposit
          ? part({
              k: "stack",
              v: "tight",
              items: [
                { k: "text", strong: true, t: O.won(x.deposit.amount) },
                {
                  k: "text",
                  tone: "muted",
                  size: "x",
                  t: R.depositCell(
                    x.deposit.depositorLabel,
                    stamp(x.deposit.depositedAt),
                  ),
                },
              ],
            })
          : part({ k: "text", tone: "muted", t: R.none }),
      )
      if (x.case) {
        const a = /** @type {HTMLElement} */ (
          part({ k: "link", t: R.caseNo(x.case.no) })
        )
        linkTo(ctx, a, `/inbox/returns/${x.case.id}`)
        const box = el("div", "s-stack")
        box.dataset.v = "tight"
        box.append(
          a,
          part({
            k: "text",
            tone: "muted",
            size: "x",
            t: R.caseCell(
              R.kind[x.case.kind],
              O.won(x.case.amountDue),
              x.case.customer,
            ),
          }),
        )
        tds[1].replaceChildren(box)
      } else
        tds[1].replaceChildren(part({ k: "text", tone: "muted", t: R.none }))
      const res = el("div", "s-row")
      res.append(resultBadge(x.result))
      if (x.deposit?.link === "manual") res.append(manualBadge())
      tds[2].replaceChildren(res)
      tds[3].replaceChildren(rowAction(x))
    })
    return table
  }

  /** 줄 동작 — 금액 다름은 「잇기」(채움 · 짝이 골라진 서랍) · 짝 없는 줄은 「찾아 잇기」(테두리) · 맞음은 없음 @param {Row} x */
  function rowAction(x) {
    if (x.result === "matched") return document.createTextNode("")
    const mismatch = x.result === "amount_mismatch"
    const b = /** @type {HTMLButtonElement} */ (
      part({
        k: "button",
        v: mismatch ? "primary" : "secondary",
        sz: "sm",
        i: "link",
        t: mismatch ? R.link : R.find,
      })
    )
    b.dataset.act = mismatch ? "link" : "find"
    b.addEventListener("click", () => openLinkDrawer(x, b))
    return b
  }

  /**
   * 손으로 잇기 서랍(R10) — 입금 줄이면 후보는 입금 기다림 처리 건 중 맞음이 아닌 것 · 처리 건 줄(입금 없음)이면 이어지지 않은 입금
   * @param {Row} row @param {HTMLButtonElement} from
   */
  function openLinkDrawer(row, from) {
    const seq = view.seq
    const dlg = /** @type {HTMLDialogElement} */ (el("dialog", "w-ov a-dialog"))
    dlg.dataset.kind = "drawer"
    const win = el("section", "w-win s-win")
    const head = el("div", "s-row")
    head.dataset.v = "between"
    const title = /** @type {HTMLElement} */ (
      part({ k: "title", lv: 2, t: R.drawerTitle })
    )
    title.id = "a-link-drawer-title"
    dlg.setAttribute("aria-labelledby", title.id)
    const x = /** @type {HTMLButtonElement} */ (
      part({ k: "icon", i: "x", t: COPY.inbox.close })
    )
    head.append(title, x)
    const chosen = el("div", "a-slot")
    const cands = el("div", "a-slot")
    const diff = el("div", "a-slot")
    const notice = el("div", "a-slot")
    notice.setAttribute("role", "status")
    const ok = /** @type {HTMLButtonElement} */ (
      part({ k: "button", v: "primary", i: "link", t: R.link })
    )
    const cancel = /** @type {HTMLButtonElement} */ (
      part({ k: "button", v: "secondary", t: R.cancel })
    )
    const acts = el("div", "s-cf")
    acts.append(ok, cancel)
    win.append(head, chosen, cands, diff, notice, acts)
    winSlot("drawer", win)
    dlg.append(win)
    /** 고른 후보 ID(처리 건 또는 입금) @type {string | null} */
    let pick = row.result === "amount_mismatch" ? (row.case?.id ?? null) : null
    /** 처리 건 후보(입금 줄) @type {Case[]} */
    let caseCands = []
    /** 후보를 받았는지(입금 줄 — 처리 건 줄은 표에서 바로) */
    let loaded = !row.deposit
    let done = false
    const close = () => {
      if (done) return
      done = true
      recon.drawer = null
      dlg.close()
      dlg.remove()
      if (from.isConnected) from.focus()
    }
    const fromDeposit = Boolean(row.deposit)
    /** 지금 상태로 후보 · 차액을 다시 그림(고른 것 · 초점은 지킴) */
    const fill = () => {
      const data = recon.data
      if (!data) return
      // 고른 쪽
      put(
        chosen,
        part({
          k: "kv",
          title: fromDeposit ? R.chosenDeposit : R.chosenCase,
          items:
            fromDeposit && row.deposit
              ? [
                  [R.dcol.deposit, O.won(row.deposit.amount)],
                  [R.depositor, row.deposit.depositorLabel],
                  [R.depositedAt, stamp(row.deposit.depositedAt)],
                ]
              : row.case
                ? [
                    [R.dcol.case, R.caseNo(row.case.no)],
                    [R.amountDue, O.won(row.case.amountDue)],
                    [R.customer, row.case.customer],
                  ]
                : [],
        }),
      )
      /** @type {{ id: string, t: string, d: string, amount: number }[]} */
      const options = fromDeposit
        ? caseCands.map((c) => ({
            id: c.id,
            t: `${R.caseNo(c.no)} · ${R.kind[c.kind]}`,
            d: `${c.customer} · ${R.amountDue} ${O.won(c.amountDue)}`,
            amount: c.amountDue,
          }))
        : data.rows
            .filter(
              (r) => r.deposit && !r.deposit.link && r.result !== "matched",
            )
            .map((r) => {
              const dp = /** @type {Deposit} */ (r.deposit)
              return {
                id: dp.id,
                t: O.won(dp.amount),
                d: R.depositCell(dp.depositorLabel, stamp(dp.depositedAt)),
                amount: dp.amount,
              }
            })
      // 후보를 받은 뒤에만 사라진 고름을 풂(받기 전 빈 후보가 미리 골라 둔 짝을 지우지 않게)
      if (loaded && pick && !options.some((o) => o.id === pick)) pick = null
      const had = cands.contains(document.activeElement)
      if (!options.length) put(cands, part({ k: "para", t: R.noCandidate }))
      else {
        const box = part({
          k: "radios",
          label: fromDeposit ? R.candidatesCase : R.candidatesDeposit,
          v: "card",
          items: options.map((o) => ({ t: o.t, d: o.d, sel: o.id === pick })),
        })
        box.querySelectorAll("input").forEach((input, i) => {
          input.dataset.id = options[i].id
          input.addEventListener("change", () => {
            if (!(/** @type {HTMLInputElement} */ (input).checked)) return
            pick = options[i].id
            drawDiff()
          })
        })
        put(cands, box)
        if (had)
          /** @type {HTMLElement | null} */ (
            cands.querySelector("input:checked") ?? cands.querySelector("input")
          )?.focus()
      }
      const drawDiff = () => {
        const o = options.find((v) => v.id === pick)
        ok.disabled = !o
        if (!o) {
          put(diff, null)
          return
        }
        const base = fromDeposit
          ? (row.deposit?.amount ?? 0)
          : (row.case?.amountDue ?? 0)
        const left = Math.abs(base - o.amount)
        const t = /** @type {HTMLElement} */ (
          part({
            k: "text",
            strong: true,
            tone: left === 0 ? "success" : "danger",
            t: `${R.diff} ${O.won(left)}`,
          })
        )
        t.dataset.diff = String(left)
        put(diff, t)
      }
      drawDiff()
    }
    const loadCands = async () => {
      if (!fromDeposit) return
      const r = await api("/api/inbox/returns?stage=awaiting_deposit")
      if (done || seq !== view.seq) return
      loaded = true
      caseCands =
        r.status === 200
          ? /** @type {Case[]} */ (r.data.items).filter(
              (c) => c.amountDue > 0 && c.reconResult !== "matched",
            )
          : []
      if (r.status !== 200)
        put(notice, part({ k: "banner", tone: "danger", t: R.depositsFailed }))
      fill()
    }
    ok.addEventListener("click", async () => {
      const target = pick
      if (!target) return
      ok.disabled = true
      ok.setAttribute("aria-busy", "true")
      sub(ok, ".s-bt").textContent = R.linking
      const depositId = fromDeposit ? row.deposit?.id : target
      const caseId = fromDeposit ? target : row.case?.id
      const r = await api(`/api/inbox/deposits/${depositId}/link`, {
        method: "POST",
        body: { caseId },
      })
      if (done) return
      ok.removeAttribute("aria-busy")
      sub(ok, ".s-bt").textContent = R.link
      if (r.status === 200) {
        close()
        ctx.toast(R.linked)
        void loadDeposits(view.seq)
        return
      }
      put(
        notice,
        part({
          k: "banner",
          tone: r.status === 409 ? "warning" : "danger",
          t:
            r.status === 409
              ? (r.data?.message ?? R.linkFailed)
              : messageOf(r, R.linkFailed),
        }),
      )
      ok.disabled = false
      await loadCands()
      void loadDeposits(view.seq)
    })
    x.addEventListener("click", close)
    cancel.addEventListener("click", close)
    dlg.addEventListener("cancel", (e) => {
      e.preventDefault()
      close()
    })
    recon.drawer = fill
    fill()
    ctx.frame().append(dlg)
    dlg.showModal()
    const first = /** @type {HTMLElement} */ (
      cands.querySelector("input:checked") ?? cands.querySelector("input") ?? x
    )
    // 사용자가 연 서랍 — 첫 후보(또는 닫기)로
    first.focus()
    void loadCands()
  }

  // ───── SC-4.3 접수 창 · 옆 칸 카드 ─────

  /**
   * 옆 칸 「처리 건」 카드(이 대화의 건 — 스냅샷 returns · 이벤트 return.updated) + 접수 단추
   * @param {{ id: string, returns: Case[], order: { orderNo: string } | null }} c
   */
  function sideCard(c) {
    const box = el("div", "a-retcard")
    const cases = c.returns
    const card = cases.length
      ? part({
          k: "list",
          title: R.card,
          n: String(cases.length),
          items: cases.map((x) => ({
            i: KIND_ICON[x.kind],
            t: `${R.caseNo(x.no)} ${R.kind[x.kind]}`,
            meta: stamp(x.createdAt),
            d: `${x.product} · ${R.amountDue} ${O.won(x.amountDue)}`,
            badges: [
              {
                k: "badge",
                t: R.stage[x.stage],
                tone: STAGE_TONE[x.stage],
                dot: true,
              },
            ],
          })),
        })
      : part({
          k: "card",
          title: R.card,
          items: [{ k: "para", t: R.cardEmpty }],
        })
    card.querySelectorAll(".s-li").forEach((li, i) => {
      const x = cases[i]
      const name = sub(li, ".s-ln")
      const a = el("a", "s-link")
      a.append(el("span", "", name.textContent ?? ""))
      linkTo(ctx, a, `/inbox/returns/${x.id}`)
      name.replaceChildren(a)
      const item = /** @type {HTMLElement} */ (li)
      item.dataset.case = x.id
      const badge = /** @type {HTMLElement | null} */ (
        li.querySelector(".s-badge")
      )
      if (badge) badge.dataset.stage = x.stage
    })
    const open = /** @type {HTMLButtonElement} */ (
      part({ k: "button", v: "secondary", i: "package-open", t: R.open })
    )
    open.dataset.intake = ""
    open.addEventListener("click", () => openIntake(c, open))
    box.append(card, open)
    return box
  }

  /**
   * 교환 · 환불 접수 창(SC-4.3 · R11) — 종류 · 주문 번호(연결된 주문이면 채움) · 까닭 · 받을 금액 · 취소 │ 접수
   * @param {{ id: string, order: { orderNo: string } | null }} c @param {HTMLButtonElement} from
   */
  function openIntake(c, from) {
    const dlg = /** @type {HTMLDialogElement} */ (el("dialog", "w-ov a-dialog"))
    dlg.dataset.kind = "dialog"
    const win = el("section", "w-win s-win")
    const form = /** @type {HTMLFormElement} */ (el("form", "a-intake"))
    form.noValidate = true
    const head = el("div", "s-row")
    head.dataset.v = "between"
    const title = /** @type {HTMLElement} */ (
      part({ k: "title", lv: 2, t: R.formTitle })
    )
    title.id = "a-intake-title"
    dlg.setAttribute("aria-labelledby", title.id)
    const x = /** @type {HTMLButtonElement} */ (
      part({ k: "icon", i: "x", t: COPY.inbox.close })
    )
    head.append(title, x)
    const warn = el("div", "a-slot")
    const kinds = part({
      k: "radios",
      label: R.formKind,
      v: "list",
      dir: "row",
      items: KINDS.map((k, i) => ({ t: R.kind[k], sel: i === 0 })),
    })
    const orderField = /** @type {HTMLElement} */ (
      part({
        k: "field",
        label: R.formOrder,
        v: c.order?.orderNo ?? "",
        req: true,
      })
    )
    const reasonField = /** @type {HTMLElement} */ (
      part({
        k: "field",
        type: "textarea",
        label: R.formReason,
        rows: 3,
        hint: R.formReasonHint,
        req: true,
      })
    )
    const amountField = /** @type {HTMLElement} */ (
      part({
        k: "field",
        label: R.formAmount,
        v: "0",
        suf: R.unit,
        hint: R.formAmountHint,
        req: true,
      })
    )
    orderField.dataset.field = "orderNo"
    reasonField.dataset.field = "reason"
    amountField.dataset.field = "amountDue"
    const amountInput = /** @type {HTMLInputElement} */ (
      amountField.querySelector("input")
    )
    amountInput.inputMode = "numeric"
    const notice = el("div", "a-slot")
    notice.setAttribute("role", "status")
    const cancel = /** @type {HTMLButtonElement} */ (
      part({ k: "button", v: "secondary", t: R.cancel })
    )
    const submit = /** @type {HTMLButtonElement} */ (
      part({ k: "button", v: "primary", t: R.submit })
    )
    submit.type = "submit"
    const acts = el("div", "s-cf")
    acts.append(cancel, submit)
    form.append(
      head,
      warn,
      kinds,
      orderField,
      reasonField,
      amountField,
      notice,
      acts,
    )
    win.append(form)
    winSlot("dialog", win)
    dlg.append(win)
    let done = false
    let sending = false
    const close = () => {
      if (done) return
      done = true
      dlg.close()
      dlg.remove()
      if (from.isConnected) from.focus()
    }
    const inputOf = (/** @type {HTMLElement} */ f) =>
      /** @type {HTMLInputElement | HTMLTextAreaElement} */ (
        f.querySelector("input, textarea")
      )
    /** 칸 오류(칸 아래 · 접근 이름에 이음) @param {HTMLElement} f @param {string | null} msg */
    const setErr = (f, msg) => {
      const box = sub(f, ".s-control")
      const input = inputOf(f)
      f.querySelector(":scope > .s-err")?.remove()
      const hint = /** @type {HTMLElement | null} */ (
        f.querySelector(":scope > .s-hint")
      )
      if (!msg) {
        delete box.dataset.err
        input.removeAttribute("aria-invalid")
        input.removeAttribute("aria-describedby")
        if (hint) hint.hidden = false
        return
      }
      box.dataset.err = ""
      input.setAttribute("aria-invalid", "true")
      const err = el("span", "s-err")
      err.id = `a-intake-err-${[orderField, reasonField, amountField].indexOf(f)}`
      err.append(icon("x"), el("span", "", msg))
      input.setAttribute("aria-describedby", err.id)
      if (hint) hint.hidden = true
      f.append(err)
    }
    form.addEventListener("submit", async (e) => {
      e.preventDefault()
      if (sending) return
      const kindIndex = [...kinds.querySelectorAll("input")].findIndex(
        (i) => /** @type {HTMLInputElement} */ (i).checked,
      )
      const orderNo = inputOf(orderField).value.trim()
      const reason = inputOf(reasonField).value
      const raw = amountInput.value.replaceAll(",", "").trim()
      const amount = /^\d+$/.test(raw) ? Number(raw) : Number.NaN
      const errs = /** @type {[HTMLElement, string | null][]} */ ([
        [orderField, ORDER_NO.test(orderNo) ? null : R.badOrder],
        [
          reasonField,
          chars(reason.trim()) >= 1 && chars(reason.trim()) <= REASON_MAX
            ? null
            : R.badReason,
        ],
        [
          amountField,
          Number.isInteger(amount) && amount >= 0 && amount <= AMOUNT_MAX
            ? null
            : R.badAmount,
        ],
      ])
      for (const [f, m] of errs) setErr(f, m)
      const first = errs.find(([, m]) => m)
      if (first) {
        // 사용자가 누른 접수에 바로 따름 — 첫 틀린 칸으로
        inputOf(first[0]).focus()
        return
      }
      sending = true
      submit.disabled = true
      submit.setAttribute("aria-busy", "true")
      sub(submit, ".s-bt").textContent = R.submitting
      put(notice, null)
      const r = await api("/api/inbox/returns", {
        method: "POST",
        body: {
          conversationId: c.id,
          kind: KINDS[Math.max(0, kindIndex)],
          orderNo,
          reason,
          amountDue: amount,
        },
      })
      sending = false
      if (done) return
      submit.disabled = false
      submit.removeAttribute("aria-busy")
      sub(submit, ".s-bt").textContent = R.submit
      if (r.status === 201) {
        done = true
        dlg.close()
        dlg.remove()
        ctx.go(`/inbox/returns/${r.data.case.id}`)
        ctx.toast(R.created)
        return
      }
      if (r.status === 409 && r.data?.error === "open_case_exists") {
        const a = /** @type {HTMLElement} */ (
          part({ k: "link", t: R.openLink(R.caseNo(r.data.no)) })
        )
        const path = `/inbox/returns/${r.data.caseId}`
        a.setAttribute("href", path)
        a.addEventListener("click", (ev) => {
          if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.button !== 0) return
          ev.preventDefault()
          close()
          ctx.go(path)
        })
        put(warn, bannerWith("warning", R.openExists, a))
        focusIfStill(dlg, a)
        return
      }
      if (r.status === 404) {
        setErr(orderField, R.notFound)
        focusIfStill(dlg, inputOf(orderField))
        return
      }
      if (r.status === 400 && Array.isArray(r.data?.fields)) {
        /** @type {Record<string, [HTMLElement, string]>} */
        const map = {
          orderNo: [orderField, R.badOrder],
          reason: [reasonField, R.badReason],
          amountDue: [amountField, R.badAmount],
        }
        for (const f of r.data.fields) if (map[f]) setErr(map[f][0], map[f][1])
      }
      put(
        notice,
        part({ k: "banner", tone: "danger", t: messageOf(r, R.createFailed) }),
      )
    })
    x.addEventListener("click", close)
    cancel.addEventListener("click", close)
    dlg.addEventListener("cancel", (e) => {
      e.preventDefault()
      close()
    })
    ctx.frame().append(dlg)
    dlg.showModal()
    const firstKind = /** @type {HTMLElement} */ (kinds.querySelector("input"))
    // 사용자가 연 창 — 첫 종류 라디오로
    firstKind.focus()
  }

  // ───── 실시간(R7) ─────

  /** 보이는 쪽을 새로 받음 — 단계를 바꾸는 중이면 끝난 뒤(그 응답 뒤 다시 받음) */
  function refresh() {
    if (!view.kind) return
    if (view.busy) {
      view.stale = true
      return
    }
    if (view.kind === "list" && list.items) void loadList(view.seq)
    else if (view.kind === "deposits" && recon.data) void loadDeposits(view.seq)
    else if (view.kind === "detail" && detail$.body?.dataset.stage)
      void loadDetail(view.seq, false)
  }

  /** @param {{ conversationId: string, case: Case }} d */
  function onReturn(d) {
    if (view.kind === "detail" && view.id !== d.case?.id) return
    refresh()
  }

  return {
    listPage,
    detailPage,
    depositsPage,
    sideCard,
    openIntake,
    refresh,
    onReturn,
    onDeposit: refresh,
    /** 다른 쪽으로 감 — 늦게 온 응답을 버림 */
    leave() {
      view.kind = null
      view.id = null
      view.seq++
      recon.drawer = null
    },
  }
}
