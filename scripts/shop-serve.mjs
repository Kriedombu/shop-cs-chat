// 가상 쇼핑몰 로컬 서버(결정 W8 · 순서 B4) — `pnpm shops`: .shops/a → http://shop-a.localhost:4311 · .shops/b → http://shop-b.localhost:4312
// 서버(4310)와 다른 사이트가 되도록 하위 이름 *.localhost를 쓴다(README N16 — Chrome으로 잰 값). 배포는 B10(Vercel 정적)
// 앱 서버가 쇼핑몰도 주면 같은 출처가 되어 격리 확인이 무너진다(계획 W8 다른 안 — 비권고)
// 환경 변수: SHOP_SERVER_ORIGIN(위젯 서버 출처 — CSP의 script-src · frame-src · 기본 http://localhost:4310) · SHOP_OUT(기본 .shops)
import express from "express"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { assertPortFree } from "./lib/port-free.mjs"

const ROOT = join(import.meta.dirname, "..")
/** 쇼핑몰 로컬 포트(결정 D-010) */
export const SHOP_PORTS = { a: 4311, b: 4312 }

/** 쇼핑몰 쪽 CSP — 자기 파일 + 위젯 서버의 스크립트 한 줄 · iframe만 @param {string} server */
export const shopCsp = (server) =>
  [
    "default-src 'self'",
    `script-src 'self' ${server}`,
    `frame-src ${server}`,
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join("; ")

/**
 * 쇼핑몰 하나 띄우기(정적 폴더) — 시험 도우미도 이 함수를 쓴다(test/helpers/shop.mjs)
 * @param {{ dir: string, port: number, server: string, host?: string }} o @returns {Promise<import("node:http").Server>}
 */
export function serveShop({ dir, port, server, host = "127.0.0.1" }) {
  const app = express()
  app.disable("x-powered-by")
  app.use((_req, res, next) => {
    res.set({
      "Content-Security-Policy": shopCsp(server),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    })
    next()
  })
  app.use(express.static(dir))
  return new Promise((resolve, reject) => {
    const s = app.listen(port, host, () => resolve(s))
    s.once("error", reject)
  })
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const server = process.env.SHOP_SERVER_ORIGIN ?? "http://localhost:4310"
  const out = process.env.SHOP_OUT ?? join(ROOT, ".shops")
  for (const [key, port] of Object.entries(SHOP_PORTS)) {
    // 앞 실행이 남긴 쇼핑몰 서버가 포트를 쥐고 있으면 바로 멈추고 알림(시험 위생 ①과 같은 꼴)
    await assertPortFree(port)
    await serveShop({ dir: join(out, key), port, server })
    console.log(
      `쇼핑몰 ${key.toUpperCase()}: http://shop-${key}.localhost:${port}`,
    )
  }
}
