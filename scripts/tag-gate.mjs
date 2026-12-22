#!/usr/bin/env node
// 태그 push 문턱 — 독립 검증(장부 C-035)을 건너뛰지 못하게 장치로 막는다(장부 C-036 · 결정 D-018)
// pre-push 훅이 표준 입력의 push 목록을 넘긴다: 「<로컬 ref> <로컬 sha> <원격 ref> <원격 sha>」 줄마다
// 태그(refs/tags/…)를 올리는 줄이 있으면, 그 태그가 가리키는 커밋 안 docs/검증-기록.md에
// 「판정: 통과」로 시작하는 줄이 있어야 한다. 없거나 「판정: 실패」면 거절(종료 1). 태그를 지우는 push(로컬 sha가 0)는 막지 않는다
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { pathToFileURL } from "node:url"

export const RECORD = "docs/검증-기록.md"
const ZERO = /^0+$/

/** 기록 글에 통과 판정 줄이 있는가 @param {string} text */
export function passed(text) {
  return text.split(/\r?\n/).some((l) => /^판정: 통과(\s|$)/.test(l.trim()))
}

/** @param {string} input push 목록 @returns {string[]} 거절 까닭 */
export function check(input) {
  /** @type {string[]} */
  const bad = []
  for (const line of input.split("\n").filter(Boolean)) {
    const [, localSha, remoteRef] = line.split(" ")
    if (!remoteRef?.startsWith("refs/tags/") || ZERO.test(localSha)) continue
    const tag = remoteRef.slice("refs/tags/".length)
    const r = spawnSync("git", ["show", `${localSha}^{commit}:${RECORD}`], {
      encoding: "utf8",
    })
    if (r.status !== 0) bad.push(`태그 ${tag}: ${RECORD}이 그 커밋에 없음`)
    else if (!passed(r.stdout))
      bad.push(`태그 ${tag}: ${RECORD}에 「판정: 통과」 줄이 없음`)
  }
  return bad
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const bad = check(readFileSync(0, "utf8"))
  if (bad.length) {
    console.error(
      "태그 push 거절 — 독립 검증 기록이 먼저다(장부 C-035 · C-036)",
    )
    for (const b of bad) console.error(`  ${b}`)
    process.exit(1)
  }
}
