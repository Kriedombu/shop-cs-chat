// 상담 인박스 화면 라우트(순서 B3 · src/server/pages.js) — 세션 없으면 로그인으로 · 돌아올 주소 · 보안 머리글 · 정적 파일
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, it } from "node:test"
import { safeNext as pageNext } from "../../src/public/app/lib.js"
import { safeNext as serverNext } from "../../src/server/pages.js"
import { shopHtml } from "../../scripts/shop-build.mjs"
import { COPY } from "../../src/copy.js"
import { SEED } from "../../src/server/seed.js"
import { startApp } from "../helpers/app.mjs"

describe("화면 라우트", () => {
  it("T-20 세션 없이 /inbox · /inbox/c/<ID>를 열면 /login?next=<그 주소>로(서버가 모르는 세션 쿠키면 &ended=1) · 세션이 있으면 껍데기", async () => {
    const app = await startApp()
    for (const path of [
      "/inbox",
      "/inbox/c/c_abc123",
      "/inbox?status=done&channel=web",
      "/inbox/mock-channel",
    ]) {
      const r = await app.get(path)
      assert.equal(r.status, 302, path)
      assert.equal(
        r.headers.get("location"),
        `/login?next=${encodeURIComponent(path)}`,
      )
      assert.equal(r.headers.get("cache-control"), "no-store")
    }
    // 세션 쿠키는 있는데 서버가 모름(만료 · 서버가 다시 뜸) → 「세션이 끝났습니다」 띠 표시(&ended=1)
    assert.equal(
      (
        await app.get("/inbox/c/c_abc123", {
          cookie: "__Host-sid=unknown-token",
        })
      ).headers.get("location"),
      `/login?next=${encodeURIComponent("/inbox/c/c_abc123")}&ended=1`,
    )
    // 쿼리로 꾸민 돌아올 주소는 /inbox로
    assert.equal(
      (await app.get("/inbox?x=//evil.test")).headers.get("location"),
      `/login?next=${encodeURIComponent("/inbox")}`,
    )
    const cookie = await app.login("agent-a")
    const r = await app.get("/inbox/c/c_abc123", { cookie })
    assert.equal(r.status, 200)
    assert.match(r.headers.get("content-type") ?? "", /text\/html/)
    assert.match(await r.text(), /\/app\/inbox\.js/)
    const mock = await app.get("/inbox/mock-channel", { cookie })
    assert.equal(mock.status, 200)
    assert.match(await mock.text(), /\/app\/inbox\.js/)
    assert.equal((await app.get("/login")).status, 200)
  })

  it("T-20 돌아올 주소는 인박스 쪽만 — 다른 출처 · 경로 올라가기는 /inbox(서버 · 쪽 스크립트 같은 꼴)", () => {
    for (const safeNext of [serverNext, pageNext]) {
      assert.equal(safeNext("/inbox"), "/inbox")
      assert.equal(safeNext("/inbox/c/c_x-1"), "/inbox/c/c_x-1")
      // SC-7 모의 채널 쪽(B8 · README N60)
      assert.equal(safeNext("/inbox/mock-channel"), "/inbox/mock-channel")
      // SC-4 · SC-4.1 · SC-4.2 처리 건 · 입금 대조 쪽(B13 · 결정 D-050 R12) — 거르기 쿼리도 남음
      for (const ok of [
        "/inbox/returns",
        "/inbox/returns?stage=awaiting_deposit",
        "/inbox/returns/r_x-1",
        "/inbox/deposits",
        "/inbox/deposits?result=unowned",
      ])
        assert.equal(safeNext(ok), ok, ok)
      // 거르기 쿼리는 남음(README N37)
      assert.equal(
        safeNext("/inbox?status=done&channel=web"),
        "/inbox?status=done&channel=web",
      )
      assert.equal(
        safeNext("/inbox/c/c_x-1?status=all"),
        "/inbox/c/c_x-1?status=all",
      )
      for (const bad of [
        "//evil.test/inbox",
        "https://evil.test/inbox",
        "/inbox/../login",
        "/inbox/c/a/b",
        "/inboxx",
        "/inbox?next=//evil.test",
        "/inbox?a=https://evil.test",
        "/inbox?a=%2F%2Fevil.test",
        "/inbox/c/a?x#y",
        "/inbox/mock-channel/x",
        "/inbox/mock-channelx",
        "/inbox/returns/a/b",
        "/inbox/returnsx",
        "/inbox/deposits/x",
        "",
      ])
        assert.equal(safeNext(bad), "/inbox", bad)
    }
  })

  it("T-56 보안 머리글이 화면 · API 응답에 걸림(로컬 몫 — 배포 몫은 B10)", async () => {
    const app = await startApp()
    for (const path of ["/login", "/api/session", "/app/login.js"]) {
      const r = await app.get(path)
      const csp = r.headers.get("content-security-policy") ?? ""
      for (const want of [
        "default-src 'self'",
        "script-src 'self'",
        "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'none'",
        "frame-ancestors 'none'",
      ])
        assert.ok(csp.includes(want), `${path}: ${want}`)
      assert.equal(r.headers.get("x-content-type-options"), "nosniff", path)
      assert.equal(r.headers.get("referrer-policy"), "no-referrer", path)
    }
  })

  it("T-144 쪽이 쓰는 정적 파일 — 화면 글 파일 · 부품 · 테마 · 글꼴", async () => {
    const app = await startApp()
    for (const [path, type] of /** @type {[string, RegExp][]} */ ([
      ["/copy.js", /javascript/],
      ["/ui/parts.js", /javascript/],
      ["/ui/icons.json", /json/],
      ["/ui/parts.css", /css/],
      ["/app/app.css", /css/],
      ["/font/PretendardVariable.woff2", /font|woff2|octet/],
    ])) {
      const r = await app.get(path)
      assert.equal(r.status, 200, path)
      assert.match(r.headers.get("content-type") ?? "", type, path)
    }
  })

  it("T-144 레포가 점(.)으로 시작하는 폴더 아래여도 정적 파일이 열림 — 서버의 sendFile은 모두 root와 함께(절대 경로만 주면 send가 경로의 점 폴더를 보고 404)", () => {
    const dir = join(import.meta.dirname, "../../src/server")
    /** @type {string[]} */
    const bad = []
    let calls = 0
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".js")))
      for (const m of readFileSync(join(dir, f), "utf8").matchAll(
        /\.sendFile\(([^)]*)\)/g,
      )) {
        calls++
        if (!/\broot\s*:/.test(m[1] ?? "")) bad.push(`${f}: ${m[0]}`)
      }
    assert.ok(calls > 0, "sendFile을 찾지 못함 — 검사가 낡음")
    assert.deepEqual(bad, [])
  })

  it("T-207 자바스크립트 꺼짐 — 로그인 · 인박스 · 위젯 문서 · 쇼핑몰 쪽이 문구 파일의 안내를 noscript로 실음 · 채우지 않은 자리 없음", async () => {
    const app = await startApp()
    const cookie = await app.login("agent-a")
    /** @type {[string, string][]} */
    const docs = [
      ["로그인", await (await app.get("/login")).text()],
      ["인박스", await (await app.get("/inbox", { cookie })).text()],
      ["위젯 문서", await (await app.get(`/w/${SEED.widgets.a}`)).text()],
      ["쇼핑몰 A", shopHtml("a", "http://127.0.0.1:4310", SEED.widgets.a)],
    ]
    for (const [name, html] of docs) {
      const note =
        /<noscript>\s*<p class="s-noscript">([^<]*)<\/p>\s*<\/noscript>/.exec(
          html,
        )
      assert.ok(note, `${name}: noscript 안내 없음`)
      assert.equal(note[1], COPY.server.noScript, name)
      assert.doesNotMatch(html, /\{\{\w+\}\}/, `${name}: 채우지 않은 자리`)
    }
  })
})
