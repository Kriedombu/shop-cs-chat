// 가상 쇼핑몰 페이지(SC-9 · SC-10 — 위젯을 붙인 무대 · 순서 B4 · 결정 D-036 · 계획 W6)
// 글은 빌드 때 src/copy.js에서 쪽 HTML 안 JSON(#shop-data)으로 찍혀 오고(scripts/shop-build.mjs), 여기서는 시안과 같은 부품으로 그리기만 한다.
// 쇼핑몰은 서버와 다른 사이트다 — 서버의 글 파일 · 스크립트는 부르지 않고, 위젯 스크립트 한 줄(embed.js)만 쪽 끝에 있다
import { el, part, setIcons } from "../ui/parts.js"

/**
 * @typedef {{ name: string, opt: string, price: string, badge?: { tone: string, t: string } }} Product
 * @typedef {{ name: string, icon: string, cart: string, cartCount: string, menuLabel: string, main: string, band: string, bandHint: string,
 *   menu: string[], hero: string, heroImage: string, heroHint: string, heroColor: number, products: Product[], footer: string }} Shop
 */

/** @param {Shop} d */
function page(d) {
  const frame = el("div", "w-frame")
  frame.dataset.frame = "page"
  frame.dataset.focus = "main"
  frame.dataset.width = "page"
  frame.dataset.chrome = "shop"
  // 여는 단추(위젯 iframe 안)가 바닥글을 덮지 않게 본문 아래 여백(frame.css)
  frame.dataset.launcher = ""

  const top = el("header", "w-top")
  const bar = el("div", "s-row")
  // 가게 메뉴 = 시안의 가로 줄(s-hrow) 그 자체를 nav로 — 좁은 폭에서 둘째 줄로 내리는 규칙(.w-top > .s-row > .s-hrow)이 닿게
  const menu = el("nav", "s-hrow")
  menu.setAttribute("aria-label", d.menuLabel)
  for (const t of d.menu) menu.append(part({ k: "link", t }))
  bar.append(
    part({ k: "logo", i: d.icon, t: d.name }),
    menu,
    part({ k: "icon", i: "shopping-bag", t: d.cart, n: d.cartCount }),
  )
  top.append(bar)

  const body = el("main", "w-body")
  body.dataset.cols = "1"
  const col = el("div", "w-col")
  col.dataset.key = "main"
  col.setAttribute("aria-label", d.main)
  const products = el("div", "s-row")
  d.products.forEach((p, i) =>
    products.append(
      part({
        k: "product",
        v: "tile",
        t: p.name,
        opt: p.opt,
        price: p.price,
        c: d.heroColor + i,
        ...(p.badge ? { badge: { k: "badge", ...p.badge } } : {}),
      }),
    ),
  )
  col.append(
    part({
      k: "banner",
      v: "band",
      tone: "info",
      i: "flask-conical",
      t: d.band,
      d: d.bandHint,
    }),
    part({
      k: "stack",
      items: [
        { k: "image", t: d.heroImage, c: d.heroColor, v: "hero" },
        { k: "title", lv: 1, t: d.hero, sub: d.heroHint },
      ],
    }),
    products,
    part({ k: "text", tone: "muted", size: "x", t: d.footer }),
  )
  body.append(col)
  frame.append(top, body)
  return frame
}

async function main() {
  const data = document.getElementById("shop-data")?.textContent ?? "null"
  /** @type {Shop} */
  const d = JSON.parse(data)
  const icons = await fetch("/ui/icons.json").then((r) => r.json())
  setIcons(icons)
  const app = /** @type {HTMLElement} */ (document.getElementById("app"))
  app.replaceChildren(page(d))
  app.removeAttribute("aria-busy")
}

main()
