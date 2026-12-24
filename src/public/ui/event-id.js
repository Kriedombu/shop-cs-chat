// 이벤트 ID 풀기 · 견주기 — 서버(스트림) · 인박스 · 위젯이 이 파일 하나를 부른다(결정 D-037 · 계획 R7)
//   ID = <세대>-<순번>(docs/spec/data-model.md 「이벤트 기록」). 세대는 base64url 12자라 `-`가 들어갈 수 있다 → **마지막 `-`로** 가른다
//   순번은 `0` 또는 `[1-9][0-9]{0,15}` — 16자리는 Number 안전 범위(2^53)를 넘을 수 있어 수로 바꾸지 않고 글자 수 · 글자로 견준다
//   글자 순서로만 견주면 `…-9` > `…-10`이 된다(T-76) — 길이부터 본다

/** 세대 글자 수(boot.js newGeneration — 9바이트 base64url) */
export const GENERATION_LENGTH = 12
/** ID 전체 최대 길이 */
export const EVENT_ID_MAX = 40

const GENERATION = /^[A-Za-z0-9_-]{12}$/
const SEQ = /^(0|[1-9][0-9]{0,15})$/

/**
 * @param {unknown} id
 * @returns {{ generation: string, seq: string } | null} 꼴이 틀리면 null(E44 — 길이 · 글자 · 음수 · 너무 긴 순번 · `-` 없음)
 */
export function parseEventId(id) {
  if (typeof id !== "string" || id.length > EVENT_ID_MAX) return null
  const cut = id.lastIndexOf("-")
  if (cut !== GENERATION_LENGTH) return null
  const generation = id.slice(0, cut)
  const seq = id.slice(cut + 1)
  if (!GENERATION.test(generation) || !SEQ.test(seq)) return null
  return { generation, seq }
}

/**
 * 같은 세대 안의 두 순번(꼴이 맞는 글) 견주기 — 음수 · 0 · 양수
 * @param {string} a
 * @param {string} b
 */
export function compareSeq(a, b) {
  if (a.length !== b.length) return a.length - b.length
  return a < b ? -1 : a > b ? 1 : 0
}

/**
 * 받은 이벤트가 화면이 들고 있는 것보다 새것인가(E48 — 같은 세대에서 마지막 순번 이하는 버림 · 세대가 다르면 견주지 않고 버림)
 * @param {{ generation: string, seq: string } | null} have 화면이 마지막으로 그린 ID(풀어 둔 것)
 * @param {{ generation: string, seq: string } | null} got 받은 ID
 */
export function isNewer(have, got) {
  if (!got || !have) return false
  if (got.generation !== have.generation) return false
  return compareSeq(got.seq, have.seq) > 0
}
