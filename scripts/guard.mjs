#!/usr/bin/env node
// 공개 레포 가드 — 로컬 훅과 CI가 이 스크립트 하나를 부른다(검사 규칙은 한 벌). 데모 A 가드를 그대로 옮김(결정 D-016)
//
// 쓰는 법
//   node scripts/guard.mjs staged                 스테이징한 파일 내용 · 경로 + 지금 브랜치 이름(pre-commit)
//   node scripts/guard.mjs message <파일>          커밋 메시지(commit-msg)
//   node scripts/guard.mjs pre-push <원격 이름>    표준 입력의 push 목록: 그 push의 커밋 전부 · 브랜치 이름(pre-push)
//   node scripts/guard.mjs ci                     CI: push 이벤트의 커밋 전부와 바뀐 파일 · 브랜치 이름
//   node scripts/guard.mjs range <이전> <이후> <브랜치>   같은 일을 인자로(로컬에서 CI 흉내)
//   node scripts/guard.mjs tree                   추적 · 새 파일 전체(게이트)
//
// 금지어 목록: 환경 변수 GUARD_WORDS(줄마다 하나 — CI 비밀 값) → 없으면 git config guard.listPath의 파일(레포 밖).
// 목록이 없거나 비어 있으면 실패(종료 2)다. 걸린 낱말 · 경로 · 줄 내용은 찍지 않는다 — 파일 · 줄 · 종류만 찍는다.
// 종료 코드: 0 통과 · 1 위반 · 2 설정 오류(목록 없음 · git 실패)
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"

const ZERO = /^0+$/

// 허용 문구(지우고 본다): README 대조표 제목 · 데모 소개 · 커밋 공동 작성자 줄
const ALLOW_PHRASES = ["지원 공고 항목 대조표", "지원자 개인 데모"]
// 이메일 허용: 공동 작성자 · GitHub noreply · 예시용 도메인(RFC 2606 · 6761)
const ALLOW_EMAIL = [
  /^noreply@anthropic\.com$/i,
  /^[0-9]+\+[a-z0-9-]+@users\.noreply\.github\.com$/i,
  /@(example\.(com|org|net)|[a-z0-9.-]+\.(test|example|invalid|localhost))$/i,
]

// 꼴로 막는 것. 정규식은 문자 묶음으로 써서 이 파일이 스스로 걸리지 않게 한다
/** @type {{ kind: string, re: RegExp, ok?: (m: string) => boolean }[]} */
const PATTERNS = [
  {
    kind: "절대 경로",
    re: /\/[h]ome\/[A-Za-z0-9_.-]+|\/[U]sers\/[A-Za-z0-9_.-]+|\/[m]nt\/[a-z]\/|\b[A-Za-z]:\\[A-Za-z]/g,
  },
  {
    kind: "이메일",
    re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
    ok: (m) => ALLOW_EMAIL.some((r) => r.test(m)),
  },
  {
    kind: "전화번호",
    re: /(?<![0-9])0(?:1[016789]|[2-6][0-9]?|70)[ .-]?[0-9]{3,4}[ .-]?[0-9]{4}(?![0-9])/g,
    // 모두 0인 자리 표시(010-0000-0000)는 허용
    ok: (m) => /^0[0-9]{1,2}[ .-]?0{3,4}[ .-]?0{4}$/.test(m),
  },
  {
    kind: "비밀 값 꼴",
    re: /\b(?:s[k]-ant-[A-Za-z0-9_-]{8,}|s[k]-[A-Za-z0-9]{20,}|g[h][pousr]_[A-Za-z0-9]{20,}|g[i]thub_pat_[A-Za-z0-9_]{20,}|A[K]IA[0-9A-Z]{16}|x[o]x[abprs]-[A-Za-z0-9-]{10,}|e[y]J[A-Za-z0-9_-]{10,}\.e[y]J[A-Za-z0-9_-]{10,})|-----BEGIN [A-Z ]*P[R]IVATE KEY-----/g,
  },
  {
    // 비밀번호가 든 DB 주소. 로컬 · CI 서비스 컨테이너 · 자리 표시(Supabase 「Connect」의 [YOUR-PASSWORD] · 코드의 ${…} 포함)는 허용
    kind: "비밀 값 꼴",
    re: /postgres(?:ql)?:\/\/[^\s:@/]+:[^\s@/]+@[^\s/:]+/g,
    ok: (m) =>
      /@(localhost|127\.0\.0\.1|postgres|db|<[^>]+>|HOST)$/i.test(m) ||
      /:(<[^>]+>|[A-Z_]+|\[YOUR-PASSWORD\]|\$\{[^}]+\})@/.test(m),
  },
]

