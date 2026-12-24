// 「기다리는 중」은 고정 시간만큼 기다린 뒤 한 번 보지 않고, 조건이 설 때까지 다시 본다(원문 2장 18번)
// 시험이 쓰는 기다림은 이 함수 하나 — 시험 위생 검사(test/unit/test-hygiene.test.mjs)가 다른 곳의 고정 기다림을 막는다

/**
 * @template T
 * @param {() => T | Promise<T>} check 참 같은 값을 돌려주면 끝
 * @param {{ timeoutMs?: number, everyMs?: number, what?: string }} [o]
 * @returns {Promise<NonNullable<T>>} 선 값(참 같은 값이라 null · undefined가 아님)
 */
export async function until(
  check,
  { timeoutMs = 10_000, everyMs = 20, what = "조건" } = {},
) {
  const end = Date.now() + timeoutMs
  for (;;) {
    const v = await check()
    if (v) return /** @type {NonNullable<T>} */ (v)
    if (Date.now() > end)
      throw new Error(`${what}이(가) ${timeoutMs}ms 안에 서지 않음`)
    await new Promise((r) => setTimeout(r, everyMs))
  }
}

/**
 * 자식 프로세스가 끝나기를 **한도 안에서** 기다리고 종료 코드를 돌려준다(시그널로 끝났으면 null)
 * 「exit」 이벤트 약속을 그대로 await하지 않는다 — 기대한 종료가 오지 않으면 시험이 멈추고 정리(finally)도 돌지 않는다(위반 주입 때 드러남 · 시험 위생 ⑦)
 * @param {import("node:child_process").ChildProcess} child
 * @param {{ timeoutMs?: number, what?: string }} [o]
 * @returns {Promise<number | null>}
 */
export async function exitOf(
  child,
  { timeoutMs = 10_000, what = "프로세스 끝남" } = {},
) {
  await until(
    () =>
      (child.exitCode !== null || child.signalCode !== null) &&
      (!child.stdout || child.stdout.readableEnded || child.stdout.destroyed),
    { timeoutMs, what },
  )
  return child.exitCode
}
