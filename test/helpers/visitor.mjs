// 손님 쪽(쪽 밖) — 위젯 API로 새 문의를 만든다
// 화면 시험이 「대기 · 라벨 없음」 같은 대화가 필요하면 시드에서 고르지 않고 제 대화를 만든다 — 같은 파일의 앞 시험이 시드 대화를
// 바꿔 두면 파일 전체로 돌 때만 고를 것이 바닥난다(2026-12-25 H-9 2차 verify에서 T-88 둘 · 결정 D-043)
import assert from "node:assert/strict"
import seedData from "../../src/server/seed-data.json" with { type: "json" }

/**
 * 새 문의(대기 · 라벨 없음 · 목록 맨 위) — 서버 출처를 Origin으로(위젯 iframe이 보내는 값과 같음)
 * @param {string} server 서버 주소(APP_ORIGIN과 같음) @param {string} body 첫 글 @param {string} [widget] 공개 식별자(기본 고객사 A)
 * @returns {Promise<{ conversationId: string, token: string }>}
 */
export async function visitorNew(server, body, widget = seedData.widgets.a) {
  const r = await fetch(`${server}/api/w/${widget}/conversations`, {
    method: "POST",
    headers: { origin: server, "content-type": "application/json" },
    body: JSON.stringify({ body, clientId: crypto.randomUUID() }),
  })
  assert.equal(r.status, 201, `새 문의 ${r.status}`)
  return /** @type {{ conversationId: string, token: string }} */ (
    await r.json()
  )
}
