// 재현 실행기가 시험 결과를 읽는 node:test 보고기(scripts/repro/reproduce.mjs · 결정 D-044 P1)
//   시험(묶음 아님) 하나가 끝날 때마다 JSON 한 줄: { name, file, status: "pass" | "fail" | "skip", message }
//   message는 실패 글의 첫 줄(200자) — 요약에 「어느 단언이 빨강인지」를 싣는다
//   node --test --test-reporter=<이 파일> --test-reporter-destination=<파일> 로 씀(사람이 보는 spec 보고기와 함께)

/** @param {unknown} e */
function firstLine(e) {
  const err = /** @type {{ cause?: unknown, message?: string } | undefined} */ (
    e
  )
  // node:test는 시험 안 오류를 cause에 싸서 줌
  const inner = /** @type {{ message?: string } | undefined} */ (err?.cause)
  const msg = String(inner?.message ?? err?.message ?? e ?? "")
  return (msg.split("\n").find((l) => l.trim()) ?? "").trim().slice(0, 200)
}

/** @param {AsyncIterable<{ type: string, data: any }>} source */
export default async function* reporter(source) {
  for await (const ev of source) {
    if (ev.type !== "test:pass" && ev.type !== "test:fail") continue
    const d = ev.data
    if (d.details?.type === "suite") continue
    const status =
      d.skip || d.todo ? "skip" : ev.type === "test:pass" ? "pass" : "fail"
    yield `${JSON.stringify({
      name: d.name,
      file: d.file ?? null,
      status,
      message: status === "fail" ? firstLine(d.details?.error) : "",
    })}\n`
  }
}
