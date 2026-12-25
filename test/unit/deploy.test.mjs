// 배포 설정이 한 곳(scripts/deploy/target.mjs)과 어긋나지 않는지 — Dockerfile ENV · Node · pnpm 판 · 빌드 문맥(결정 D-045 K1 · K2)
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, it } from "node:test"
import {
  FORBIDDEN_ENV,
  PROD_ENV,
  RENDER,
  SHOPS,
} from "../../scripts/deploy/target.mjs"

const ROOT = join(import.meta.dirname, "../..")
const read = (/** @type {string} */ f) => readFileSync(join(ROOT, f), "utf8")

/** Dockerfile의 ENV 줄(이어 쓴 줄 포함)에서 이름=값 @param {string} src */
export function dockerEnv(src) {
  /** @type {Record<string, string>} */
  const out = {}
  const joined = src.replace(/\\\n/g, " ")
  for (const line of joined.split("\n")) {
    const m = line.match(/^\s*ENV\s+(.+)$/)
    if (!m) continue
    for (const kv of m[1].trim().split(/\s+/)) {
      const i = kv.indexOf("=")
      if (i > 0) out[kv.slice(0, i)] = kv.slice(i + 1)
    }
  }
  return out
}

describe("배포 설정 한 곳", () => {
  const docker = read("Dockerfile")
  const pkg = JSON.parse(read("package.json"))

  it("Dockerfile ENV = target.mjs PROD_ENV · 금지 이름 없음", () => {
    const env = dockerEnv(docker)
    assert.deepEqual(env, { ...PROD_ENV })
    for (const k of FORBIDDEN_ENV) assert.equal(k in env, false, k)
    // 비밀은 넣지 않음(웹훅 비밀은 뜰 때 난수 — K2)
    assert.equal(
      Object.keys(env).some((k) => k.startsWith("WEBHOOK_SECRET_")),
      false,
    )
  })

  it("Node · pnpm 판이 package.json과 같음", () => {
    const node = String(pkg.engines.node).match(/>=(\d+\.\d+\.\d+)/)?.[1]
    assert.match(docker, new RegExp(`^FROM node:${node}-`, "m"))
    const pnpm = String(pkg.packageManager).replace("pnpm@", "")
    assert.match(docker, new RegExp(`npm install -g pnpm@${pnpm}\\b`))
    assert.match(docker, /pnpm install --frozen-lockfile --prod/)
  })

  it("빌드 문맥에서 비밀 파일 · 디자인 견본을 뺌 · root로 돌지 않음", () => {
    const ignore = read(".dockerignore").split("\n")
    for (const p of [".env*", "src/design", ".git", "node_modules", "data"])
      assert.ok(ignore.includes(p), p)
    assert.match(docker, /^USER node$/m)
  })

  it("주소 꼴 — https · 서로 다른 사이트(공개 접미사 onrender.com · vercel.app)", () => {
    assert.match(RENDER.origin, /^https:\/\/[a-z0-9-]+\.onrender\.com$/)
    assert.equal(RENDER.instances, 1)
    for (const s of Object.values(SHOPS))
      assert.match(
        s.origin,
        new RegExp(`^https://${s.project}\\.vercel\\.app$`),
      )
  })

  it("견본: ENV 이어 쓴 줄을 읽음(빈 통과 막기)", () => {
    assert.deepEqual(dockerEnv("FROM x\nENV A=1 \\\n  B=2\nENV C=3\nRUN y"), {
      A: "1",
      B: "2",
      C: "3",
    })
  })
})
