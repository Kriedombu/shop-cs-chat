# 운영 이미지 — Render 웹 서비스(결정 D-013 · D-045). Node 판을 정확히 못 박는다(0-나 결정 9)
# 운영 설정은 비밀이 아닌 공개 주소 · 숫자라 여기 ENV에 둔다(K2 — Render CLI가 환경 변수를 고치지 못함). 값은 scripts/deploy/target.mjs와 같아야 함(test/unit/deploy.test.mjs)
# 비밀은 넣지 않는다: 웹훅 비밀은 뜰 때 난수(모의 발신기가 자기에게 보냄) · AI는 운영에서 늘 모의
FROM node:26.13.1-bookworm-slim
WORKDIR /app
# Node 26에는 corepack이 없다(첫날 확인) — 레포의 packageManager 판을 직접
RUN npm install -g pnpm@11.24.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --prod
COPY src ./src
COPY scripts/theme.mjs ./scripts/theme.mjs
# 테마 · 토큰 CSS는 빌드 때 만든다(결정 D-012 — git 밖)
RUN node scripts/theme.mjs build \
  && mkdir -p data \
  && chown node:node data
ENV NODE_ENV=production \
  APP_ORIGIN=https://shop-cs-chat.onrender.com \
  SHOP_ORIGINS_A=https://shop-cs-chat-shop-a.vercel.app \
  SHOP_ORIGINS_B=https://shop-cs-chat-shop-b.vercel.app \
  TRUST_PROXY=1
USER node
# PORT는 Render가 준다 · HOST 기본 0.0.0.0 · SQLite는 /app/data(뜰 때마다 새로 — 결정 D-003)
CMD ["node", "src/server/main.js"]
