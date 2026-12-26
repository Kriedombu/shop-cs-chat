// 시험 위생 — 시험이 「남이 남긴 것」 · 시각 운에 기대지 않게 막는 정적 검사(b-kickoff 2-6 2번 · 데모 A test-hygiene의 꼴 · 결정 D-019)
// 검사마다 「위반을 잡음(견본)」을 함께 둔다(빈 통과 막기)
// ① 서버를 띄우는 곳은 먼저 포트가 비었는지(assertPortFree) — 앞 실행이 남긴 서버를 보고 지나가지 않게(데모 A 2026-12-19)
//    앱 서버(spawn main.js)와 가상 쇼핑몰(serveShop — 순서 B4) 둘 다
// ② 시험 포트는 4320-4349 안 · 파일 사이 겹치지 않음 — 서버 시험은 동시에 돈다(--test-concurrency)
// ③ 고정 시간 기다림 금지 — 기다림은 test/helpers/until.mjs(조건이 설 때까지 다시 봄) 하나(원문 2장 18번) · 잠듦 앞단 sleep-proxy.mjs의 시계(무요청 타이머) · cleanup.mjs의 정리 한도는 기다림이 아니라 뺌(결정 D-044 · ⑮)
// ④ Chrome 띄우기 · 새 쪽 열기는 test/e2e/browser.mjs 한 곳
// ⑤ axe와 건너뛸 규칙(KNOWN)은 test/e2e/axe.mjs 한 곳(화면이 생기면 — 데모 A 「베낀 목록」)
// ⑥ 로그인 단추는 계정 값으로 고른다 — 글(form[aria-label=…])로 고르지 않음(데모 A 2026-12-19)
// ⑦ 프로세스가 끝나기를 한도 없이 기다리지 않는다 — exit · close 이벤트 약속 대신 test/helpers/until.mjs exitOf(한도 안에서 다시 봄)
//    까닭(B1 위반 주입): 기대한 종료가 오지 않자 시험이 시간 한도까지 멈추고 finally가 돌지 않아 띄운 서버가 남아 시험 프로세스도 끝나지 않았다
//    HTTP 요청 · 응답(`req` · `res`)의 close는 흐름이 닫힘이라 뺀다(B9 잠듦 앞단 — 브라우저가 끊으면 서버 쪽도 끊음)
// ⑧ 위젯 여는 단추는 pressLauncher로만 누르고(f.click(".a-launch") 금지), pressLauncher는 누르기 전에 크기 맞춤(settled)과
//    입력 경로 확인(마우스를 옮겨 안쪽이 받은 pointermove가 단추 위인지 — __over)을 기다린다
//    까닭(B4 CI): iframe은 다른 프로세스라 바깥이 크기를 바꾼 뒤 안쪽 레이아웃 · 브라우저의 hit-test 자료가 늦게 따라온다 — 그 사이 누른 클릭이 빗나감
// ⑨ 시험은 자기가 남긴 것만 읽는다(SSE 이벤트 — 순서 B5): 받은 이벤트를 종류(type)만으로 거르지 않고 그 시험의 표지(본문 · 대화 ID · 스냅샷)로 거른 뒤 센다 ·
//    assert에서 받은 이벤트 수(.events.length) · 이벤트 표 줄 수(count(…, "event"))를 그대로 세지 않는다(0 · 앞 값과 견줄 때만 됨 — 「하나도 없음」 · 「바뀌지 않음」은 남의 것이 섞여도 같은 뜻)
//    까닭: 시드 · 다른 시험 · 같은 화면의 다른 요청이 남긴 이벤트가 섞이면 수가 바뀐다(데모 A 꼴)
//    웹훅 기록(B8): 웹훅 표(webhook_event · webhook_review · mock_outbox)도 표 이름만으로 세지 않는다 — 시드가 기록 · 복사본을 넣고(README N57)
//    같은 앱의 다른 시험이 보낸 웹훅이 섞인다. 그 시험의 이벤트 ID · 문의 ID로 거른 조건(`… WHERE event_id = …`)을 붙여 센다
// ⑩ 시드 줄은 test/helpers/app.mjs conversationOf(db, 고객사, 조건)로만 고른다 — 시험 파일에서 SQL `LIMIT 1`로 직접 고르지 않음 · 기대는 상태는 조건에 적음
//    까닭(B6 앞 CI): ID가 뜰 때마다 무작위라 `ORDER BY id LIMIT 1`이 실행마다 다른 시드 대화를 골랐고, 이미 「완료」인 대화를 고른 실행(약 25%)에서
//    T-75의 「완료로 바꿈」이 변경 없음 200이 되어 빨강 · T-15는 상태 이벤트 없이 「새지 않음」을 단언해 확인한 것 없이 초록이었다. conversationOf는 마지막 메시지 시각 순(고객사 안에서 겹치지 않음 — 이 검사가 봄)이라 늘 같은 줄
// ⑪ 한 시험이 쪽을 둘 이상 연 채로 누르기 · 키 입력을 할 때(누르는 함수에 쪽을 넘기는 것 포함)는 그 쪽이 맨 앞이어야 한다 — 맨 앞은 마지막에 연 쪽이나 마지막에 `bringToFront`한 쪽
//    까닭(B6 T-81): 새 쪽이 앞 탭이 되면 앞 쪽은 뒤 탭이라 그리기가 멈추고, Puppeteer click은 그려진 자리를 기다려 멈춘다(Runtime.callFunctionOn 180초 시간 넘김).
//    누를 쪽을 앞으로 가져온다(업계 사례 — 뒤 탭 클릭 멈춤 · bringToFront). 다른 탭은 읽기만.
//    B11 T-131: 다른 탭을 먼저 열고 앞 쪽에서 login — bringToFront가 시험 뒤쪽에 「있기만」 해 옛 검사를 지나 같은 180초 끊김 → 차례를 따라가며 봄
// ⑫ 고장 손잡이(요청 가로채기 hook)를 거둔 바로 다음 줄에서 누르지 않는다 — 그 고장이 만든 단추(다시 시도 등)를 누를 때는 고장을 「붙잡기」로 바꿔 두고 누른 뒤 푼다
//    까닭(B6 끝 H-6 반복 7/10): 고장(500)을 거두자 앱이 스스로 다시 붙어 띠가 「연결하는 중」으로 바뀌었고, 그 사이 Puppeteer가 찾은 「다시 시도」가 바뀌어 Node is detached
// ⑬ 쪽이 자리 잡은 뒤 누른다 — e2e는 page.goto 대신 browser.mjs visit(글꼴까지 받음)로 가고, 로그인 단추로 옮겨 간 뒤에는 누르기 전에 fontsReady,
//    모의 채널 쪽(연결 전에도 칸이 살아 있음)은 openMock(실시간 연결이 섬)으로만 연다
//    까닭(B8 H-9 반복 8/10): 가로채기를 켠 쪽은 Puppeteer가 캐시를 꺼 글꼴(font-display block)을 쪽마다 새로 받고, 받은 뒤 글이 다시 줄바꿈해 칸이 16px 밀린다.
//    모의 채널 쪽은 연결 띠가 사라지며 69px 올라간다. 누를 자리를 잰 뒤 그 사이에 밀리면 누름이 빗나가 요청이 나가지 않았다
// ⑭ 시험마다 새 브라우저 맥락 — e2e/browser.mjs openPage는 시험 안에서 연 쪽을 그 시험의 맥락에 두고(beforeEach) 시험이 끝나면 맥락째 닫는다(afterEach).
//    시험 파일 · 장면이 직접 만든 맥락(createBrowserContext)은 그 파일 안에서 닫는다(만든 수 ≤ ctx.close 수)
//    까닭(B9 CI 5e969b9 T-110 401): 기본 맥락 하나를 시험끼리 함께 쓰고 쪽을 닫지 않아, 앞 시험이 남긴 쪽의 위젯이 뒤 시험 도중 다시 붙다 401을 받고
//    맥락에 이어진 되찾기 쿠키로 뒤 시험의 방문자를 되찾아 그 토큰을 폐기했다(늦음 주입 — 남은 쪽의 다시 붙기를 붙잡았다 풂 — 옛 꼴 빨강 · 새 꼴 초록).
//    R-018(T-111이 앞 시험 대화를 이어 씀)도 같은 꼴
// ⑮ 재현 장면(scripts/repro/scenes)은 kit cleanup으로만 정리한다 — `await …close()` · `await …stop()`을 장면에 바로 쓰지 않는다.
//    e2e 시험마다 맥락 닫기(test/e2e/browser.mjs afterEach)도 같은 cleanup(test/helpers/cleanup.mjs)으로 — CDP 한도(180초)만 믿지 않음(C-037 꼴 36)
//    cleanup은 단계마다 한도를 두고 실패를 요약 한 줄로 남긴 채 다음으로(던지지 않음)
//    까닭(H-10 2차 R-106): 과부하에 정리의 ctx.close()가 CDP 시간 초과로 던져 이미 본 판정(사고가 남)이 버려졌다 — finally에서 던진 오류는 return을 덮는다
// ⑯ 같은 프로세스 앱(test/helpers/app.mjs)은 놀던 연결을 시험 길이보다 오래 쥐고(keepAliveTimeout ≥ 10초), 시험 파일은 반복문 안에서 DB에 줄마다 쓰지 않는다(.run — 도우미가 한 트랜잭션으로)
//    까닭(CI 692baa4 T-57 ECONNRESET): 1,000줄을 줄마다 커밋해 CI 디스크에서 6초 동안 이벤트 루프를 막자, 밀렸던 서버 keep-alive 타이머(5초 + 여유 1초)가
//    루프가 풀리는 순간 다음 요청이 다시 쓰는 연결을 닫았다(주입: 채우기 뒤 6.2초 막음 → 옛 꼴 빨강 · 새 꼴 초록)
// ⑰ 자식 프로세스에 줄 환경은 test/helpers/env.mjs cleanEnv로만 — 시험 · 도우미에 `...process.env` 펼치기 · `env: process.env`를 쓰지 않음(값 하나 읽기 process.env.PATH는 됨)
//    까닭(결함 원인 점검 C-037 꼴 38 · 데모 A R-363): verify:repeat가 쥔 자물쇠 표시(BROWSER_LOCK_HELD=1)를 시험이 띄운 실행기가 물려받아 자물쇠를 기다리지 않음
//    (주입: 그 값을 준 채 runner.test.mjs → 2건 빨강 · cleanEnv 뒤 초록)
// ⑱ 요청 · 응답 주소는 경로로 견준다(test/e2e/browser.mjs pathOf · requestIs) — `r.url() ===` · `.url().endsWith(` 같은 주소 통째 견줌을 요청(r · req · request) · 응답(res · response) · API 주소에 쓰지 않음
//    까닭(재현 기록 R-307): T-206이 인박스 스트림 주소에 `?agent=`를 더하자 `endsWith("/api/inbox/stream")`로 기다리던 위젯 T-110 · 재현 장면 delay가 30초 기다리다 끊김(CI 9ba5a50)
// ⑲ 단위 시험은 빌드가 만드는 git 밖 파일(테마 · 토큰 CSS · 가상 쇼핑몰 — .gitignore)을 읽지 않는다 — 원본(scripts/theme.mjs render 등)에서 메모리로 만든다
//    까닭(CI ec7a65d T-208 ENOENT): CI 게이트는 gate:fast(단위 시험) 뒤에 pnpm build를 돌린다 — 빌드해 둔 기계에서만 초록이었다
// ⑳ 목록 줄 · 대화 머리의 알약은 표지(data-status · data-needs · data-tag · data-label)로 고른다 — 알약 전부를 모아 차례 번호로 읽거나
//    「라벨이 아닌 것」(`.s-badge:not(…)`)을 상태 알약으로 여기지 않음
//    까닭(B12 e2e): 태그 알약이 알약 줄에 들어오자 `pills[1]`을 「확인 필요」로 본 T-93 · 라벨 아닌 알약을 상태로 본 T-88이 빨강
// 뒤 순서에서 더할 것: 「시각 · 날짜에 따라 바뀌는 수를 단언하지 않음」(데모 A R-310)
import assert from "node:assert/strict"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, it } from "node:test"
import { stripComments } from "../../scripts/copy-check.mjs"
import seedData from "../../src/server/seed-data.json" with { type: "json" }

