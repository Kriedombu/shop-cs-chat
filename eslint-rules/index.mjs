// 이 레포 린트 규칙 — 「색 · 크기 숫자 직접 쓰기 금지」(공통 디자인 규칙 4 · 0-나 9절 결정 11 · 결정 D-015)
// 부품은 바닐라로 직접 만들되 값은 kriedombu-ui 토큰(--kui-*)과 테마 색(--accent 등) CSS 변수만 쓴다.
//   JS: 문자열 · 템플릿 글에 색(#rgb · rgb() · hsl() · oklch() …) · 길이(12px · 1.5rem …) · 단위만 따로 쓴 글("px")
//   CSS: 0이 아닌 길이(Dimension — 격자 비율 fr · 화면 높이 비율 dvh · svh · lvh는 뺌) · 색(#hex · rgb() 등 · 이름 색). 미디어 · 컨테이너 조건의 폭(360 · 768 · 1280)은 CSS 변수를
//        쓸 수 없어 됨. 만든 테마 · 토큰 CSS(src/public/theme.css · tokens.css)는 린트에서 뺀다

const COLOR_FN = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(/i
const HEX = /(?<![\w&])#[0-9a-fA-F]{3,8}\b/
const LENGTH =
  /(?<![\w-])-?\d*\.?\d+(?:px|rem|em|ex|ch|vh|vw|vmin|vmax|dvh|svh|lvh|pt|cm|mm|in)\b/
const UNIT_ONLY = /^(?:px|rem|em|vh|vw|pt)$/
// CSS에서 크기 값으로 보지 않는 비율 단위(격자 비율 · 화면 높이 비율)
const RATIO_UNITS = new Set(["fr", "dvh", "svh", "lvh"])

/** @param {string} text @returns {string | null} 걸린 종류 */
export function rawKind(text) {
  if (HEX.test(text) || COLOR_FN.test(text)) return "색"
  if (LENGTH.test(text) || UNIT_ONLY.test(text.trim())) return "크기"
  return null
}

const MESSAGE =
  "{{kind}} 값을 코드에 바로 쓰지 않는다 — kriedombu-ui 토큰 · 테마 CSS 변수(var(--kui-…) · var(--accent) 등)를 쓴다(결정 D-015)"

/** @type {import("eslint").Rule.RuleModule} */
const jsRule = {
  meta: {
    type: "problem",
    docs: { description: "JS 문자열에 색 · 크기 값을 바로 쓰지 않음" },
    messages: { raw: MESSAGE },
    schema: [],
  },
  create(context) {
    /** @param {import("eslint").Rule.Node} node @param {string} text */
    const check = (node, text) => {
      const kind = rawKind(text)
      if (kind) context.report({ node, messageId: "raw", data: { kind } })
    }
    return {
      Literal(node) {
        if (typeof node.value === "string") check(node, node.value)
      },
      TemplateElement(node) {
        check(node, node.value.cooked ?? node.value.raw)
      },
    }
  },
}

const NAMED_COLORS = new Set(
  "black white red green blue yellow orange purple pink brown gray grey silver navy teal maroon olive lime aqua fuchsia cyan magenta gold beige ivory coral salmon tomato crimson indigo violet khaki lavender".split(
    " ",
  ),
)

/** CSS(@eslint/css · CSSTree 마디) */
const cssRule = {
  meta: {
    type: "problem",
    docs: { description: "CSS에 색 · 크기 값을 바로 쓰지 않음" },
    messages: { raw: MESSAGE },
    schema: [],
  },
  /** @param {any} context */
  create(context) {
    /** @param {any} node */
    const inPrelude = (node) =>
      context.sourceCode
        .getAncestors(node)
        .some((/** @type {any} */ a) => a.type === "AtrulePrelude")
    /** @param {any} node */
    const inDeclaration = (node) =>
      context.sourceCode
        .getAncestors(node)
        .some((/** @type {any} */ a) => a.type === "Declaration")
    /** @param {any} node @param {string} kind */
    const report = (node, kind) =>
      context.report({ loc: node.loc, messageId: "raw", data: { kind } })
    return {
      /** @param {any} node */
      Dimension(node) {
        // fr은 격자 칸의 비율 · dvh · svh · lvh는 화면 높이의 비율(%와 같은 꼴)이라 크기 값이 아님
        if (
          Number(node.value) !== 0 &&
          !RATIO_UNITS.has(String(node.unit).toLowerCase()) &&
          !inPrelude(node)
        )
          report(node, "크기")
      },
      /** @param {any} node */
      Hash(node) {
        if (inDeclaration(node)) report(node, "색")
      },
      /** @param {any} node */
      Function(node) {
        if (COLOR_FN.test(`${node.name}(`)) report(node, "색")
      },
      /** @param {any} node */
      Identifier(node) {
        if (
          inDeclaration(node) &&
          NAMED_COLORS.has(String(node.name).toLowerCase())
        )
          report(node, "색")
      },
    }
  },
}

export default {
  meta: { name: "shop-cs-chat-local" },
  rules: {
    "no-raw-design-values": jsRule,
    "no-raw-design-values-css": cssRule,
  },
}
