// 스트림 다시 붙기 — 위젯 · 인박스가 함께 쓰는 간격 · 감시 값(api.md 「SSE 공통」 · 「위젯 스트림」 · README N33 · N34)
// 늘려 가는 간격 1 · 2 · 4 · 8 · 15초(최대) ±20% · 15초 간격에 닿은 뒤 셋째 실패부터 「연결하지 못했습니다」 · 25초 동안 아무것도 안 오면 끊김

/** 다시 붙기 간격(초) */
export const RETRY_STEPS = [1, 2, 4, 8, 15]
/** 간격 흔들림 ±20%(여럿이 한꺼번에 다시 붙지 않게) */
export const RETRY_JITTER = 0.2
/** 이만큼 거듭 실패하면 「연결하지 못했습니다」(15초 간격에 닿은 뒤 셋째 — README N34) */
export const FAIL_AFTER = RETRY_STEPS.length + 2
/** 이만큼 아무것도 안 오면(핑 포함) 끊김(밀리초 — 핑 10초 · README N33) */
export const WATCH_MS = 25_000

/**
 * 다시 붙기까지(밀리초) — failures번째 실패 뒤
 * @param {number} failures 1부터 @param {number} scale 문서가 실은 배수(시험 손잡이 · 운영은 1)
 */
export function retryDelay(failures, scale) {
  const step = RETRY_STEPS[Math.min(failures - 1, RETRY_STEPS.length - 1)]
  const jitter = 1 - RETRY_JITTER + Math.random() * 2 * RETRY_JITTER
  return step * jitter * 1000 * scale
}

/** 문서가 실은 배수 — 0 초과 1 이하만(그 밖은 1) @param {HTMLElement} root */
export function retryScaleOf(root) {
  const n = Number(root.dataset.retryScale)
  return n > 0 && n <= 1 ? n : 1
}
