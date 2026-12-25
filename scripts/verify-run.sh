#!/usr/bin/env bash
# 사람이 터미널에서 돌리는 게이트 실행기 — pnpm verify(전체) · verify:fast · verify:server · verify:e2e
#   · verify:repeat <횟수> <시험 파일…> — 새 시험 · 고친 시험을 그 횟수만큼 되풀이(전역 규칙 「새 시험은 부하를 건 채 10번」)
# 결정 D-017(데모 A D-035 · D-043의 꼴): 세션은 게이트를 직접 돌리지 않고, 사람이 돌린 결과의 짧은 요약 파일만 읽는다
#   요약 .test-tmp/verify-<꼴>.txt — 판정(맨 위) · 작업 트리 지문 · 단계마다 종료 코드 · 걸린 시간 · 시험 수 · 실패한 시험 이름
#   전체 기록 .test-tmp/verify-<꼴>.log — 실패를 자세히 볼 때만
# 단계는 package.json gate:fast · gate와 같다. 보통 실패는 뒤 단계를 막지 않는다(한 번에 모든 실패를 봄).
# 남은 단계를 못 쓰게 하는 실패(포트 · 메모리 · 디스크 · Chrome)는 그 자리에서 끊고 「중단」(scripts/lib/runner.sh)
# 끝나면(통과 · 실패 · 중단) 알림 한 번 — ~/.claude/hooks/notify-done.sh(없으면 건너뜀)
set -uo pipefail
# 전체를 main 안에 — bash가 끝까지 읽은 뒤 돌므로 도는 동안 이 파일이 바뀌어도 엉뚱한 줄이 돌지 않음
main() {
MODE="${1:-all}"
shift || true
case "$MODE" in all | fast | server | e2e | repeat) ;; *)
  echo "꼴은 all · fast · server · e2e · repeat 가운데 하나"
  exit 2
  ;;
esac
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=lib/runner.sh
source "$ROOT/scripts/lib/runner.sh"
OUT_DIR="${VERIFY_OUT_DIR:-$ROOT/.test-tmp}" # 시험(test/unit/runner.test.mjs)은 임시 폴더로
OUT="$OUT_DIR/verify-$MODE.txt"
LOG="$OUT_DIR/verify-$MODE.log"
mkdir -p "$OUT_DIR"
cd "$ROOT"
export NO_COLOR=1 FORCE_COLOR=0
: > "$LOG"
: > "$OUT"
say() { echo "$*" | tee -a "$OUT"; }
FAILED=0
STOP=0

# 단계 하나 — 이름 · 명령. 요약에 한 줄(+ 실패면 실패한 시험 이름이나 끝 몇 줄)
step() {
  local name="$1"
  shift
  local start end code part
  [ "$STOP" = 0 ] || return 99
  start=$(date +%s)
  # 터미널에만(요약 파일에는 안 씀) — 긴 단계가 멈춘 것처럼 보이지 않게
  echo "… $name 도는 중 — $(date +%H:%M:%S) 시작 · 멈추려면 Ctrl-C(단계를 끊고 「중단」으로 요약 · 알림)"
  part="$OUT_DIR/verify-step.log"
  echo "===== $name: $*" >> "$LOG"
  watch_run "$part" "$@"
  code=$?
  end=$(date +%s)
  cat "$part" >> "$LOG"
  # node --test 끝 줄(ℹ tests N · ℹ fail N)
  local tests fails
  tests=$(grep -E "^ℹ tests [0-9]+" "$part" | tail -1 | sed -E 's/^ℹ tests /시험 /')
  fails=$(grep -E "^ℹ fail [0-9]+" "$part" | tail -1 | sed -E 's/^ℹ fail /실패 /')
  tests="${tests:+$tests${fails:+ · $fails}}"
  if [ "$code" = 99 ]; then
    FAILED=$((FAILED + 1))
    STOP="$name"
    say "✗ $name 중단 · $((end - start))초 — 남은 단계를 못 쓰게 하는 실패: $FATAL_LINE"
    say "  뒤 단계는 돌지 않음 — 위 원인을 고친 뒤 다시"
  elif [ "$code" = 0 ]; then
    say "✓ $name $((end - start))초${tests:+ · $tests}"
  else
    FAILED=$((FAILED + 1))
    say "✗ $name 종료 코드 $code · $((end - start))초${tests:+ · $tests}"
    if grep -qE "^ *✖ " "$part"; then
      grep -E "^ *✖ " "$part" | sed -E 's/^ +//; s/ \([0-9.]+ms\)$//' | sort -u | head -20 | sed 's/^/    /' | tee -a "$OUT"
    else
      grep -vE "^\s*$" "$part" | tail -12 | sed 's/^/    /' | tee -a "$OUT"
    fi
  fi
  rm -f "$part"
  return "$code"
}

