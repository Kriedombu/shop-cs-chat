// 로컬 배포 확인(check:deploy local)의 HTTPS 앞단 — 로컬 서버(http)를 자체 서명 인증서의 https로 감싼다(결정 D-047 덧붙임)
//   까닭(2026-12-26 첫 로컬 실행): 세션 쿠키가 `__Host-sid; Secure`(src/server/gate.js)라 WebKit은 http://127.0.0.1에서 받지 않아
//   로그인이 30초 끊김으로 끝났다(Chromium · Firefox는 localhost를 예외로 받음 — 엔진마다 조건이 달라짐). 운영은 Render 앞단의 https이므로
//   로컬 점검도 https로 돌려 엔진 셋을 같은 조건에 둔다. 같은 원인을 데모 A가 같은 꼴(브라우저 점검용 TLS 중계)로 풀었다
//   인증서는 실행마다 임시 폴더에 새로 만들고(하루짜리 · 127.0.0.1) 브라우저 쪽은 인증서 오류를 받아 넘긴다(Playwright ignoreHTTPSErrors ·
//   Puppeteer acceptInsecureCerts) · node fetch는 로컬 꼴 동안만 검증을 끈다(check.mjs local — 상대는 127.0.0.1뿐)
//   요청 · 응답을 그대로 흘려 보낸다(SSE가 끊기지 않게). Host · Origin은 그대로 — X-Forwarded-For는 붙이지 않는다(꾸민 XFF 빈도 한도 줄이 그대로 돎)
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { request as httpRequest } from "node:http"
import { createServer } from "node:https"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { assertPortFree } from "../lib/port-free.mjs"

/** openssl로 127.0.0.1용 자체 서명 인증서(하루) @returns {{ key: Buffer, cert: Buffer }} */
export function selfSignedCert() {
  const dir = mkdtempSync(join(tmpdir(), "scs-tls-"))
  try {
    const r = spawnSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-days",
        "1",
        "-subj",
        "/CN=127.0.0.1",
        "-addext",
        "subjectAltName=IP:127.0.0.1",
        "-keyout",
        join(dir, "key.pem"),
        "-out",
        join(dir, "cert.pem"),
      ],
      { encoding: "utf8" },
    )
    if (r.status !== 0)
      throw new Error(
        `openssl 실패(${r.status}): ${(r.stderr ?? "").slice(0, 300)}`,
      )
    return {
      key: readFileSync(join(dir, "key.pem")),
      cert: readFileSync(join(dir, "cert.pem")),
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * https://127.0.0.1:<port> → target(http)
 * @param {{ port: number, target: string }} o
 * @returns {Promise<{ base: string, stop: () => Promise<void> }>}
 */
export async function startTlsFront({ port, target }) {
  await assertPortFree(port)
  const t = new URL(target)
  const { key, cert } = selfSignedCert()
  /** @type {Set<import("node:net").Socket>} */
  const sockets = new Set()
  const server = createServer({ key, cert }, (req, res) => {
    const up = httpRequest(
      {
        hostname: t.hostname,
        port: t.port,
        method: req.method,
        path: req.url,
        headers: req.headers,
      },
      (upRes) => {
        res.writeHead(upRes.statusCode ?? 502, upRes.headers)
        upRes.pipe(res)
      },
    )
    up.on("error", () => {
      if (!res.headersSent) res.writeHead(502)
      res.end()
    })
    res.on("close", () => up.destroy())
    req.pipe(up)
  })
  server.on("connection", (s) => {
    sockets.add(s)
    s.on("close", () => sockets.delete(s))
  })
  await new Promise((ok, fail) => {
    server.once("error", fail)
    server.listen(port, "127.0.0.1", () => ok(undefined))
  })
  return {
    base: `https://127.0.0.1:${port}`,
    stop: () =>
      new Promise((ok) => {
        for (const s of sockets) s.destroy()
        server.close(() => ok(undefined))
      }),
  }
}
