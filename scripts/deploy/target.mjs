// 배포 대상 — 이름 · 주소 · 운영 설정 한 곳(결정 D-045 K1 · K2)
//   Dockerfile ENV(APP_ORIGIN · SHOP_ORIGINS_A · _B · TRUST_PROXY)가 이 값과 같은지 test/unit/deploy.test.mjs가 본다
//   2026-12-26 세 주소 모두 비어 있음을 잼(Render x-render-routing: no-server · Vercel DEPLOYMENT_NOT_FOUND)
//   붙은 주소가 이 값과 다르면 deploy:prod가 판정 실패(이름을 남이 먼저 가졌으면 여기를 고치고 Dockerfile도)

/** 공개 레포 — Render가 Docker로 빌드(로컬 폴더에서 바로 올리지 못함 · 첫날 확인) */
export const REPO = "https://github.com/Kriedombu/shop-cs-chat"
export const BRANCH = "main"

/** Render 웹 서비스(인박스 · 위젯 문서 · API · SSE) — 인스턴스 하나(원문 4장 1번 · 결정 D-013) */
export const RENDER = /** @type {const} */ ({
  name: "shop-cs-chat",
  region: "singapore",
  plan: "free",
  instances: 1,
  healthPath: "/healthz",
  origin: "https://shop-cs-chat.onrender.com",
})

/** Vercel 정적 프로젝트(가상 쇼핑몰 둘 — 서버와 서로 다른 사이트) */
export const SHOPS = /** @type {const} */ ({
  a: {
    project: "shop-cs-chat-shop-a",
    origin: "https://shop-cs-chat-shop-a.vercel.app",
  },
  b: {
    project: "shop-cs-chat-shop-b",
    origin: "https://shop-cs-chat-shop-b.vercel.app",
  },
})

/** 앞단 프록시 수 — 배포 뒤 check:deploy after가 X-Forwarded-For 항목 수로 잰다(K3 · 첫 값 1은 추정) */
export const TRUST_PROXY = 1

/** 운영 환경(Dockerfile ENV와 같아야 함) */
export const PROD_ENV = /** @type {const} */ ({
  NODE_ENV: "production",
  APP_ORIGIN: RENDER.origin,
  SHOP_ORIGINS_A: SHOPS.a.origin,
  SHOP_ORIGINS_B: SHOPS.b.origin,
  TRUST_PROXY: String(TRUST_PROXY),
})

/** 운영에 있으면 안 되는 이름 — AI는 늘 모의 · 시험 손잡이 · 디자인 견본(README N38 · 결정 D-008 · C-025) */
export const FORBIDDEN_ENV = ["AI_MODE", "ANTHROPIC_API_KEY", "LAYOUT_PREVIEW"]

/** 로컬 컨테이너 확인 포트(deploy:env — 서버 4310 · 쇼핑몰 4311-4312 · 재현 장면 4315-4318 · 견본 찍기 4319 · 시험 4320-4349와 겹치지 않음) */
export const LOCAL_PORT = 4314
/** 로컬 배포 확인의 뒤쪽 서버(http) — 브라우저는 LOCAL_PORT의 HTTPS 앞단으로만 닿음(tls-front.mjs · 4313은 다른 자리와 겹치지 않음) */
export const LOCAL_BACK_PORT = 4313

/** Dockerfile의 ENV 줄(이어 쓴 줄 포함)에서 이름=값 — deploy:env와 단위 시험이 같은 것을 봄 @param {string} src */
export function dockerEnv(src) {
  /** @type {Record<string, string>} */
  const out = {}
  const joined = src.replace(/\\\n/g, " ")
  for (const line of joined.split("\n")) {
    const m = line.match(/^\s*ENV\s+(.+)$/)
    if (!m) continue
    for (const kv of m[1].trim().split(/\s+/)) {
      const i = kv.indexOf("=")
      if (i > 0) out[kv.slice(0, i)] = kv.slice(i + 1)
    }
  }
  return out
}

/** Dockerfile ENV가 운영 설정과 같은지 · 금지 이름이 없는지 @param {string} src @returns {string[]} */
export function dockerEnvProblems(src) {
  const env = dockerEnv(src)
  /** @type {string[]} */
  const out = []
  for (const [k, v] of Object.entries(PROD_ENV))
    if (env[k] !== v) out.push(`Dockerfile ENV ${k}=${env[k]} ≠ ${v}`)
  for (const k of Object.keys(env))
    if (!(k in PROD_ENV)) out.push(`Dockerfile ENV에 운영 설정 밖 이름 ${k}`)
  for (const k of [...FORBIDDEN_ENV])
    if (src.includes(k)) out.push(`Dockerfile에 금지 이름 ${k}`)
  if (/WEBHOOK_SECRET/.test(src)) out.push("Dockerfile에 웹훅 비밀 이름")
  return out
}
