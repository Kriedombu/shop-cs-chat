// 테마 · 토큰 CSS(결정 D-012) — 데모 A와 같은 입력 · 대비 문제 0 · 토큰 값이 패키지 tokens.css와 같음 · 다르면 잡음(견본)
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  ACTION_LIGHT,
  BACKGROUND_LIGHT,
  PAGE_LIGHT,
  SEED,
  render,
  tokenDiff,
  tokenValue,
} from "../../scripts/theme.mjs"

describe("테마 · 토큰", () => {
  it("입력은 데모 A 테마와 같음(A 결정 D-005 · D-018 · D-023)", () => {
    assert.deepEqual(
      [SEED, ACTION_LIGHT, BACKGROUND_LIGHT, PAGE_LIGHT],
      ["#f4a91e", "#2b1f04", "#f9f8f4", "#ffffff"],
    )
  })

  it("대비 문제 0 · 토큰 값이 패키지와 같음 · 밝게 · 어둡게 둘 다 있음", async () => {
    const r = await render()
    assert.deepEqual(r.problems, [])
    assert.deepEqual(r.diff, [])
    assert.match(r.themeCss, /--background: #f9f8f4;/)
    assert.match(r.themeCss, /data-theme="dark"/)
    assert.match(r.tokensFile, /--kui-space-3: 12px;/)
  })

  it("토큰 값이 패키지와 다르면 잡음(견본)", async () => {
    const { tokensFile } = await render()
    const pkgLike = tokensFile
    const changed = tokensFile.replace(
      "--kui-space-3: 12px;",
      "--kui-space-3: 13px;",
    )
    assert.deepEqual(tokenDiff(changed, pkgLike), [
      ":root --kui-space-3: 우리 13px · 패키지 12px",
    ])
    const dropped = tokensFile.replace(/\s*--kui-row-h: 36px;/, "")
    assert.ok(
      tokenDiff(dropped, pkgLike).some((d) =>
        d.endsWith("--kui-row-h: 패키지에만 있음"),
      ),
    )
  })

  it("DTCG 값 옮기기 견본", () => {
    assert.equal(
      tokenValue({ $type: "dimension", $value: { value: -0.21, unit: "px" } }),
      "-0.21px",
    )
    assert.equal(
      tokenValue({ $type: "cubicBezier", $value: [0, 0, 0.2, 1] }),
      "cubic-bezier(0, 0, 0.2, 1)",
    )
    assert.equal(tokenValue({ $type: "number", $value: 700 }), "700")
    assert.throws(() => tokenValue({ $type: "color", $value: "#fff" }))
  })
})