const ROOT = join(import.meta.dirname, "../..")

/** @param {string} dir @returns {string[]} */
function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    if (f === "node_modules" || f.startsWith(".")) return []
    const p = join(dir, f)
    return statSync(p).isDirectory() ? walk(p) : /\.m?js$/.test(f) ? [p] : []
  })
}
/** @param {string[]} dirs */
const read = (dirs) =>
  dirs
    .flatMap((d) => walk(join(ROOT, d)))
    .filter((p) => p !== import.meta.filename)
    // 주석은 지우고 본다(주석 속 낱말로 잘못 걸리지 않게) — 원문(raw)은 까닭 주석을 예외로 읽는 검사(⑯)만
    .map((p) => {
      const raw = readFileSync(p, "utf8")
      return { file: relative(ROOT, p), src: stripComments(raw), raw }
    })

/** @typedef {{ file: string, src: string, raw?: string }} F */

/** ① @param {F[]} files */
export function portViolations(files) {
  /** @type {string[]} */
  const bad = []
  for (const { file, src } of files)
    for (const m of src.matchAll(
      /spawn\([^)]*src\/server\/main\.js|(?<!function )\bserveShop\(/g,
    )) {
      const before = src.slice(0, m.index)
      const checkAt = before.lastIndexOf("await assertPortFree(")
      if (checkAt < 0 || /** @type {number} */ (m.index) - checkAt > 600)
        bad.push(file)
    }
  return bad
}

/** ② @param {F[]} files */
export function testPortViolations(files) {
  /** @type {string[]} */
  const bad = []
  /** @type {Map<number, string>} */
  const seen = new Map()
  for (const { file, src } of files)
    // `port: 4320` 칸과 `const PORT = 4320` · `MOCK_PORT = 4338` 상수 둘 다(상수 꼴을 못 봐 서버 시험 · 화면 시험이 4331을 함께 쓴 것이 숨었음)
    for (const m of src.matchAll(
      /(?:\bport:\s*|\b[A-Z_]*PORT\s*=\s*)(\d{2,5})\b/g,
    )) {
      const p = Number(m[1])
      if (p < 4320 || p > 4349) bad.push(`${file}: 포트 ${p} 범위 밖`)
      const other = seen.get(p)
      if (other && other !== file)
        bad.push(`${file}: 포트 ${p} ${other}와 겹침`)
      seen.set(p, file)
    }
  return bad
}

/** ③ @param {F[]} files */
export function fixedWaitViolations(files) {
  const WAIT =
    /\bsetTimeout\s*\(|\bwaitForTimeout\s*\(|from\s+["']node:timers\/promises["']|\bsleep\s*\(/
  return files
    .filter(
      ({ file, src }) =>
        // until.mjs는 다시 보는 간격 · sleep-proxy.mjs는 잠듦 앞단이 흉내 내는 시계(무요청 타이머 · 깨어나는 붙잡기 — 읽기 전 기다림이 아님 · 결정 D-044 P3)
        !file.endsWith("helpers/until.mjs") &&
        // cleanup.mjs의 타이머는 정리 단계의 한도(넘으면 다음 단계로 — 읽기 전 기다림이 아님 · ⑮)
        !file.endsWith("helpers/cleanup.mjs") &&
        !file.endsWith("helpers/sleep-proxy.mjs") &&
        WAIT.test(src),
    )
    .map(({ file }) => file)
}

/** ④ @param {F[]} files */
export function browserViolations(files) {
  return files
    .filter(
      ({ file, src }) =>
        // 엔진 셋 점검(Playwright)은 그쪽 한 곳 scripts/browser-check/kit.mjs(결정 D-047)
        (!file.endsWith("e2e/browser.mjs") &&
          !file.endsWith("browser-check/kit.mjs") &&
          /\.newPage\s*\(|puppeteer\.launch\s*\(/.test(src)) ||
        // 띄우는 곳은 파이프로 붙음 — 띄운 node가 죽으면 Chrome도 끝남(고아 Chrome 없음 · 2026-12-26 잼)
        (file.endsWith("e2e/browser.mjs") &&
          /puppeteer\.launch\s*\(/.test(src) &&
          !/puppeteer\.launch\s*\(\{[^]*?\bpipe:\s*true\b[^]*?\}\s*\)/.test(
            src,
          )),
    )
    .map(({ file }) => file)
}

/** ⑰ 자식 프로세스 환경은 cleanEnv로만 @param {F[]} files */
export function envViolations(files) {
  return files
    .filter(
      ({ file, src }) =>
        (/^test\//.test(file) || file.endsWith(".test.mjs")) &&
        !file.endsWith("helpers/env.mjs") &&
        (/\.\.\.\s*process\.env\b/.test(src) ||
          /\benv\s*:\s*process\.env\b(?!\.)/.test(src)),
    )
    .map(({ file }) => file)
}

/** ⑲ 빌드 산출물(git 밖) — .gitignore에 있어야 하고 단위 시험이 읽지 않음 */
export const BUILT = [
  "src/public/theme.css",
  "src/public/tokens.css",
  ".shops/",
]
/** ⑲ 단위 시험이 빌드 산출물을 읽음 — 읽기 줄에 그 이름이 있으면 위반 @param {F[]} files */
export function builtReadViolations(files) {
  const names = BUILT.map((b) => b.replace(/\/$/, "").split("/").pop() ?? b)
  /** @type {string[]} */
  const bad = []
  for (const { file, src } of files)
    src.split("\n").forEach((l, i) => {
      if (
        /readFile(?:Sync)?\(|createReadStream\(/.test(l) &&
        names.some((n) => l.includes(`"${n}`) || l.includes(`/${n}`))
      )
        bad.push(`${file}:${i + 1}: 빌드 산출물을 읽음(원본에서 메모리로 만듦)`)
    })
  return bad
}

/** ⑱ 요청 · 응답 · API 주소를 통째로 견주지 않음 — 줄마다 @param {F[]} files @returns {string[]} 「파일:줄」 */
export function rawUrlViolations(files) {
  /** @type {string[]} */
  const out = []
  for (const { file, src } of files) {
    if (!/^(test\/e2e|scripts\/repro)\//.test(file)) continue
    if (file.endsWith("e2e/browser.mjs")) continue
    src.split("\n").forEach((line, i) => {
      const m = line.match(
        /\b(\w+)\.url\(\)\s*(?:===|!==|\.(?:endsWith|startsWith|includes)\()/,
      )
      if (!m) return
      if (/^(r|req|request|res|response)$/.test(m[1]) || line.includes("/api/"))
        out.push(`${file}:${i + 1}`)
    })
  }
  return out
}

/** ⑯ 같은 프로세스 앱의 keep-alive · 시험 파일 반복문 안 DB 쓰기 @param {F[]} files */
export function keepAliveViolations(files) {
  return files
    .filter(({ file, src: code, raw }) => {
      const src = raw ?? code
      if (file.endsWith("helpers/app.mjs")) {
        const m = src.match(/\bserver\.keepAliveTimeout\s*=\s*([\d_]+)/)
        return !m || Number(m[1].replaceAll("_", "")) < 10_000
      }
      if (!file.endsWith(".test.mjs")) return false
      // 반복문 바로 위 줄 주석에 까닭(「한 트랜잭션」 — 시드 · BEGIN 안 · 「커밋 없음」 — 실패해야 하는 쓰기)이 있으면 예외
      const LOOP = /\b(?:for|while)\s*\([^)]*\)\s*\{?\s*[^;{}]*?\.run\s*\(/g
      for (const m of src.matchAll(LOOP)) {
        const start = src.lastIndexOf("\n", m.index) + 1
        const prev = src.slice(src.lastIndexOf("\n", start - 2) + 1, start)
        if (!/^\s*\/\/.*(한 트랜잭션|커밋 없음)/.test(prev)) return true
      }
      return false
    })
    .map(({ file }) => file)
}

/** ⑮ 재현 장면은 kit cleanup으로만 정리 — 장면에 `await …close()` · `await …stop()`이 없고 cleanup을 부름. e2e 시험마다 맥락 닫기(browser.mjs afterEach)도 cleanup으로(C-037 꼴 36) @param {F[]} files */
export function sceneCleanupViolations(files) {
  return files
    .filter(({ file, src }) => {
      if (file.endsWith("e2e/browser.mjs"))
        return (
          !/\bafterEach\s*\([^]*?\bawait\s+cleanup\s*\(/.test(src) ||
          /\bawait\s+[\w$.?()[\]]*\.close\s*\(/.test(src)
        )
      return (
        /scripts\/repro\/scenes\/[^/]+\.mjs$/.test(file) &&
        (/\bawait\s+[\w$.?()[\]]*\.(close|stop)\s*\(/.test(src) ||
          !/\bawait\s+cleanup\s*\(\s*rec\b/.test(src))
      )
    })
    .map(({ file }) => file)
}

/** ⑭ 시험마다 새 맥락 — browser.mjs가 맥락을 만들고(beforeEach · createBrowserContext) 닫음(afterEach … close) · 기본 맥락에 바로 열지 않음 · 직접 만든 맥락은 그 파일에서 닫음 @param {F[]} files */
export function contextViolations(files) {
  return files
    .filter(({ file, src }) => {
      if (file.endsWith("e2e/browser.mjs"))
        return (
          !/\bbeforeEach\s*\(/.test(src) ||
          !/\bafterEach\s*\([^]*?\.close\s*\(/.test(src) ||
          !/createBrowserContext\s*\(/.test(src) ||
          /\bbrowser\.newPage\s*\(/.test(src)
        )
      const made = (src.match(/createBrowserContext\s*\(/g) ?? []).length
      const closed = (src.match(/\bctx\.close\s*\(/g) ?? []).length
      return made > closed
    })
    .map(({ file }) => file)
}

/** ⑤ @param {F[]} files */
export function axeViolations(files) {
  const OWN =
    /from\s+["']axe-core["']|\baxe\.source\b|\baxe\.run\s*\(|\b(const|let|var)\s+KNOWN\b/
  return files
    .filter(({ file, src }) => !file.endsWith("e2e/axe.mjs") && OWN.test(src))
    .map(({ file }) => file)
}

/** ⑥ @param {F[]} files */
export function loginSelectorViolations(files) {
  return files
    .filter(({ src }) => /form\[aria-label/.test(src))
    .map(({ file }) => file)
}

/**
 * ⑦ — HTTP 요청 · 응답(`req` · `res`)의 close는 프로세스 끝남이 아니라 흐름이 닫힘(브라우저가 끊음 — 잠듦 앞단)이라 뺀다
 * @param {F[]} files
 */
export function unboundedExitViolations(files) {
  const FLOW = new Set(["req", "res"])
  return files
    .filter(({ src }) =>
      [...src.matchAll(/(\w+)\s*\.(on|once)\(\s*["'](exit|close)["']/g)].some(
        (m) => !FLOW.has(m[1] ?? ""),
      ),
    )
    .map(({ file }) => file)
}

/** ⑧ @param {F[]} files */
export function launcherClickViolations(files) {
  const CLICK = /\.click\(\s*["']\.a-launch["']/
  /** @type {string[]} */
  const bad = []
  for (const { file, src } of files) {
    if (CLICK.test(src))
      bad.push(`${file}: 여는 단추를 바로 누름(pressLauncher를 씀)`)
    const m = src.match(
      /async function pressLauncher\([^)]*\)\s*\{([\s\S]*?)\n\}/,
    )
    if (!m) continue
    const at = (/** @type {string} */ k) => m[1].indexOf(k)
    const click = at("mouse.click(")
    if (
      click < 0 ||
      at("await settled(") < 0 ||
      at("await settled(") > click ||
      at("__over") < 0 ||
      at("__over") > click
    )
      bad.push(`${file}: pressLauncher가 크기 맞춤 · 입력 경로 확인 전에 누름`)
  }
  return bad
}

/**
 * ⑨ 여는 괄호 뒤부터 짝이 맞는 닫는 괄호까지
 * @param {string} src @param {number} open 여는 괄호 자리
 */
function callBody(src, open) {
  let depth = 0
  for (let i = open; i < src.length; i++) {
    if (src[i] === "(") depth++
    else if (src[i] === ")" && --depth === 0) return src.slice(open + 1, i)
  }
  return src.slice(open + 1)
}

/** ⑨ @param {F[]} files */
export function ownEventViolations(files) {
  const OWN = /body|conversationId|"snapshot"|mark\b|\.id\b/
  /** @type {string[]} */
  const bad = []
  for (const { file, src } of files) {
    for (const m of src.matchAll(/\.events\.filter\(/g)) {
      const body = callBody(
        src,
        /** @type {number} */ (m.index) + m[0].length - 1,
      )
      if (!OWN.test(body))
        bad.push(
          `${file}: 받은 이벤트를 표지 없이 거름 — ${body.trim().slice(0, 60)}`,
        )
    }
    for (const m of src.matchAll(/assert\.\w+\(/g)) {
      const args = callBody(
        src,
        /** @type {number} */ (m.index) + m[0].length - 1,
      )
      const counted =
        /\.events\.length/.test(args) ||
        /count\(.*?["'](event|webhook_event|webhook_review|mock_outbox)["']\)/.test(
          args,
        )
      // 0 · 앞 값(변경 0)과 견주는 것만 됨 — 「하나도 없음」 · 「바뀌지 않음」은 남의 것이 섞여도 같은 뜻
      const zero = /,\s*(0|[\w.()]*before[\w.()]*)\s*(,|$)/.test(args.trim())
      if (counted && !zero)
        bad.push(
          `${file}: 받은 이벤트 · 이벤트 표를 그대로 셈 — ${args.trim().slice(0, 60)}`,
        )
    }
  }
  return bad
}

/** ⑩ 시드 줄 고르기 — 시험 파일이 SQL `LIMIT 1`로 줄 하나를 직접 고르지 않음. ID는 뜰 때마다 무작위라 `ORDER BY id` · 순서 없는 `LIMIT 1`은 실행마다 다른 줄을 고르고, 그 줄의 상태에 기댄 단언은 돌릴 때마다 결과가 바뀐다(T-75가 CI에서 약 25%로 실패한 꼴). 줄은 도우미 `conversationOf(db, 고객사, 조건)` 하나로 — 시드의 마지막 메시지 시각 순이라 늘 같은 줄 · 기대는 상태는 조건에 적음 @param {F[]} files */
export function seedPickViolations(files) {
  /** @type {string[]} */
  const bad = []
  for (const { file, src } of files) {
    if (file.startsWith("test/helpers/")) continue
    for (const m of src.matchAll(/["'`][^"'`]*\bLIMIT\s+1\b[^"'`]*["'`]/gi))
      bad.push(
        `${file}: 시드 줄을 SQL로 직접 고름(conversationOf를 씀) — ${m[0].slice(0, 60)}`,
      )
  }
  return bad
}

/**
 * 누르기 · 키 입력을 하는 함수 이름 — 시험 파일 · 도우미의 함수 가운데 몸에 click · type · keyboard가 있거나 그런 함수를 부르는 것(차례로 넓힘)
 * @param {F[]} files
 */
export function clickingFns(files) {
  /** @type {Map<string, string>} */
  const bodies = new Map()
  for (const { src } of files)
    for (const m of src.matchAll(
      /\n( *)(?:export )?(?:async )?function (\w+)\(([\s\S]*?)\n\1\}/g,
    ))
      bodies.set(m[2], (bodies.get(m[2]) ?? "") + m[3])
  const names = new Set(
    [...bodies]
      .filter(([, b]) => /\.(?:click|type)\(|\.keyboard\./.test(b))
      .map(([n]) => n),
  )
  for (let grew = true; grew;) {
    grew = false
    for (const [n, b] of bodies)
      if (!names.has(n) && [...names].some((x) => b.includes(`${x}(`))) {
        names.add(n)
        grew = true
      }
  }
  return names
}

/**
 * ⑪ 뒤 탭 누르기 — 시험(it) 하나에서 열린 쪽이 둘 이상인 채로 맨 앞이 아닌 쪽을 누르거나 키 입력을 하면(누르는 함수에 넘기는 것 포함) 위반.
 *   맨 앞 = 마지막에 연 쪽(newPage · openPage가 새 쪽을 앞으로) 또는 마지막에 bringToFront한 쪽. `const ip = inbox.page` 같은 별명을 따라감
 *   (B11 T-131: 다른 탭을 먼저 열고 앞 쪽에서 로그인 — bringToFront는 시험 뒤쪽에 있어 「있기만 보는」 옛 검사를 지났고 Runtime.callFunctionOn 180초 끊김)
 * @param {F[]} files
 */
export function backTabViolations(files) {
  const fns = clickingFns(files)
  const call = [...fns].join("|") || "(?!)"
  const token = new RegExp(
    [
      /(?:\{\s*page(?:\s*:\s*(?<dPage>\w+))?[^}]*\}|(?<oPage>\w+))\s*=\s*await (?:newPage|openPage)\(/
        .source,
      /(?:const|let) (?<alias>\w+) = (?<of>\w+)(?:\.page)?\s*\n/.source,
      /(?<front>\w+)(?:\??\.page)?\.bringToFront\(\)/.source,
      /(?<shut>\w+)(?:\??\.page)?\.close\(\)/.source,
      /(?<act>\w+)(?:\??\.page)?\.(?:click|type|keyboard)\b/.source,
      `\\b(?:${call})\\((?<arg>\\w+)`,
    ].join("|"),
    "g",
  )
  /** @type {string[]} */
  const bad = []
  for (const { file, src } of files) {
    for (const block of src.split(/\n\s*it\(/).slice(1)) {
      /** @type {Map<string, string>} */
      const alias = new Map()
      /** @param {string} n */
      const root = (n) => alias.get(n) ?? n
      const open = new Set()
      /** @type {string | null} */
      let front = null
      for (const m of block.matchAll(token)) {
        const g = m.groups ?? {}
        const opened = g.dPage ? g.dPage : m[0].includes("{") ? "page" : g.oPage
        if (opened) {
          open.add(root(opened))
          front = root(opened)
        } else if (g.alias) {
          if (open.has(root(g.of))) alias.set(g.alias, root(g.of))
        } else if (g.front) front = root(g.front)
        else if (g.shut) open.delete(root(g.shut))
        else {
          const who = root(g.act ?? g.arg)
          if (open.size >= 2 && open.has(who) && who !== front)
            bad.push(
              `${file}: 쪽 둘 이상을 연 채로 맨 앞이 아닌 쪽(${who})을 누름(누를 쪽을 먼저 bringToFront) — ${block.slice(0, 40).replace(/\s+/g, " ")}`,
            )
        }
      }
    }
  }
  return bad
}

/**
 * ⑪ 뒤 탭 누르기 — 시험 밖(배포 확인 흐름 · 재현 장면)은 함수 하나에서 쪽을 둘 이상 열면(도우미 inboxPage · shopWidget · agentPage 포함) 누르기 · 키 입력 앞에 bringToFront
 *   (2026-12-26 로컬 배포 확인: 인박스 쪽을 연 뒤 위젯 쪽을 열고 인박스를 누르자 뒤 탭이라 rAF가 돌지 않아 Runtime.callFunctionOn 180초 끊김)
 * @param {F[]} files
 */
export function backTabFnViolations(files) {
  /** @type {string[]} */
  const bad = []
  for (const { file, src } of files) {
    for (const block of src
      .split(/\n(?:export )?(?:async )?function /)
      .slice(1)) {
      const opens = [
        ...block.matchAll(
          /await (?:newPage|openPage|shopWidget|inboxPage|agentPage)\(/g,
        ),
      ].length
      const acts = /\b(?:page|f)\.(?:click|type)\(|\.keyboard\./.test(block)
      if (opens >= 2 && acts && !block.includes(".bringToFront()"))
        bad.push(
          `${file}: 쪽 둘 이상을 연 함수에서 누름(누를 쪽을 bringToFront) — ${block.slice(0, 40).replace(/\s+/g, " ")}`,
        )
    }
  }
  return bad
}

/** ⑫ 고장을 거둔 바로 다음 줄에서 누름 — `hook = null` 다음 줄이 click이면 위반 @param {F[]} files */
export function liftThenClickViolations(files) {
  /** @type {string[]} */
  const bad = []
  for (const { file, src } of files) {
    const lines = src.split("\n")
    lines.forEach((l, i) => {
      if (!/\bhook = null\b/.test(l)) return
      const next = lines.slice(i + 1).find((x) => x.trim()) ?? ""
      if (/\.click\(/.test(next))
        bad.push(
          `${file}:${i + 1}: 고장을 거둔 바로 다음에 누름(붙잡기로 바꾸고 누른 뒤 풂)`,
        )
    })
  }
  return bad
}

/** ⑬ 자리 잡은 뒤 누름 — e2e의 page.goto(visit로) · 로그인 단추로 옮긴 뒤 fontsReady 없이 누름 · 모의 채널 쪽을 openMock 밖에서 엶 @param {F[]} files */
export function settleViolations(files) {
  /** @type {string[]} */
  const bad = []
  for (const { file, src } of files) {
    if (!/^test\/e2e\//.test(file) || file.endsWith("browser.mjs")) continue
    const lines = src.split("\n")
    lines.forEach((l, i) => {
      if (/\.goto\(/.test(l))
        bad.push(
          `${file}:${i + 1}: page.goto를 바로 씀(browser.mjs visit로 — 글꼴까지 받음)`,
        )
      if (/\.click\([`'"]button\[data-account/.test(l)) {
        const rest = lines.slice(i + 1)
        const act = rest.findIndex((x) =>
          /\.click\(|\.keyboard\.|\.focus\(/.test(x),
        )
        const ready = rest.findIndex((x) => /\bfontsReady\(/.test(x))
        if (act >= 0 && (ready < 0 || ready > act))
          bad.push(
            `${file}:${i + 1}: 로그인 단추로 옮긴 뒤 fontsReady 없이 누름`,
          )
      }
    })
    const open = src.indexOf("async function openMock(")
    const end = open < 0 ? -1 : src.indexOf("\n}", open)
    let at = src.indexOf("/inbox/mock-channel`")
    while (at >= 0) {
      const line = src.slice(
        src.lastIndexOf("\n", at) + 1,
        src.indexOf("\n", at),
      )
      if (/\bvisit\(/.test(line) && !(open >= 0 && at > open && at < end))
        bad.push(`${file}: 모의 채널 쪽을 openMock 밖에서 엶`)
      at = src.indexOf("/inbox/mock-channel`", at + 1)
    }
  }
  return bad
}

/** ⑳ 알약을 표지 없이 고름 — 알약 줄 · 목록 줄 · 대화 머리 범위의 `.s-badge` 뒤에 `[data-`가 없거나 `.s-badge:not(` @param {F[]} files @returns {string[]} 「파일:줄」 */
export function pillViolations(files) {
  /** @type {string[]} */
  const out = []
  for (const { file, src } of files) {
    if (!/^(test\/e2e|scripts\/repro)\//.test(file)) continue
    src.split("\n").forEach((line, i) => {
      if (
        /\.s-badge:not\(/.test(line) ||
        (/a-pills|s-item|a-head/.test(line) &&
          /\.s-badge(?!\[data-)/.test(line))
      )
        out.push(`${file}:${i + 1}`)
    })
  }
  return out
}

describe("시험 위생", () => {
  const all = read(["test", "scripts"])
  const tests = read(["test"])

  it("① 서버를 띄우는 곳은 먼저 포트가 비었는지 확인", () => {
    assert.ok(all.some((f) => /spawn\([^)]*src\/server\/main\.js/.test(f.src)))
    assert.deepEqual(portViolations(all), [])
  })
  it("② 시험 포트는 4320-4349 · 파일 사이 겹치지 않음", () => {
    assert.ok(tests.some((f) => /\bport:\s*43\d\d\b/.test(f.src)))
    assert.deepEqual(testPortViolations(tests), [])
  })
  it("③ 고정 시간 기다림 없음(until 하나)", () => {
    assert.deepEqual(fixedWaitViolations(tests), [])
  })
  it("④ Chrome 띄우기 · 새 쪽은 e2e/browser.mjs 한 곳 · 파이프로 붙음", () => {
    assert.deepEqual(browserViolations(all), [])
  })
  it("⑰ 자식 프로세스 환경은 cleanEnv로만", () => {
    assert.ok(all.some((f) => f.file.endsWith("helpers/env.mjs")))
    assert.deepEqual(envViolations(all), [])
  })
  it("⑲ 단위 시험은 빌드 산출물(git 밖)을 읽지 않음", () => {
    const ignore = readFileSync(join(ROOT, ".gitignore"), "utf8").split("\n")
    for (const b of BUILT)
      assert.ok(ignore.includes(b), `.gitignore에 ${b}가 없음 — 목록이 낡음`)
    assert.deepEqual(builtReadViolations(read(["test/unit"])), [])
    assert.deepEqual(
      builtReadViolations([
        {
          file: "old.mjs",
          src: 'readFileSync(join(PUBLIC, "tokens.css"), "utf8")',
        },
        {
          file: "shop.mjs",
          src: 'await readFile(join(ROOT, ".shops/a/index.html"))',
        },
        {
          file: "src.mjs",
          src: 'readFileSync(join(PUBLIC, "ui/parts.css"), "utf8")',
        },
      ]).map((v) => v.split(":")[0]),
      ["old.mjs", "shop.mjs"],
    )
  })

  it("⑱ 요청 · 응답 주소는 경로로 견줌(pathOf · requestIs)", () => {
    assert.deepEqual(rawUrlViolations(all), [])
    const F = "test/e2e/x.test.mjs"
    // 막을 꼴 — 옛 위젯 T-110 · 장면 delay · disconnect
    for (const bad of [
      '  r.url().endsWith("/api/inbox/stream"),',
      "      if (r.url() === stream && mode) {",
      "  if (!req.url().startsWith(`${SERVER}/w/`)) return",
      '  page.url().includes("/api/session")',
    ])
      assert.equal(rawUrlViolations([{ file: F, src: bad }]).length, 1, bad)
    // 허용 꼴 — 경로로 견줌 · 프레임 주소 · 쪽 주소의 경로
    for (const ok of [
      '  pathOf(r.url()) === "/api/inbox/stream",',
      "  shop.frames().find((x) => x.url() === src)",
      '  new URL(page.url()).pathname === "/login"',
      '  (await browser.pages()).filter((p) => p.url().includes("evil.test"))',
    ])
      assert.deepEqual(rawUrlViolations([{ file: F, src: ok }]), [], ok)
    // 시험 밖(앱 · 서버 시험)은 보지 않음
    assert.deepEqual(
      rawUrlViolations([
        { file: "test/server/x.test.mjs", src: "r.url() === x" },
      ]),
      [],
    )
  })
  it("⑳ 목록 줄 · 대화 머리 알약은 표지로 고름(차례 · 「라벨이 아닌 것」 아님)", () => {
    assert.deepEqual(pillViolations(all), [])
    const F = "test/e2e/x.test.mjs"
    // 막을 꼴 — 옛 T-93 · T-88
    for (const bad of [
      "  const pills = await page.$$eval(`${row} .a-pills .s-badge`, (bs) =>",
      "    page.$$eval(`${scope} .s-badge:not([data-label])`, (bs) =>",
      '  await page.$eval(".a-head .s-badge", (e) => e.textContent)',
      '  await shown(page, `a.s-item[data-id="${id}"] .s-badge`)',
    ])
      assert.equal(pillViolations([{ file: F, src: bad }]).length, 1, bad)
    // 허용 꼴 — 표지로 고름 · 알약 줄 밖(결과 칸의 알약 하나)
    for (const ok of [
      "  `${row} .a-pills .s-badge[data-status] + .s-badge[data-needs]`,",
      "  await shown(page, '.a-head .s-badge[data-tag=\"refund\"]')",
      "const resultBadge = (page) => textOf(page, `${RESULT} .s-kv .s-badge`)",
    ])
      assert.deepEqual(pillViolations([{ file: F, src: ok }]), [], ok)
    // 시험 밖은 보지 않음
    assert.deepEqual(
      pillViolations([
        { file: "src/public/app/inbox.js", src: ".a-pills .s-badge" },
      ]),
      [],
    )
  })
  it("⑯ 같은 프로세스 앱은 놀던 연결을 오래 쥠 · 시험은 반복문 안에서 줄마다 DB에 쓰지 않음", () => {
    assert.ok(all.some((f) => f.file.endsWith("helpers/app.mjs")))
    assert.deepEqual(keepAliveViolations(all), [])
  })
  it("⑮ 재현 장면 · e2e 맥락 닫기는 cleanup으로만 정리", () => {
    assert.ok(all.some((f) => /scripts\/repro\/scenes\//.test(f.file)))
    const browser = all.find((f) => f.file.endsWith("e2e/browser.mjs"))
    assert.ok(browser)
    assert.deepEqual(sceneCleanupViolations(all), [])
    // 위반 주입 — 옛 꼴(맥락마다 맨 await close)로 되돌리면 빨강
    const old = browser.src.replace(
      /await cleanup\([^]*?\n {2}\)\n/,
      "for (const ctx of s?.values() ?? []) await ctx.close().catch(() => {})\n",
    )
    assert.ok(old !== browser.src, "주입할 자리가 있음")
    assert.deepEqual(sceneCleanupViolations([{ ...browser, src: old }]), [
      browser.file,
    ])
  })
  it("⑭ 시험마다 새 브라우저 맥락 · 직접 만든 맥락은 닫음", () => {
    assert.ok(all.some((f) => f.file.endsWith("e2e/browser.mjs")))
    assert.deepEqual(contextViolations(all), [])
  })
  it("⑤ axe는 e2e/axe.mjs 한 곳", () => {
    assert.deepEqual(axeViolations(all), [])
  })
  it("⑥ 로그인 단추를 글로 고르지 않음", () => {
    assert.deepEqual(loginSelectorViolations(all), [])
  })

  it("⑦ 프로세스 끝남은 한도 안에서 기다림(exitOf)", () => {
    assert.deepEqual(unboundedExitViolations(tests), [])
  })

  it("⑧ 위젯 여는 단추는 크기가 맞춰진 뒤 도우미에서만 누름", () => {
    assert.ok(tests.some((f) => f.src.includes("async function openWidget(")))
    assert.deepEqual(launcherClickViolations(tests), [])
  })

  it("⑨ 시험은 자기가 남긴 이벤트만 셈", () => {
    assert.ok(tests.some((f) => f.src.includes(".events.filter(")))
    assert.deepEqual(ownEventViolations(tests), [])
  })

  it("⑪ 쪽을 둘 이상 연 채로 누르면 누를 쪽을 앞으로(bringToFront)", () => {
    assert.ok(tests.some((f) => f.src.includes(".bringToFront()")))
    assert.deepEqual(backTabViolations(tests), [])
    const flows = read(["scripts/deploy", "scripts/repro"])
    assert.ok(flows.some((f) => f.src.includes("await shopWidget(")))
    assert.deepEqual(backTabFnViolations(flows), [])
  })

  it("⑫ 고장을 거둔 바로 다음에 그 고장의 단추를 누르지 않음", () => {
    assert.deepEqual(liftThenClickViolations(tests), [])
  })

  it("⑬ 쪽이 자리 잡은 뒤 누름(visit · fontsReady · openMock)", () => {
    assert.ok(tests.some((f) => f.src.includes("async function openMock(")))
    assert.deepEqual(settleViolations(tests), [])
  })

  it("⑩ 시드 줄은 conversationOf로만 고름 · 고르는 순서가 늘 같음", () => {
    assert.deepEqual(seedPickViolations(tests), [])
    // conversationOf는 마지막 메시지 시각 순 — 고객사 안에서 겹치지 않아야 늘 같은 줄
    for (const [tenant, list] of Object.entries(seedData.conversations)) {
      const last = list.map((c) => Math.min(...c.messages.map((m) => m.ago)))
      assert.equal(
        new Set(last).size,
        last.length,
        `${tenant}: 마지막 메시지 시각이 겹침`,
      )
    }
  })

  it("검사가 위반을 잡음(견본)", () => {
    assert.deepEqual(
      liftThenClickViolations([
        {
          file: "lift.mjs",
          src: '      net.hook = null\n      await page.click(".w-top .s-btn")',
        },
        {
          file: "held.mjs",
          src: '      hold()\n      await page.click(".w-top .s-btn")\n      await release()',
        },
        {
          file: "later.mjs",
          src: '      net.hook = null\n      await phase(page, null)\n      await page.click("a")',
        },
      ]).map((v) => v.split(":")[0]),
      ["lift.mjs"],
    )
    assert.deepEqual(
      backTabViolations([
        {
          file: "back.mjs",
          src: '\n  it("둘", async () => {\n    const a = await newPage()\n    const b = await newPage()\n    await a.page.click("x")\n  })',
        },
        {
          file: "front.mjs",
          src: '\n  it("둘", async () => {\n    const a = await newPage()\n    const b = await newPage()\n    await a.page.bringToFront()\n    await a.page.click("x")\n  })',
        },
        {
          file: "closed.mjs",
          src: '\n  it("차례", async () => {\n    const { page } = await newPage()\n    await page.close()\n    const again = await newPage()\n    await again.click("x")\n  })',
        },
        {
          file: "read.mjs",
          src: '\n  it("읽기", async () => {\n    const a = await newPage()\n    const b = await newPage()\n    await b.evaluate(() => 1)\n  })',
        },
        {
          file: "order.mjs",
          src: '\nasync function login(page) {\n  await page.click("x")\n}\n  it("차례가 틀림", async () => {\n    const { page } = await newPage()\n    const other = await openPage(browser)\n    await login(page)\n    await page.bringToFront()\n  })',
        },
        {
          file: "latest.mjs",
          src: '\n  it("마지막에 연 쪽", async () => {\n    const a = await newPage()\n    const b = await newPage()\n    await b.page.click("x")\n  })',
        },
        {
          file: "alias.mjs",
          src: '\n  it("별명", async () => {\n    const shop = await newPage()\n    inbox = await newPage()\n    const ip = inbox.page\n    await shop.page.bringToFront()\n    await ip.click("x")\n  })',
        },
      ]).map((v) => v.split(":")[0]),
      ["back.mjs", "order.mjs", "alias.mjs"],
    )
    assert.deepEqual(
      backTabFnViolations([
        {
          file: "flow.mjs",
          src: '\nexport async function flow() {\n  const inbox = await inboxPage(ctx)\n  const w = await shopWidget(ctx)\n  await inbox.page.click("x")\n}',
        },
        {
          file: "fronted.mjs",
          src: '\nexport async function flow() {\n  const inbox = await inboxPage(ctx)\n  const w = await shopWidget(ctx)\n  await inbox.page.bringToFront()\n  await inbox.page.click("x")\n}',
        },
        {
          file: "one.mjs",
          src: '\nasync function one() {\n  const page = await openPage(ctx)\n  await page.click("x")\n}\nasync function two() {\n  const w = await shopWidget(ctx)\n  await w.count("y")\n}',
        },
      ]).map((v) => v.split(":")[0]),
      ["flow.mjs"],
    )
    assert.deepEqual(
      seedPickViolations([
        {
          file: "test/helpers/app.mjs",
          src: '"SELECT * FROM conversation ORDER BY last_message_at DESC LIMIT 1"',
        },
        {
          file: "test/server/ok.mjs",
          src: 'conversationOf(app.db(), "a", "status <> \'done\'")',
        },
        {
          file: "test/server/byid.mjs",
          src: '"SELECT id FROM conversation WHERE tenant_id = ? ORDER BY id LIMIT 1"',
        },
        {
          file: "test/server/any.mjs",
          src: "`SELECT id FROM conversation LIMIT 1`",
        },
      ]).map((v) => v.split(":")[0]),
      ["test/server/byid.mjs", "test/server/any.mjs"],
    )
    assert.deepEqual(
      settleViolations([
        {
          file: "test/e2e/raw.test.mjs",
          src: "  await page.goto(`${s.url}/inbox`)",
        },
        {
          file: "test/e2e/browser.mjs",
          src: "  const res = await page.goto(url, o)",
        },
        {
          file: "test/e2e/login.test.mjs",
          src: '  await page.click(`button[data-account="a"]`)\n  await shown(page, "a.s-item")\n  await page.click("#a-tab-all")',
        },
        {
          file: "test/e2e/ready.test.mjs",
          src: '  await page.click(`button[data-account="a"]`)\n  await shown(page, "a.s-item")\n  await fontsReady(page)\n  await page.click("#a-tab-all")',
        },
        {
          file: "test/e2e/mock.test.mjs",
          src: 'async function openMock(page) {\n  await visit(page, `${s.url}/inbox/mock-channel`)\n}\n  it("x", async () => {\n    await visit(page, `${s.url}/inbox/mock-channel`)\n  })',
        },
        { file: "scripts/shots.mjs", src: "  await page.goto(url)" },
      ]).map((v) => v.split(":")[0]),
      [
        "test/e2e/raw.test.mjs",
        "test/e2e/login.test.mjs",
        "test/e2e/mock.test.mjs",
      ],
    )
    assert.deepEqual(
      ownEventViolations([
        {
          file: "ok.mjs",
          src: 's.events.filter((e) => e.data.message.body === mark)\nassert.equal(s.events.length, 0)\nassert.equal(count(d, "event"), 0)\ns.events.filter((e) => e.type === "snapshot")',
        },
        {
          file: "type.mjs",
          src: 's.events.filter((e) => e.type === "message.created").length',
        },
        { file: "len.mjs", src: "assert.equal(s.events.length, 3)" },
        {
          file: "table.mjs",
          src: 'assert.equal(count(app.db(), "event"), before + 1)',
        },
        {
          file: "hook.mjs",
          src: "assert.equal(count(app.db(), \"webhook_event\"), 13)\nassert.equal(count(app.db(), `webhook_event WHERE event_id = '${id}'`), 1)",
        },
      ]),
      [
        'type.mjs: 받은 이벤트를 표지 없이 거름 — (e) => e.type === "message.created"',
        "len.mjs: 받은 이벤트 · 이벤트 표를 그대로 셈 — s.events.length, 3",
        'table.mjs: 받은 이벤트 · 이벤트 표를 그대로 셈 — count(app.db(), "event"), before + 1',
        'hook.mjs: 받은 이벤트 · 이벤트 표를 그대로 셈 — count(app.db(), "webhook_event"), 13',
      ],
    )
    assert.deepEqual(
      launcherClickViolations([
        {
          file: "ok.mjs",
          src: "async function pressLauncher(f) {\n  await settled(f)\n  w.__over = false\n  await page.mouse.click(x, y)\n}",
        },
        {
          file: "early.mjs",
          src: "async function pressLauncher(f) {\n  await page.mouse.click(x, y)\n  await settled(f)\n  w.__over = false\n}",
        },
        { file: "loose.mjs", src: "await f.click('.a-launch')" },
      ]),
      [
        "early.mjs: pressLauncher가 크기 맞춤 · 입력 경로 확인 전에 누름",
        "loose.mjs: 여는 단추를 바로 누름(pressLauncher를 씀)",
      ],
    )
    assert.deepEqual(
      portViolations([
        {
          file: "bad.mjs",
          src: 'spawn(process.execPath, ["src/server/main.js"])',
        },
        {
          file: "ok.mjs",
          src: 'await assertPortFree(port)\nconst p = spawn(process.execPath, ["src/server/main.js"])',
        },
        { file: "shop-bad.mjs", src: "await serveShop({ dir, port, server })" },
        {
          file: "shop-ok.mjs",
          src: "await assertPortFree(port)\nawait serveShop({ dir, port, server })",
        },
        { file: "shop-def.mjs", src: "export function serveShop({ dir }) {}" },
      ]),
      ["bad.mjs", "shop-bad.mjs"],
    )
    assert.deepEqual(
      testPortViolations([
        { file: "a.test.mjs", src: "startServer({ port: 4320 })" },
        { file: "b.test.mjs", src: "startServer({ port: 4320 })" },
        { file: "c.test.mjs", src: "startServer({ port: 3000 })" },
        { file: "d.test.mjs", src: "const PORT = 4320" },
        { file: "e.test.mjs", src: "const MOCK_PORT = 4320" },
      ]),
      [
        "b.test.mjs: 포트 4320 a.test.mjs와 겹침",
        "c.test.mjs: 포트 3000 범위 밖",
        "d.test.mjs: 포트 4320 b.test.mjs와 겹침",
        "e.test.mjs: 포트 4320 d.test.mjs와 겹침",
      ],
    )
    assert.deepEqual(
      fixedWaitViolations([
        {
          file: "a.test.mjs",
          src: "await new Promise((r) => setTimeout(r, 500))",
        },
        {
          file: "b.test.mjs",
          src: 'import { setTimeout } from "node:timers/promises"',
        },
        { file: "c.test.mjs", src: "await page.waitForTimeout(300)" },
        { file: "test/helpers/until.mjs", src: "setTimeout(r, everyMs)" },
        { file: "ok.test.mjs", src: "await until(() => ready)" },
      ]),
      ["a.test.mjs", "b.test.mjs", "c.test.mjs"],
    )
    assert.deepEqual(
      browserViolations([
        { file: "a.test.mjs", src: "const p = await browser.newPage()" },
        { file: "b.test.mjs", src: "await puppeteer.launch()" },
        { file: "test/e2e/browser.mjs", src: "browser.newPage()" },
        {
          file: "x/test/e2e/browser.mjs",
          src: "return puppeteer.launch({ timeout: 30_000 })",
        },
        {
          file: "ok/test/e2e/browser.mjs",
          src: "return puppeteer.launch({ timeout: 30_000, pipe: true })",
        },
      ]),
      ["a.test.mjs", "b.test.mjs", "x/test/e2e/browser.mjs"],
    )
    assert.deepEqual(
      envViolations([
        {
          file: "a.test.mjs",
          src: "spawnSync('bash', [], { env: { ...process.env, X: '1' } })",
        },
        {
          file: "test/helpers/b.mjs",
          src: "const inherited = { ... process.env }",
        },
        { file: "c.test.mjs", src: "spawn('node', [], { env: process.env })" },
        {
          file: "ok.test.mjs",
          src: "env: cleanEnv({ PATH: `${bin}:${process.env.PATH}` })",
        },
        {
          file: "ok2.test.mjs",
          src: "spawn('git', [], { env: process.env.CI ? a : b })",
        },
        {
          file: "test/helpers/env.mjs",
          src: "for (const k of Object.entries(process.env)) {} const e = { ...process.env }",
        },
        {
          file: "scripts/x.mjs",
          src: "spawn('node', [], { env: { ...process.env } })",
        },
      ]),
      ["a.test.mjs", "test/helpers/b.mjs", "c.test.mjs"],
    )
    assert.deepEqual(
      keepAliveViolations([
        { file: "test/helpers/app.mjs", src: "await listen()" },
        {
          file: "x/test/helpers/app.mjs",
          src: "server.keepAliveTimeout = 5000",
        },
        {
          file: "ok/test/helpers/app.mjs",
          src: "server.keepAliveTimeout = 30_000",
        },
        {
          file: "a.test.mjs",
          src: "for (let i = 0; i < 1000; i++)\n  insert.run(i)",
        },
        {
          file: "b.test.mjs",
          src: "for (const r of rows) {\n  db.prepare(q).run(r)\n}",
        },
        {
          file: "ok.test.mjs",
          src: "fillConversations(db, 'a')\nfor (const x of xs) assert.ok(x)",
        },
        {
          file: "ok2.test.mjs",
          src: "seed: async (db) => {\n  // 시드 안 — 한 트랜잭션\n  for (let i = 0; i < 120; i++) put.run(i)\n}",
        },
        {
          file: "c.test.mjs",
          src: "// 시드 안 — 한 트랜잭션\nfor (let i = 0; i < 9; i++) put.run(i)\n\nfor (let i = 0; i < 1000; i++) insert.run(i)",
        },
        { file: "test/helpers/app.mjs.bak", src: "for (;;) insert.run(1)" },
      ]),
      [
        "test/helpers/app.mjs",
        "x/test/helpers/app.mjs",
        "a.test.mjs",
        "b.test.mjs",
        "c.test.mjs",
      ],
    )
    assert.deepEqual(
      sceneCleanupViolations([
        {
          file: "scripts/repro/scenes/a.mjs",
          src: "try { return { incident } } finally { await browser?.close()\nawait sc.stop() }",
        },
        {
          file: "scripts/repro/scenes/b.mjs",
          src: 'await cut.ctx.close()\nfinally { await cleanup(rec, [["서버", () => sc.stop()]]) }',
        },
        {
          file: "scripts/repro/scenes/c.mjs",
          src: "finally { rmSync(dir) }",
        },
        {
          file: "scripts/repro/scenes/ok.mjs",
          src: 'finally { await cleanup(rec, [["Chrome", () => browser?.close()], ["서버", () => sc.stop()]]) }',
        },
        { file: "scripts/repro/kit.mjs", src: "await ib.close()" },
      ]),
      [
        "scripts/repro/scenes/a.mjs",
        "scripts/repro/scenes/b.mjs",
        "scripts/repro/scenes/c.mjs",
      ],
    )
    assert.deepEqual(
      contextViolations([
        {
          file: "test/e2e/browser.mjs",
          src: "export async function openPage(browser) { return browser.newPage() }",
        },
        {
          file: "x/test/e2e/browser.mjs",
          src: "beforeEach(() => {})\nconst c = await b.createBrowserContext()\nreturn c.newPage()",
        },
        {
          file: "ok/test/e2e/browser.mjs",
          src: "beforeEach(() => {})\nafterEach(async () => { await ctx.close() })\nawait b.createBrowserContext()\nawait ctx.newPage()",
        },
        {
          file: "a.test.mjs",
          src: "const ctx = await browser.createBrowserContext()\nawait ctx.newPage()",
        },
        {
          file: "ok.test.mjs",
          src: "const ctx = await browser.createBrowserContext()\ntry {} finally { await ctx.close() }",
        },
      ]),
      ["test/e2e/browser.mjs", "x/test/e2e/browser.mjs", "a.test.mjs"],
    )
    assert.deepEqual(
      axeViolations([
        { file: "a.test.mjs", src: 'import axe from "axe-core"' },
        { file: "b.test.mjs", src: "const KNOWN = []" },
        { file: "test/e2e/axe.mjs", src: 'import axe from "axe-core"' },
      ]),
      ["a.test.mjs", "b.test.mjs"],
    )
    assert.deepEqual(
      loginSelectorViolations([
        { file: "bad.mjs", src: "page.click('form[aria-label=\"x\"] button')" },
        { file: "ok.mjs", src: 'page.click(loginButton("agent-a"))' },
      ]),
      ["bad.mjs"],
    )
    assert.deepEqual(
      unboundedExitViolations([
        { file: "a.test.mjs", src: 'new Promise((r) => child.on("exit", r))' },
        { file: "b.test.mjs", src: "proc.once('close', done)" },
        { file: "ok.test.mjs", src: "await exitOf(child)" },
        {
          file: "flow.test.mjs",
          src: 'res.on("close", () => up.destroy())\nreq.on("close", f)',
        },
        {
          file: "c.test.mjs",
          src: 'res.on("close", f)\nchild.on("close", () => done())',
        },
      ]),
      ["a.test.mjs", "b.test.mjs", "c.test.mjs"],
    )
  })
})
