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
      "local/no-raw-design-values-css": "error",
    },
  },
]
