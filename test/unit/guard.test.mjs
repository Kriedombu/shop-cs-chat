// 공개 레포 가드 판정 표 G1-G9(로컬) · G10 · G11의 로컬 짝(pre-push 범위) — 데모 A 가드 시험을 node:test로 옮김(결정 D-016)
// 임시 git 레포에 실제 훅을 걸고 커밋 · push를 해 본다. 금지어는 시험용 가짜 낱말만 쓴다
import { spawnSync } from "node:child_process"
import { cpSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import assert from "node:assert/strict"
import { afterEach, beforeEach, describe, it } from "node:test"

const ROOT = join(import.meta.dirname, "../..")
const LATIN = "zqxfakeword"
const HANGUL = "가짜금지어"
// 시험 자료의 위반 꼴은 실행할 때 이어 붙여 만든다(이 파일이 가드에 걸리지 않게)
const SAMPLE = {
  absPath: "/ho" + "me/someone/project",
  winPath: "C:" + "\\Users\\someone",
  email: "someone" + "@" + "mail-box.co",
  phone: "010" + "-1234-5678",
  secret: "sk" + "-ant-" + "abcdefgh12345678",
  jwt: "ey" + "JhbGciOiJIUzI1NiJ9." + "ey" + "JzdWIiOiIxMjM0NTY3ODkwIn0.sig",
  dbUrl: "postgresql://app:s3cret" + "@" + "db.prod-host.io:5432/app",
}

/** @type {string} */ let dir
/** @type {string} */ let list

// 시험이 바깥 환경을 물려받지 않게 한다: 금지어 비밀 값(CI의 GUARD_WORDS) · git 훅 안에서 돌 때의 GIT_* 값
// (2026-12-18 첫 CI: 게이트 작업의 GUARD_WORDS가 임시 레포 훅으로 새어 시험용 목록 대신 쓰여 9건 실패)
function cleanEnv() {
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env }
  for (const k of Object.keys(env))
    if (k === "GUARD_WORDS" || k.startsWith("GIT_")) delete env[k]
  return env
}

/** @param {string[]} args @param {{ input?: string, env?: Record<string, string> }} [o] */
function run(args, o = {}) {
  const r = spawnSync("git", args, {
    cwd: dir,
    encoding: "utf8",
    input: o.input,
    env: { ...cleanEnv(), ...o.env },
  })
  return { code: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") }
}
/** @param {string} path @param {string} text */
function put(path, text) {
  mkdirSync(join(dir, path, ".."), { recursive: true })
  writeFileSync(join(dir, path), text)
}
/** @param {string} path @param {string} text @param {string} [msg] */
function commitFile(path, text, msg = "파일 추가") {
  put(path, text)
  run(["add", "-A"])
  return run(["commit", "-q", "-m", msg])
}
/** 출력에 낱말이 새지 않았는지 @param {string} out */
function noLeak(out) {
  const low = out.toLowerCase()
  assert.equal(low.includes(LATIN), false)
  assert.equal(out.normalize("NFC").includes(HANGUL), false)
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "guard-"))
  const listDir = mkdtempSync(join(tmpdir(), "guard-list-"))
  list = join(listDir, "words.txt")
  writeFileSync(list, `# 시험용 가짜 금지어\n${LATIN}\n${HANGUL}\n`)
  cpSync(join(ROOT, "scripts/guard.mjs"), join(dir, "scripts/guard.mjs"))
  cpSync(join(ROOT, "scripts/tag-gate.mjs"), join(dir, "scripts/tag-gate.mjs"))
  cpSync(join(ROOT, ".githooks"), join(dir, ".githooks"), { recursive: true })
  run(["init", "-q", "-b", "main"])
  run(["config", "user.name", "tester"])
  run(["config", "user.email", "tester@example.com"])
  run(["config", "core.hooksPath", ".githooks"])
  run(["config", "guard.listPath", list])
  run(["add", "-A"])
  run(["commit", "-q", "-m", "가드 넣기"])
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  rmSync(join(list, ".."), { recursive: true, force: true })
})

