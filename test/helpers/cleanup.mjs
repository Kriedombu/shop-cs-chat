// 정리 단계 — 단계마다 한도를 두고, 실패하거나 한도를 넘으면 한 줄 남기고 다음 단계로(던지지 않음 · 시험 위생 ⑮)
//   까닭(H-10 2차 R-106 · R-304): 정리의 `await ctx.close()`가 과부하에 CDP 시간 초과로 던져, 이미 본 판정이 버려졌다 —
//   finally에서 던진 오류는 try의 return을 덮는다. CDP 명령 한도(Puppeteer protocolTimeout 기본 180초)만 믿으면 정리 하나가 3분을 쥔다
//   쓰는 곳: 재현 장면(scripts/repro/kit.mjs가 다시 내보냄) · e2e 시험마다 맥락 닫기(test/e2e/browser.mjs afterEach — 결함 원인 점검 C-037 꼴 36)

/**
 * @param {{ note: (s: string) => void }} rec 실패 한 줄을 받을 곳(장면은 요약 · e2e는 stderr)
 * @param {[string, () => unknown][]} steps [무엇, 할 일]
 * @param {number} [limitMs]
 */
export async function cleanup(rec, steps, limitMs = 20_000) {
  for (const [what, step] of steps) {
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer
    const over = new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`${limitMs / 1000}초 안에 끝나지 않음`)),
        limitMs,
      )
    })
    try {
      await Promise.race([Promise.resolve().then(step), over])
    } catch (e) {
      rec.note(
        `정리: ${what} — ${e instanceof Error ? e.message.split("\n")[0] : String(e)}(판정에는 넣지 않음)`,
      )
    } finally {
      clearTimeout(timer)
    }
  }
}
