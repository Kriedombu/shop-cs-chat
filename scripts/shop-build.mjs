// 가상 쇼핑몰 두 곳(SC-9 · SC-10)의 정적 파일을 만든다(결정 D-036 · 계획 W6 · 순서 B4)
//   글: src/copy.js에서 쪽 HTML 안 JSON(#shop-data)으로 찍음 — 쇼핑몰은 서버와 다른 사이트라 서버의 글 파일을 부르지 않는다
//   그리기: 시안과 같은 부품 파일(src/public/ui)을 그대로 복사해 쪽에서(src/public/shop/shop.js)
//   위젯: 쪽 끝에 스크립트 한 줄 `<script src="<서버>/embed.js" data-widget="<공개 식별자>" async>`(공개 식별자는 seed-data.json)
// `node scripts/shop-build.mjs` → .shops/a · .shops/b(git 밖 · `pnpm build`가 부름) · 로컬은 `pnpm shops`가 4311 · 4312로 띄움
// 환경 변수: SHOP_SERVER_ORIGIN(위젯 서버 출처 · 기본 http://localhost:4310) · SHOP_OUT(기본 .shops)
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { pathToFileURL } from "node:url"
import { COPY } from "../src/copy.js"
import { FONT_DIR } from "../src/server/pages.js"

const ROOT = join(import.meta.dirname, "..")
const PUBLIC = join(ROOT, "src/public")
export const SHOP_KEYS = /** @type {const} */ (["a", "b"])
/** 쇼핑몰마다 가게 아이콘 · 대표 그림 색 차례(시안 parts.json SC-9 · SC-10) */
const LOOK = {
  a: { icon: "shirt", heroColor: 1 },
  b: { icon: "sofa", heroColor: 4 },
}
/** 장바구니 수(시안 SC-9 · 지어낸 값) */
const CART_COUNT = 2
/** 복사하는 파일(쇼핑몰 사이트 안 경로 ← 레포 경로) */
const FILES = [
  ["tokens.css", "tokens.css"],
  ["theme.css", "theme.css"],
  ["ui/frame.css", "ui/frame.css"],
  ["ui/parts.css", "ui/parts.css"],
  ["ui/parts.js", "ui/parts.js"],
  ["ui/icons.json", "ui/icons.json"],
  ["app/theme.js", "app/theme.js"],
  ["shop/shop.js", "shop/shop.js"],
  ["shop/shop.css", "shop/shop.css"],
]

/** HTML 글 · 속성 값 @param {string} v */
const esc = (v) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** 쪽 안 JSON — </script>로 끝나지 않게 @param {unknown} v */
const json = (v) => JSON.stringify(v).replace(/</g, "\\u003c")

/** @param {"a" | "b"} key */
export function shopData(key) {
  const s = COPY.shop
  const own = s[key]
  return {
    name: COPY.tenants[key],
    ...LOOK[key],
    cart: s.cart(CART_COUNT),
    cartCount: String(CART_COUNT),
    menuLabel: s.menuLabel,
    main: s.main,
    band: s.band,
    bandHint: s.bandHint,
    menu: own.menu,
    hero: own.hero,
    heroImage: own.heroImage,
    heroHint: own.heroHint,
    products: own.products.map((p) => ({
      name: p.name,
      opt: p.opt,
      price: p.price,
      ...("badge" in p && p.badge
        ? {
            badge: {
              tone: p.badge === "newIn" ? "accent" : "warning",
              t: p.badge === "newIn" ? s.newIn : s.lowStock,
            },
          }
        : {}),
    })),
    footer: own.footer,
  }
}

/** @param {"a" | "b"} key @param {string} server @param {string} widgetId */
export function shopHtml(key, server, widgetId) {
  return `<!doctype html>
<html lang="ko" data-sian="c" data-density="compact" data-radius="base">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${esc(COPY.tenants[key])}</title>
    <link rel="icon" href="data:," />
    <link rel="stylesheet" href="/tokens.css" />
    <link rel="stylesheet" href="/theme.css" />
    <link rel="stylesheet" href="/ui/frame.css" />
    <link rel="stylesheet" href="/ui/parts.css" />
    <link rel="stylesheet" href="/shop/shop.css" />
    <script type="module" src="/app/theme.js"></script>
    <script type="module" src="/shop/shop.js"></script>
    <script type="application/json" id="shop-data">${json(shopData(key))}</script>
  </head>
  <body>
    <noscript><p class="s-noscript">${esc(COPY.server.noScript)}</p></noscript>
    <div id="app" aria-busy="true"></div>
    <script src="${esc(server)}/embed.js" data-widget="${esc(widgetId)}" async></script>
  </body>
</html>
`
}

/**
 * 두 쇼핑몰을 만든다 — out/<a|b>/ 에 쪽 하나 + 부품 · 테마 · 글꼴 복사(쇼핑몰 사이트 하나가 폴더 하나 · 배포는 B10 Vercel 정적)
 * @param {{ server?: string, out?: string }} [o]
 */
export async function buildShops(o = {}) {
  const server =
    o.server ?? process.env.SHOP_SERVER_ORIGIN ?? "http://localhost:4310"
  const out = o.out ?? process.env.SHOP_OUT ?? join(ROOT, ".shops")
  const seedData = JSON.parse(
    await readFile(join(ROOT, "src/server/seed-data.json"), "utf8"),
  )
  for (const key of SHOP_KEYS) {
    const dir = join(out, key)
    await rm(dir, { recursive: true, force: true })
    for (const [to, from] of FILES) {
      await mkdir(dirname(join(dir, to)), { recursive: true })
      await copyFile(join(PUBLIC, from), join(dir, to))
    }
    await mkdir(join(dir, "font"), { recursive: true })
    await copyFile(
      join(FONT_DIR, "PretendardVariable.woff2"),
      join(dir, "font/PretendardVariable.woff2"),
    )
    await writeFile(
      join(dir, "index.html"),
      shopHtml(key, server, seedData.widgets[key]),
    )
  }
  return { server, out }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const r = await buildShops()
  console.log(`쇼핑몰 만듦: ${r.out} (위젯 서버 ${r.server})`)
}