say "shop-cs-chat verify:$MODE · $(date '+%Y-%m-%d %H:%M:%S %Z') · $(git rev-parse --short HEAD 2>/dev/null || echo '커밋 없음')$(git diff --quiet HEAD -- . 2>/dev/null || echo ' + 커밋 안 한 변경') · 트리 $(fingerprint)${*:+ · 파일: $*}"
T0=$(date +%s)

# 시작 전 짧은 확인 — Node 판 · 시험 포트 빔 · (e2e) Chrome 뜸. 실패면 긴 단계로 들어가지 않음
PRE=$(node scripts/lib/preflight.mjs "$MODE" 2>&1)
if [ $? != 0 ]; then
  FAILED=1
  STOP="시작 전 확인"
  say "✗ 시작 전 확인: $(echo "$PRE" | head -3 | tr '\n' ' ')"
fi

if [ "$MODE" = all ] || [ "$MODE" = fast ]; then
  step guard pnpm guard
  step spec:check pnpm spec:check
  step theme:check pnpm theme:check
  step copy:check pnpm copy:check
  step sian:check pnpm sian:check
  step typecheck pnpm typecheck
  step lint pnpm lint
  step format:check pnpm format:check
  step test:unit pnpm test:unit
fi

# 브라우저 · 서버 시험 앞에서 기계 자물쇠(scripts/lib/runner.sh browser_lock — 데모 A와 같은 파일). 빠른 단계는 자물쇠 없이
if [ "$MODE" != fast ] && [ "$STOP" = 0 ]; then
  browser_lock
  [ "$BROWSER_LOCK_WAITED" -gt 0 ] && say "⏳ 기계 자물쇠를 ${BROWSER_LOCK_WAITED}초 기다림 — 다른 실행기가 브라우저 시험을 돌림"
fi

if [ "$MODE" = repeat ]; then
  N="${1:-}"
  shift || true
  case "$N" in '' | *[!0-9]*)
    echo "쓰는 법: pnpm verify:repeat <횟수> <시험 파일…>"
    exit 2
    ;;
  esac
  [ $# -gt 0 ] || {
    echo "시험 파일을 하나 이상 주세요"
    exit 2
  }
  for f in "$@"; do
    [ -f "$f" ] || {
      echo "시험 파일이 없습니다: $f"
      exit 2
    }
  done
  # 서버 · e2e 시험은 고정 포트를 쓰므로 차례로 되풀이(동시에 돌리지 않음)
  for i in $(seq 1 "$N"); do
    for f in "$@"; do
      step "$i/$N $f" node --test --test-reporter=spec --test-timeout=60000 "$f"
    done
  done
fi

if [ "$MODE" = all ]; then
  step build pnpm build
fi
if [ "$MODE" = all ] || [ "$MODE" = server ]; then
  step test:server pnpm test:server
fi
if [ "$MODE" = all ] || [ "$MODE" = e2e ]; then
  step test:e2e pnpm test:e2e "$@"
fi

STATUS=0
[ "$FAILED" -gt 0 ] && STATUS=1
if [ "$STOP" != 0 ]; then
  VERDICT="판정: 중단 — $STOP · 모두 $(($(date +%s) - T0))초"
else
  VERDICT="판정: $([ "$STATUS" = 0 ] && echo 통과 || echo "실패 $FAILED단계") · 모두 $(($(date +%s) - T0))초"
fi
echo "$VERDICT"
# 판정을 맨 위로 — Discord 알림은 요약 파일 앞부분만 붙이므로 실패가 길어도 판정이 보이게
{
  echo "$VERDICT"
  cat "$OUT"
  echo "자세히 $LOG"
} > "$OUT.new" && mv "$OUT.new" "$OUT"
echo "결과 파일: $OUT"
NOTIFY="$HOME/.claude/hooks/notify-done.sh"
[ -x "$NOTIFY" ] && "$NOTIFY" "verify:$MODE" "$OUT"
exit "$STATUS"
}
main "$@"
exit $?
