// 자식 프로세스(셸 실행기 · 서버 · git)를 띄우는 시험의 환경 — 바깥이 쥔 제어 값을 물려받지 않게 하는 한 곳(시험 위생 ⑰)
//   까닭(결함 원인 점검 C-037 꼴 38 · 데모 A R-363): verify-run.sh가 기계 자물쇠를 쥐고 BROWSER_LOCK_HELD=1을 내보낸 채
//   되풀이(verify:repeat)로 실행기 시험을 돌리면, 시험이 띄운 실행기가 그 값을 물려받아 자물쇠를 기다리지 않고 지나가 「기다림」 단언이 빨강
//   (주입: BROWSER_LOCK_HELD=1을 준 채 runner.test.mjs → 2건 빨강 · cleanEnv 뒤 초록)
//   CI의 금지어 비밀 값(GUARD_WORDS) · git 훅 안의 GIT_* · 바깥 실행기의 출력 폴더 · 앱 설정 · AI 키 · Node 시험 실행기의 자식 표시(NODE_TEST_CONTEXT)도 같다

/** 지울 이름 — 실행기 제어 · 앱 설정 · 비밀 */
const DROP = [
  /^BROWSER_LOCK/,
  /^GIT_/,
  /^GUARD_WORDS$/,
  /^(VERIFY|REPRO|SUGGEST|SQL_CASES|DEPLOY|SHOP)_/,
  /^SCS_/,
  /^AI_/,
  /^ANTHROPIC_/,
  /^(NODE_ENV|NODE_TEST_CONTEXT|PORT|HOST|APP_ORIGIN|TRUST_PROXY|LAYOUT_PREVIEW)$/,
  /^WEBHOOK_SECRET_/,
  /^RENDER_/,
]

/**
 * 바깥 환경에서 제어 값을 지운 사본에 시험이 줄 값을 얹는다
 * @param {Record<string, string | undefined>} [extra]
 * @returns {NodeJS.ProcessEnv}
 */
export function cleanEnv(extra = {}) {
  /** @type {NodeJS.ProcessEnv} */
  const env = {}
  for (const [k, v] of Object.entries(process.env))
    if (!DROP.some((re) => re.test(k))) env[k] = v
  for (const [k, v] of Object.entries(extra))
    if (v === undefined) delete env[k]
    else env[k] = v
  return env
}
