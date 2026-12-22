// 띄운 서버 프로세스를 끄고 **끝날 때까지** 기다린다 — 시험 서버(test/helpers/server.mjs)가 쓴다(데모 A에서 옮김)
// 까닭(데모 A 2026-12-22): SIGTERM만 보내고 바로 정리하면 아직 도는 서버가 쓰는 중이라 꼬였다 — 끄기를 기다린 뒤 정리한다
// 유예(graceMs) 안에 끝나지 않으면 SIGKILL

/**
 * @param {import("node:child_process").ChildProcess} proc
 * @param {{ graceMs?: number }} [o]
 * @returns {Promise<void>}
 */
export function stopProc(proc, { graceMs = 10000 } = {}) {
  if (proc.exitCode !== null || proc.signalCode !== null)
    return Promise.resolve()
  return new Promise((resolve) => {
    const timer = setTimeout(() => proc.kill("SIGKILL"), graceMs)
    proc.once("exit", () => {
      clearTimeout(timer)
      resolve()
    })
    proc.kill("SIGTERM")
  })
}
