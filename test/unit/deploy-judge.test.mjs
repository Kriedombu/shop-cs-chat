// 배포 판정 순수 함수(scripts/deploy/judge.mjs · 결정 D-045 K5) — 견본으로 통과 · 실패를 모두 보고, 실행기 출력 가림(sh.mjs mask)도 봄
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  appLines,
  createArgs,
  errorLines,
  findService,
  headerProblems,
  healthProblems,
  lines,
  logOutputLines,
  preflightProblems,
  redeployProblems,
  serviceProblems,
  shopProblems,
  STATIC_PATHS,
  staticProblems,
  statusProblems,
  trustProxyProblems,
  xffOf,
} from "../../scripts/deploy/judge.mjs"
import { mask, parseJson } from "../../scripts/deploy/sh.mjs"
import { BRANCH, RENDER, REPO } from "../../scripts/deploy/target.mjs"
import { SECURITY_HEADERS, widgetCsp } from "../../src/server/pages.js"

/** 대상과 같은 서비스(2026-12-26 잰 `render services -o json` 칸 꼴) @returns {import("../../scripts/deploy/judge.mjs").RenderService & { serviceDetails: NonNullable<import("../../scripts/deploy/judge.mjs").RenderService["serviceDetails"]> }} */
const good = () => ({
  id: "srv-x",
  name: RENDER.name,
  type: "web_service",
  autoDeploy: "no",
  suspended: "not_suspended",
  serviceDetails: {
    runtime: "docker",
    plan: RENDER.plan,
    region: RENDER.region,
    numInstances: RENDER.instances,
    url: RENDER.origin,
    healthCheckPath: RENDER.healthPath,
  },
})