describe("가드 — 로컬 훅", () => {
  it("G1 평범한 커밋은 통과", () => {
    const r = commitFile("src/a.ts", "export const total = 1\n// 매출 합계\n")
    assert.equal(r.code, 0)
  })

  it("G2 내용에 금지어(라틴 · 한글) → 막힘 · 파일:줄만 찍음", () => {
    for (const w of [LATIN, HANGUL.toUpperCase()]) {
      const r = commitFile(
        "src/b.ts",
        `const a = 1\nconst note = "${w} 문구"\n`,
      )
      assert.notEqual(r.code, 0)
      assert.ok(r.out.includes("src/b.ts:2 · 금지어"))
      noLeak(r.out)
      run(["reset", "-q", "--hard"])
    }
  })

  it("G2 라틴 금지어는 대소문자를 가리지 않음", () => {
    const r = commitFile("src/c.ts", `// ${LATIN.toUpperCase()}\n`)
    assert.notEqual(r.code, 0)
    noLeak(r.out)
  })

  it("G3 파일 경로에 금지어 → 막힘 · 경로를 찍지 않음", () => {
    const r = commitFile(`docs/${HANGUL}/note.md`, "평범한 글\n")
    assert.notEqual(r.code, 0)
    assert.ok(r.out.includes("경로 가림"))
    noLeak(r.out)
  })

  it("G4 커밋 메시지에 금지어 → 막힘", () => {
    const r = commitFile("src/d.ts", "export {}\n", `${LATIN} 고침`)
    assert.notEqual(r.code, 0)
    assert.ok(r.out.includes("커밋 메시지:1 · 금지어"))
    noLeak(r.out)
  })

  it("G5 브랜치 이름에 금지어 → 커밋 · push 막힘", () => {
    run(["checkout", "-q", "-b", `feat/${LATIN}`])
    const c = commitFile("src/e.ts", "export {}\n")
    assert.notEqual(c.code, 0)
    assert.ok(c.out.includes("브랜치 이름 · 금지어"))
    // 훅을 건너뛴 커밋도 push에서 막힌다
    run(["commit", "-q", "--no-verify", "-m", "건너뜀"])
    const bare = mkdtempSync(join(tmpdir(), "guard-remote-"))
    spawnSync("git", ["init", "-q", "--bare", bare], { env: cleanEnv() })
    run(["remote", "add", "origin", bare])
    const p = run(["push", "-q", "origin", `feat/${LATIN}`])
    assert.notEqual(p.code, 0)
    assert.ok(p.out.includes("브랜치 이름 · 금지어"))
    noLeak(p.out.replace(/feat\/[^\s'"]+/g, ""))
    rmSync(bare, { recursive: true, force: true })
  })

  it("G6 자모를 나눠 쓴 금지어(NFD) → 막힘", () => {
    const nfd = HANGUL.normalize("NFD")
    assert.notEqual(nfd, HANGUL)
    const r = commitFile("src/f.md", `메모: ${nfd}\n`)
    assert.notEqual(r.code, 0)
    assert.ok(r.out.includes("src/f.md:1 · 금지어"))
  })

  it("G7 목록이 없거나 비어 있으면 실패", () => {
    for (const body of [null, "", "# 주석뿐\n\n"]) {
      if (body === null)
        run(["config", "guard.listPath", join(dir, "없는-파일.txt")])
      else {
        writeFileSync(list, body)
        run(["config", "guard.listPath", list])
      }
      const r = commitFile("src/g.ts", `export const v = ${Math.random()}\n`)
      assert.notEqual(r.code, 0)
      assert.ok(r.out.includes("금지어 목록이 없거나 비어 있음"))
      run(["reset", "-q", "--hard"])
    }
  })

  it("G8 절대 경로 · 이메일 · 전화번호 · 비밀 값 꼴 → 막힘", () => {
    const kinds = {
      absPath: "절대 경로",
      winPath: "절대 경로",
      email: "이메일",
      phone: "전화번호",
      secret: "비밀 값 꼴",
      jwt: "비밀 값 꼴",
      dbUrl: "비밀 값 꼴",
    }
    for (const [k, kind] of Object.entries(kinds)) {
      const r = commitFile(
        "src/h.txt",
        `첫 줄\n값 ${SAMPLE[/** @type {keyof typeof SAMPLE} */ (k)]}\n`,
      )
      assert.notEqual(r.code, 0, k)
      assert.ok(r.out.includes(`src/h.txt:2 · ${kind}`), k)
      run(["reset", "-q", "--hard"])
    }
  })

  it("G9 허용 문구 · 평범한 낱말 · 예시 값은 잘못 막지 않음", () => {
    const text = [
      "## 지원 공고 항목 대조표",
      "지원자 개인 데모입니다.",
      `${LATIN}s 와 pre${LATIN} 는 다른 낱말이다`,
      "문의: demo@example.com · ops@shop.test",
      "Co-Authored-By: Claude <noreply@anthropic.com>",
      "전화 010-0000-0000 · 주문 2026-12-18 · 금액 1,234,567원",
      "DATABASE_URL=postgresql://postgres:postgres@localhost:5432/app",
      "DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/app",
      "DIRECT_URL=postgresql://postgres.ref:[YOUR-PASSWORD]@aws-1-ap-northeast-2.pooler.supabase.com:5432/postgres",
      "const u = `postgresql://${user}:${pw}@${host}:5432/postgres`",
      "경로는 ./app/page.tsx · src/lib",
      "시각 12:30 · 비율 3/4 · 매출 ÷ 광고비",
    ].join("\n")
    const r = commitFile("README.md", text + "\n")
    assert.equal(r.code, 0, r.out)
  })
})

describe("가드 — push 범위(G10 · G11의 로컬 짝)", () => {
  /** @type {string} */ let bare
  beforeEach(() => {
    bare = mkdtempSync(join(tmpdir(), "guard-remote-"))
    spawnSync("git", ["init", "-q", "--bare", bare], { env: cleanEnv() })
    run(["remote", "add", "origin", bare])
    assert.equal(run(["push", "-q", "origin", "main"]).code, 0)
  })
  afterEach(() => rmSync(bare, { recursive: true, force: true }))

  /** @param {string} path @param {string} text @param {string} msg */
  const skip = (path, text, msg) => {
    put(path, text)
    run(["add", "-A"])
    run(["commit", "-q", "--no-verify", "-m", msg])
  }

  it("G10 커밋 셋 가운데에만 위반 → push 막힘", () => {
    skip("a.md", "하나\n", "첫째")
    skip("b.md", `둘 ${HANGUL}\n`, "둘째")
    skip("c.md", "셋\n", "셋째")
    const r = run(["push", "-q", "origin", "main"])
    assert.notEqual(r.code, 0)
    assert.match(r.out, /커밋 [0-9a-f]{7} b\.md:1 · 금지어/)
    noLeak(r.out)
  })

  it("G11 위반 파일을 다음 커밋에서 지움 · 옮김 → 그래도 막힘", () => {
    skip("x.md", `값 ${LATIN}\n`, "넣음")
    run(["mv", "x.md", "moved.md"])
    run(["commit", "-q", "--no-verify", "-m", "옮김"])
    run(["rm", "-q", "moved.md"])
    run(["commit", "-q", "--no-verify", "-m", "지움"])
    const r = run(["push", "-q", "origin", "main"])
    assert.notEqual(r.code, 0)
    noLeak(r.out)
  })

  it("깨끗한 커밋 여럿은 push 통과", () => {
    skip("ok1.md", "하나\n", "첫째")
    skip("ok2.md", "둘\n", "둘째")
    const r = run(["push", "-q", "origin", "main"])
    assert.equal(r.code, 0, r.out)
  })
})

describe("가드 — CI 모드(이벤트 파일 · GITHUB_REF_NAME)", () => {
  /** @param {string} before @param {string} after @param {string} branch @param {string | undefined} words */
  function ci(before, after, branch, words) {
    const ev = join(
      dir,
      "..",
      `event-${Math.random().toString(36).slice(2)}.json`,
    )
    writeFileSync(ev, JSON.stringify({ before, after }))
    const env = {
      GITHUB_EVENT_PATH: ev,
      GITHUB_REF_NAME: branch,
      GUARD_WORDS: words ?? "",
    }
    const r = spawnSync("node", ["scripts/guard.mjs", "ci"], {
      cwd: dir,
      encoding: "utf8",
      env: { ...cleanEnv(), ...env },
    })
    rmSync(ev, { force: true })
    return { code: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") }
  }
  const head = () => run(["rev-parse", "HEAD"]).out.trim()
  /** @param {string} path @param {string} text @param {string} msg */
  const skip = (path, text, msg) => {
    put(path, text)
    run(["add", "-A"])
    run(["commit", "-q", "--no-verify", "-m", msg])
  }
  const WORDS = `${LATIN}\n${HANGUL}\n`

  it("G10 짝: 커밋 셋 가운데에만 위반 → 빨강", () => {
    const base = head()
    skip("a.md", "하나\n", "첫째")
    skip("b.md", `둘 ${HANGUL}\n`, "둘째")
    skip("c.md", "셋\n", "셋째")
    const r = ci(base, head(), "main", WORDS)
    assert.equal(r.code, 1)
    noLeak(r.out)
  })

  it("G12 짝: 비밀 값(GUARD_WORDS)이 없고 목록 경로도 없으면 실패", () => {
    run(["config", "--unset", "guard.listPath"])
    const r = ci(head(), head(), "main", undefined)
    assert.equal(r.code, 2)
  })

  it("G14 짝: 브랜치 이름 · 커밋 메시지 위반 → 빨강 · 낱말을 찍지 않음", () => {
    const base = head()
    skip("d.md", "넷\n", "평범")
    const b = ci(base, head(), `feat/${LATIN}`, WORDS)
    assert.equal(b.code, 1)
    assert.ok(b.out.includes("브랜치 이름 · 금지어"))
    noLeak(b.out)
    const base2 = head()
    skip("e.md", "다섯\n", `${HANGUL} 메시지`)
    const m = ci(base2, head(), "main", WORDS)
    assert.equal(m.code, 1)
    assert.match(m.out, /커밋 [0-9a-f]{7} 메시지:1 · 금지어/)
    noLeak(m.out)
  })

  it("새 브랜치(이전이 0)는 원격에 없는 커밋 전부를 본다 · 깨끗하면 통과", () => {
    skip("f.md", "여섯\n", "깨끗")
    const r = ci("0".repeat(40), head(), "main", WORDS)
    assert.equal(r.code, 0, r.out)
  })
})
