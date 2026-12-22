// next start를 띄우기 전에 포트가 비었는지 확인한다. 앞 실행이 끊겨 남은 서버(고아)가 포트를 쥐고 있으면
// 새 서버는 뜨지 못하는데, 「/login이 200」을 기다리는 쪽은 그 옛 서버(다른 비밀 값 · 다른 DB)를 보고 지나간다
// — 2026-12-19 시험 7건이 401 · 시간 초과로 빨갛던 원인. 차 있으면 바로 멈추고 치울 방법을 알린다
import { createServer } from "node:net"

/**
 * @param {number} port
 * @param {string} [host]
 */
export async function assertPortFree(port, host = "127.0.0.1") {
  const err = await new Promise((resolve) => {
    const s = createServer()
    s.once("error", (e) => resolve(e))
    s.listen(port, host, () => s.close(() => resolve(null)))
  })
  if (!err) return
  const code = /** @type {NodeJS.ErrnoException} */ (err).code
  throw new Error(
    code === "EADDRINUSE"
      ? `포트 ${port}번을 이미 다른 프로세스가 쓰고 있습니다(앞 실행이 남긴 서버일 수 있음). ` +
          `\`ss -ltnp | grep :${port}\`로 찾아 끈 뒤 다시 돌리세요`
      : `포트 ${port}번을 확인하지 못함: ${String(err)}`,
  )
}
