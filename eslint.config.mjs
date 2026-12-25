// ESLint — 일반 린트(@eslint/js 권장) + 이 레포 규칙 「색 · 크기 숫자 직접 쓰기 금지」(JS · CSS — 결정 D-015)
// kriedombu-ui 컴포지션 린트(kuiLint)는 걸지 않는다 — 규칙이 모두 React · JSX 부품 대상이라 바닐라 JS에 맞지 않음(0-나 9절 결정 11 · 결정 D-011)
import css from "@eslint/css"
import js from "@eslint/js"
import globals from "globals"
import local from "./eslint-rules/index.mjs"

export default [
  {
    ignores: [
      "node_modules/**",
      ".test-tmp/**",
      "coverage/**",
      "data/**",
      // 만든 쇼핑몰 정적 파일(pnpm build — 원본은 src/public · scripts/shop-build.mjs)
      ".shops/**",
      // 만든 파일(pnpm theme:build) — 값은 kriedombu-ui 테마 모듈 · tokens.json에서 옴
      "src/public/theme.css",
      "src/public/tokens.css",
    ],
  },
  {
    files: ["**/*.{js,mjs}"],
    ...js.configs.recommended,
    languageOptions: {
      ecmaVersion: 2025,
      sourceType: "module",
      globals: { ...globals.node },
    },
  },
  {
    // 브라우저 시험 — page.evaluate 안의 함수는 브라우저에서 돈다(document · window)
    files: ["test/e2e/**/*.mjs"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    // 브라우저에서 도는 JS — 디자인 견본(src/design) · 찍기 스크립트의 page.evaluate 안 함수
    files: [
      "src/design/**/*.js",
      "src/public/**/*.js",
      "scripts/wire-shots.mjs",
      "scripts/sian-shots.mjs",
      "scripts/sian-compare.mjs",
      "scripts/lib/layout-check.mjs",
      "scripts/lib/contrast-check.mjs",
      "scripts/repro/scenes/*.mjs",
      "scripts/repro/kit.mjs",
      "scripts/deploy/flows.mjs",
      "scripts/browser-check/*.mjs",
    ],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ["src/**/*.js"],
    plugins: { local },
    rules: { "local/no-raw-design-values": "error" },
  },
  {
    files: ["**/*.css"],
    plugins: { css, local },
    language: "css/css",
    rules: {
      ...css.configs.recommended.rules,
      // 토큰 · 테마 변수는 빌드 때 만든 CSS(src/public — git 밖)에만 있어 린터가 값을 모른다 — 모르는 변수만 넘기고 속성 · 값 검사는 그대로
      "css/no-invalid-properties": ["error", { allowUnknownVariables: true }],
      "local/no-raw-design-values-css": "error",
      "local/width-keyword-only-in-borders": "error",
    },
  },
  {
    // 디자인 견본(와이어프레임 · 시안)은 찍기 도구의 Chrome에서만 본다 — 창을 여는 단추 곁에 붙이는 anchor positioning만 허용(제품 화면 CSS는 그대로 막음)
    files: ["src/design/**/*.css"],
    rules: {
      "css/use-baseline": [
        "error",
        {
          allowProperties: ["position-anchor", "position-try-fallbacks"],
          allowFunctions: ["anchor"],
        },
      ],
    },
  },
]