describe("배포 판정(judge.mjs)", () => {
  it("findService — 이름으로 찾음 · 없으면 null · 둘이면 던짐 · 배열 아니면 던짐", () => {
    const other = { service: { ...good(), name: "남의-서비스" } }
    assert.equal(
      findService([other, { service: good() }], RENDER.name)?.id,
      "srv-x",
    )
    assert.equal(findService([other], RENDER.name), null)
    assert.throws(() =>
      findService([{ service: good() }, { service: good() }], RENDER.name),
    )
    assert.throws(() => findService({}, RENDER.name))
  })

  it("serviceProblems — 같으면 0 · 칸마다 다르면 그 줄(자동 배포 켜짐 · 인스턴스 둘 · 런타임 node)", () => {
    assert.deepEqual(serviceProblems(good(), RENDER), [])
    const s = good()
    s.autoDeploy = "yes"
    s.serviceDetails.numInstances = 2
    s.serviceDetails.runtime = "node"
    const p = serviceProblems(s, RENDER)
    assert.equal(p.length, 3)
    assert.ok(p.some((x) => x.includes("자동 배포")))
    assert.ok(p.some((x) => x.includes("인스턴스 수")))
    assert.ok(p.some((x) => x.includes("런타임")))
  })

  it("createArgs — Docker · 자동 배포 끔 · 인스턴스 1 · 상태 확인 · 환경 변수 없음", () => {
    const a = createArgs(RENDER, REPO, BRANCH)
    const at = (/** @type {string} */ f) => a[a.indexOf(f) + 1]
    assert.equal(at("--runtime"), "docker")
    assert.equal(at("--num-instances"), "1")
    assert.equal(at("--health-check-path"), "/healthz")
    assert.equal(at("--repo"), REPO)
    assert.ok(a.includes("--auto-deploy=false"))
    assert.ok(!a.includes("--env-var"), "운영 설정은 Dockerfile(K2)")
  })

  it("preflightProblems — 깨끗 · 같은 HEAD · CI 통과면 0 · 하나씩 깨면 그 줄", () => {
    const ok = {
      dirty: false,
      head: "a".repeat(40),
      remoteHead: "a".repeat(40),
      ci: { status: "completed", conclusion: "success" },
    }
    assert.deepEqual(preflightProblems(ok), [])
    assert.equal(preflightProblems({ ...ok, dirty: true }).length, 1)
    assert.equal(
      preflightProblems({ ...ok, remoteHead: "b".repeat(40) }).length,
      1,
    )
    assert.equal(preflightProblems({ ...ok, ci: null }).length, 1)
    assert.match(
      preflightProblems({
        ...ok,
        ci: { status: "in_progress", conclusion: "" },
      })[0],
      /끝나지 않음/,
    )
    assert.match(
      preflightProblems({
        ...ok,
        ci: { status: "completed", conclusion: "failure" },
      })[0],
      /통과가 아님/,
    )
  })

  it("healthProblems — 200 · ready · 커밋 같음 / 다른 커밋 · 준비 중 · 503", () => {
    const h = "c".repeat(40)
    assert.deepEqual(healthProblems(200, { state: "ready", commit: h }, h), [])
    assert.deepEqual(
      healthProblems(200, { state: "ready", commit: null }, null),
      [],
    )
    assert.equal(
      healthProblems(200, { state: "ready", commit: "d".repeat(40) }, h).length,
      1,
    )
    assert.equal(
      healthProblems(503, { state: "filling", commit: h }, h).length,
      2,
    )
  })

  it("headerProblems — 코드의 머리글 그대로면 0 · 위젯 문서는 그 고객사 출처만 · no-store", () => {
    const page = new Headers({
      "content-security-policy": SECURITY_HEADERS["Content-Security-Policy"],
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    })
    assert.deepEqual(headerProblems(page, { kind: "page" }, "쪽"), [])
    const o = ["https://a.test"]
    const widget = new Headers({
      "content-security-policy": widgetCsp(o),
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "cache-control": "no-store",
    })
    assert.deepEqual(
      headerProblems(widget, { kind: "widget", origins: o }, "위젯"),
      [],
    )
    // 다른 고객사 출처까지 열린 위젯 문서 · no-store 빠짐
    const wide = new Headers(widget)
    wide.set("content-security-policy", widgetCsp([...o, "https://b.test"]))
    wide.delete("cache-control")
    assert.equal(
      headerProblems(wide, { kind: "widget", origins: o }, "위젯").length,
      2,
    )
    const bare = new Headers()
    assert.equal(headerProblems(bare, { kind: "api" }, "API").length, 3)
  })

  it("shopProblems — 운영 서버의 embed.js · 그 위젯 · http 섞임", () => {
    const s = "https://srv.test"
    const html = `<script src="${s}/embed.js" data-widget="w_a" async></script><svg xmlns="http://www.w3.org/2000/svg"></svg>`
    assert.deepEqual(shopProblems(200, html, s, "w_a", "A"), [])
    assert.equal(
      shopProblems(200, html.replace(s, "http://localhost:4310"), s, "w_a", "A")
        .length,
      2,
    )
    assert.equal(shopProblems(200, html, s, "w_b", "A").length, 1)
    assert.equal(shopProblems(404, html, s, "w_a", "A").length, 1)
  })

  it("trustProxyProblems — 잰 수와 같으면 0 · 다르면 고칠 값 · 못 찾음", () => {
    assert.deepEqual(trustProxyProblems(1, 1), [])
    assert.match(trustProxyProblems(2, 1)[0], /2로 고치고/)
    assert.match(trustProxyProblems(null, 1)[0], /찾지 못함/)
  })

  it("redeployProblems — 세대가 바뀌고 커밋이 HEAD · 앞 기록 없음 · 세대 그대로", () => {
    const h = "e".repeat(40)
    assert.deepEqual(
      redeployProblems(
        { generation: "G1", commit: h },
        { generation: "G2", commit: h },
        h,
      ),
      [],
    )
    assert.equal(
      redeployProblems(null, { generation: "G2", commit: h }, h).length,
      1,
    )
    assert.equal(
      redeployProblems(
        { generation: "G2", commit: h },
        { generation: "G2", commit: h },
        h,
      ).length,
      1,
    )
  })

  it("statusProblems · lines — 상태 · 오류 코드 · 요약 줄", () => {
    assert.deepEqual(
      statusProblems(
        "x",
        403,
        { error: "origin_rejected" },
        403,
        "origin_rejected",
      ),
      [],
    )
    assert.equal(statusProblems("x", 200, null, 403).length, 1)
    assert.equal(
      statusProblems("x", 403, { error: "other" }, 403, "origin_rejected")
        .length,
      1,
    )
    assert.deepEqual(lines("확인", []), ["✓ 확인"])
    assert.deepEqual(lines("확인", ["a", "b"]), ["✗ 확인 — a", "✗ 확인 — b"])
  })

  it("mask · parseJson — 메일 · Render 토큰 꼴을 가림 · 앞 안내 줄 뒤의 JSON", () => {
    const fake = ["someone", "example.test"].join("@")
    const token = ["rnd", "AbCdEf0123456789"].join("_")
    const out = mask(`로그인: ${fake} · 토큰 ${token}`)
    assert.ok(!out.includes(fake) && !out.includes(token), out)
    assert.match(out, /<메일>.*<토큰>/)
    assert.deepEqual(parseJson('안내 줄\n[{"a":1}]'), [{ a: 1 }])
    assert.throws(() => parseJson("JSON 없음"))
  })

  it("staticProblems — 200 · 매번 다시 확인이면 0 · 오래 저장 · 404면 그 줄 · 테마 파일 포함", () => {
    assert.ok(STATIC_PATHS.includes("/theme.css"))
    const h = (/** @type {string} */ cc) => new Headers({ "cache-control": cc })
    assert.deepEqual(staticProblems("/a.js", 200, h("public, max-age=0")), [])
    assert.deepEqual(staticProblems("/a.js", 200, h("no-store")), [])
    assert.match(
      staticProblems("/a.js", 200, h("public, max-age=31536000")).join(),
      /낡은 파일/,
    )
    assert.match(staticProblems("/theme.css", 404, h("no-store")).join(), /404/)
  })

  it("appLines · logOutputLines — 한 덩어리 JSON · 줄마다 JSON · 메시지 안 글 모두에서 앱 줄만", () => {
    const app = {
      t: "2026-12-26T00:00:00Z",
      level: "info",
      event: "api.request",
      requestId: "rid-12345678",
      detail: { xffCount: 1 },
    }
    const err = { t: "x", level: "error", event: "boot.failed", msg: "망가짐" }
    // Render 줄 꼴은 재지 않음 — 메시지 칸 이름에 기대지 않고 글을 모두 훑음
    const render = [
      {
        id: "1",
        message: JSON.stringify(app),
        labels: [{ name: "type", value: "app" }],
      },
      { id: "2", message: "==> Build successful" },
      { id: "3", text: `prefix ${JSON.stringify(err)}` },
    ]
    assert.deepEqual(
      logOutputLines(JSON.stringify(render)).map((l) => l.event),
      ["api.request", "boot.failed"],
    )
    assert.deepEqual(
      logOutputLines(render.map((r) => JSON.stringify(r)).join("\n")).map(
        (l) => l.event,
      ),
      ["api.request", "boot.failed"],
    )
    assert.deepEqual(appLines("글뿐"), [])
    const ls = logOutputLines(JSON.stringify(render))
    assert.equal(xffOf(ls, "rid-12345678"), 1)
    assert.equal(xffOf(ls, "rid-other"), null)
    assert.deepEqual(errorLines(ls), ["x boot.failed 망가짐"])
  })
})
