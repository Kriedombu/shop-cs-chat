// 실행기(scripts/verify-run.sh) 시작 전 짧은 확인 — 몇 초 안에 끝나고, 실패면 긴 단계로 들어가지 않는다(전역 규칙 · 결정 D-017)
//   node scripts/lib/preflight.mjs <꼴>
//   ① Node 판이 package.json engines 안 ② (server · e2e · all · repeat) 시험 포트 4320-4349가 비었음
//   ③ (e2e · all) Puppeteer의 Chrome이 뜸
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { assertPortFree } from "./port-free.mjs"

const ROOT = join(import.meta.dirname, "../..")
export const TEST_PORTS = { from: 4320, to: 4349 }

/** @param {string} v @returns {number[]} */
const parts = (v) => v.replace(/^v/, "").split(".").map(Number)
/** @param {number[]} a @param {number[]} b */
const cmp = (a, b) => {
  for (let i = 0; i < 3; i++)
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0)
  return 0
}

/**
 * engines 꼴 「>=x.y.z <a」만 다룬다
 * @param {string} version @param {string} range
 */
export function nodeOk(version, range) {
  const lo = range.match(/>=\s*([\d.]+)/)?.[1]
  const hi = range.match(/<\s*([\d.]+)/)?.[1]
  const v = parts(version)
  if (lo && cmp(v, parts(lo)) < 0) return false
  if (hi && cmp(v, parts(hi)) >= 0) return false
  return true
}

/** @param {string} mode @returns {Promise<string[]>} 실패 까닭 */
export async function preflight(mode) {
  /** @type {string[]} */
  const bad = []
  const range = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"))
    .engines.node
  if (!nodeOk(process.version, range))
    bad.push(`Node 판 ${process.version}이 ${range} 밖`)
  if (["all", "server", "e2e", "repeat"].includes(mode))
    for (let p = TEST_PORTS.from; p <= TEST_PORTS.to; p++)
      try {
        await assertPortFree(p)
      } catch (e) {
        bad.push(e instanceof Error ? e.message : String(e))
      }
  if (["all", "e2e"].includes(mode)) {
    try {
      // 시험과 같은 띄우기 설정(test/e2e/browser.mjs 한 곳 — 시험 위생 ④)
      const { launch } = await import("../../test/e2e/browser.mjs")
      const browser = await launch()
      await browser.close()
    } catch (e) {
      bad.push(
        `Chrome이 뜨지 않음: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`,
      )
    }
  }
  return bad
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const bad = await preflight(process.argv[2] ?? "all")
  if (bad.length) {
    for (const b of bad) console.log(b)
    process.exit(1)
  }
}