/** @param {string[]} args @param {string} [input] */
function git(args, input) {
  return execFileSync("git", args, {
    encoding: "utf8",
    input,
    maxBuffer: 1 << 28,
    stdio: ["pipe", "pipe", "pipe"],
  })
}

/** @param {string} s */
const nfc = (s) => s.normalize("NFC")
/** @param {string} s */
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** 금지어 목록을 읽는다. 없거나 비면 null */
export function loadWords() {
  let raw = process.env.GUARD_WORDS
  if (raw === undefined || raw.trim() === "") {
    let path
    try {
      path = git(["config", "--get", "guard.listPath"]).trim()
    } catch {
      path = ""
    }
    if (!path || !existsSync(path)) return null
    raw = readFileSync(path, "utf8")
  }
  const words = nfc(raw)
    .split(/\r?\n/)
    .map((w) => w.trim())
    .filter((w) => w && !w.startsWith("#"))
  return words.length ? words : null
}

/** 금지어 하나를 찾는 정규식. 라틴 글자 · 숫자 끝은 낱말 경계로 본다(다른 낱말 속에서 잘못 걸리지 않게) @param {string} w */
export function wordRe(w) {
  const head = /^[A-Za-z0-9]/.test(w) ? "(?<![A-Za-z0-9])" : ""
  const tail = /[A-Za-z0-9]$/.test(w) ? "(?![A-Za-z0-9])" : ""
  return new RegExp(head + escapeRe(w) + tail, "iu")
}

/**
 * 글 한 덩이를 줄마다 본다. 돌려주는 것: [{ line, kind }] — 걸린 낱말은 돌려주지 않는다
 * @param {string} text @param {RegExp[]} wordRes
 */
export function scanText(text, wordRes) {
  /** @type {{ line: number, kind: string }[]} */
  const hits = []
  const lines = nfc(text).split(/\r?\n/)
  lines.forEach((raw, i) => {
    let line = raw
    for (const p of ALLOW_PHRASES) line = line.split(p).join(" ")
    if (wordRes.some((r) => r.test(line)))
      hits.push({ line: i + 1, kind: "금지어" })
    for (const p of PATTERNS) {
      p.re.lastIndex = 0
      for (const m of line.matchAll(p.re)) {
        if (p.ok && p.ok(m[0])) continue
        hits.push({ line: i + 1, kind: p.kind })
        break
      }
    }
  })
  return hits
}

/** 이름(경로 · 브랜치)은 줄이 없다 — 종류만 @param {string} name @param {RegExp[]} wordRes */
function scanName(name, wordRes) {
  return [...new Set(scanText(name, wordRes).map((h) => h.kind))]
}

/** @param {Buffer} buf */
const isBinary = (buf) => buf.subarray(0, 8000).includes(0)

/**
 * 객체 여럿(<커밋>:<경로> 또는 :<경로>)의 내용을 git cat-file --batch 한 번으로 받는다
 * @param {string[]} specs @returns {Map<string, Buffer | null>}
 */
function readBlobs(specs) {
  /** @type {Map<string, Buffer | null>} */
  const out = new Map()
  if (!specs.length) return out
  const r = spawnSync("git", ["cat-file", "--batch"], {
    input: specs.join("\n") + "\n",
    maxBuffer: 1 << 30,
  })
  if (r.status !== 0) throw new Error("git cat-file 실패")
  const buf = r.stdout
  let pos = 0
  for (const spec of specs) {
    const nl = buf.indexOf(10, pos)
    const header = buf.subarray(pos, nl).toString("utf8")
    pos = nl + 1
    if (header.endsWith(" missing")) {
      out.set(spec, null)
      continue
    }
    const size = Number(header.split(" ")[2])
    out.set(spec, buf.subarray(pos, pos + size))
    pos += size + 1
  }
  return out
}

/** @typedef {{ where: string, kind: string }} Finding */

/**
 * 파일 목록(경로 · 내용 꺼낼 곳)을 본다
 * @param {{ path: string, spec: string | null, label: string }[]} files spec이 null이면 작업 폴더에서 읽는다
 * @param {RegExp[]} wordRes @param {string} scope 출력 머리말
 * @returns {Finding[]}
 */
function scanFiles(files, wordRes, scope) {
  /** @type {Finding[]} */
  const found = []
  const blobs = readBlobs(
    files.filter((f) => f.spec).map((f) => /** @type {string} */ (f.spec)),
  )
  files.forEach((f, i) => {
    const pathKinds = scanName(f.path, wordRes)
    // 경로 자체가 걸리면 경로를 찍지 않는다(낱말이 새어 나감)
    const label = pathKinds.length
      ? `${scope}의 ${i + 1}번째 파일(경로 가림)`
      : f.label
    for (const k of pathKinds) found.push({ where: `${label} 경로`, kind: k })
    const buf = f.spec
      ? blobs.get(f.spec)
      : existsSync(f.path)
        ? readFileSync(f.path)
        : null
    if (!buf || isBinary(buf)) return
    for (const h of scanText(buf.toString("utf8"), wordRes))
      found.push({ where: `${label}:${h.line}`, kind: h.kind })
  })
  return found
}

/** @param {string} out NUL로 나뉜 목록 */
const splitZ = (out) => out.split("\0").filter(Boolean)

/** 한 커밋이 더하거나 바꾼 파일과 메시지 @param {string} sha @param {RegExp[]} wordRes */
function scanCommit(sha, wordRes) {
  const short = sha.slice(0, 7)
  const paths = [
    ...new Set(
      splitZ(
        git([
          "diff-tree",
          "-r",
          "-m",
          "--root",
          "-z",
          "--no-commit-id",
          "--name-only",
          "--diff-filter=ACMRT",
          sha,
        ]),
      ),
    ),
  ]
  const found = scanFiles(
    paths.map((p) => ({
      path: p,
      spec: `${sha}:${p}`,
      label: `커밋 ${short} ${p}`,
    })),
    wordRes,
    `커밋 ${short}`,
  )
  for (const h of scanText(git(["log", "-1", "--format=%B", sha]), wordRes))
    found.push({ where: `커밋 ${short} 메시지:${h.line}`, kind: h.kind })
  return found
}

/** @param {string} branch @param {RegExp[]} wordRes */
function scanBranch(branch, wordRes) {
  return scanName(branch, wordRes).map((k) => ({
    where: "브랜치 이름",
    kind: k,
  }))
}

/** 커밋 범위: 이전이 0이거나 없으면 원격 어디에도 없는 커밋 @param {string} before @param {string} after */
function commitsBetween(before, after) {
  if (ZERO.test(after)) return []
  let args
  if (!before || ZERO.test(before))
    args = ["rev-list", "--reverse", after, "--not", "--remotes"]
  else {
    const known =
      spawnSync("git", ["cat-file", "-e", `${before}^{commit}`]).status === 0
    args = known
      ? ["rev-list", "--reverse", `${before}..${after}`]
      : ["rev-list", "--reverse", after, "--not", "--remotes"]
  }
  return splitZ(git(args).replace(/\n/g, "\0"))
}

/** @param {Finding[]} found @param {string} what */
function report(found, what) {
  if (!found.length) {
    console.log(`가드 통과: ${what}`)
    return 0
  }
  console.error(`가드 걸림: ${what} — ${found.length}곳(낱말은 찍지 않음)`)
  for (const f of found) console.error(`  ${f.where} · ${f.kind}`)
  return 1
}

export function main(argv = process.argv.slice(2)) {
  const [mode, ...rest] = argv
  const words = loadWords()
  if (!words) {
    console.error(
      "가드 실패: 금지어 목록이 없거나 비어 있음(GUARD_WORDS 또는 git config guard.listPath)",
    )
    return 2
  }
  const wordRes = words.map(wordRe)
  try {
    if (mode === "staged") {
      const paths = splitZ(
        git(["diff", "--cached", "--name-only", "-z", "--diff-filter=ACMRT"]),
      )
      const found = scanFiles(
        paths.map((p) => ({ path: p, spec: `:${p}`, label: p })),
        wordRes,
        "스테이징",
      )
      const branch = git(["branch", "--show-current"]).trim()
      if (branch) found.push(...scanBranch(branch, wordRes))
      return report(found, "스테이징한 내용")
    }
    if (mode === "message") {
      const text = readFileSync(rest[0], "utf8")
        .split(/\r?\n/)
        .filter((l) => !l.startsWith("#"))
        .join("\n")
      return report(
        scanText(text, wordRes).map((h) => ({
          where: `커밋 메시지:${h.line}`,
          kind: h.kind,
        })),
        "커밋 메시지",
      )
    }
    if (mode === "pre-push") {
      /** @type {Finding[]} */
      const found = []
      const lines = readFileSync(0, "utf8").split("\n").filter(Boolean)
      for (const l of lines) {
        const [, localSha, remoteRef, remoteSha] = l.split(" ")
        found.push(
          ...scanBranch(remoteRef.replace(/^refs\/heads\//, ""), wordRes),
        )
        for (const c of commitsBetween(remoteSha, localSha))
          found.push(...scanCommit(c, wordRes))
      }
      return report(found, "push할 커밋")
    }
    if (mode === "range") {
      const [before, after, branch] = rest
      const found = branch ? scanBranch(branch, wordRes) : []
      for (const c of commitsBetween(before, after))
        found.push(...scanCommit(c, wordRes))
      return report(found, "push된 커밋")
    }
    if (mode === "ci") {
      // GitHub Actions push: 이전 · 이후는 이벤트 파일에서, 브랜치는 GITHUB_REF_NAME에서 읽는다
      // (워크플로 글에 넣으면 로그에 찍히므로 스크립트 안에서만 읽는다)
      const event = JSON.parse(
        readFileSync(process.env.GITHUB_EVENT_PATH ?? "", "utf8"),
      )
      const branch = process.env.GITHUB_REF_NAME ?? ""
      const found = branch ? scanBranch(branch, wordRes) : []
      for (const c of commitsBetween(event.before ?? "", event.after ?? ""))
        found.push(...scanCommit(c, wordRes))
      return report(found, "push된 커밋")
    }
    if (mode === "tree") {
      const paths = splitZ(
        git(["ls-files", "-z", "--cached", "--others", "--exclude-standard"]),
      )
      const found = scanFiles(
        paths.map((p) => ({ path: p, spec: null, label: p })),
        wordRes,
        "작업 폴더",
      )
      const branch = git(["branch", "--show-current"]).trim()
      if (branch) found.push(...scanBranch(branch, wordRes))
      return report(found, "작업 폴더 전체")
    }
    console.error(
      "쓰는 법: guard.mjs staged | message <파일> | pre-push <원격> | ci | range <이전> <이후> <브랜치> | tree",
    )
    return 2
  } catch (e) {
    console.error(
      `가드 실패: ${e instanceof Error ? e.message.split("\n")[0] : "알 수 없는 오류"}`,
    )
    return 2
  }
}

if (import.meta.url === `file://${process.argv[1]}`) process.exit(main())
