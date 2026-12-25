#!/usr/bin/env bash
# 사람이 돌리는 SQL 사례 — pnpm sql:cases(순서 B9 · 원문 9번 「직접 쓴 SQL로 조회한 사례」 · T-116 – T-118 · 결정 D-044 P6)
#   scripts/sql-cases.mjs가 실제 서버(포트 4348 · 임시 DB)에 장면을 보내고 docs/sql/*.sql을 그대로 돌림
#   요약 .test-tmp/sql-cases.txt — 판정(맨 위) · 작업 트리 지문 · 쿼리마다 글 · 결과 줄 · 기대(사람이 견줌 — 협업 요청 H-10)
#   끝나면(통과 · 실패 · 중단) 알림 한 번(~/.claude/hooks/notify-done.sh — 없으면 건너뜀)
set -uo pipefail
# 전체를 main 안에 — bash가 끝까지 읽은 뒤 돌므로 도는 동안 이 파일이 바뀌어도 엉뚱한 줄이 돌지 않음
main() {
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=lib/runner.sh
source "$ROOT/scripts/lib/runner.sh"
OUT_DIR="${SQL_CASES_OUT_DIR:-$ROOT/.test-tmp}" # 시험(test/unit/sql-cases-runner.test.mjs)은 임시 폴더로
OUT="$OUT_DIR/sql-cases.txt"
LOG="$OUT_DIR/sql-cases.log"
DETAIL="$OUT_DIR/sql-cases-detail.txt"
mkdir -p "$OUT_DIR"
cd "$ROOT"
export NO_COLOR=1 FORCE_COLOR=0
: > "$LOG"
: > "$OUT"
rm -f "$DETAIL"
say() { echo "$*" | tee -a "$OUT"; }
STOP=0
STATUS=0

say "shop-cs-chat sql:cases · $(date '+%Y-%m-%d %H:%M:%S %Z') · $(git rev-parse --short HEAD 2>/dev/null || echo '커밋 없음')$(git diff --quiet HEAD -- . 2>/dev/null || echo ' + 커밋 안 한 변경') · 트리 $(fingerprint)"
T0=$(date +%s)

# 시작 전 짧은 확인 — Node 판 · 시험 포트 빔. 실패면 서버를 띄우지 않음
PRE=$(node scripts/lib/preflight.mjs server 2>&1)
if [ $? != 0 ]; then
  STOP="시작 전 확인"
  say "✗ 시작 전 확인: $(echo "$PRE" | head -3 | tr '\n' ' ')"
fi

if [ "$STOP" = 0 ]; then
  echo "… SQL 사례 도는 중 — $(date +%H:%M:%S) 시작 · 멈추려면 Ctrl-C(끊고 「중단」으로 요약 · 알림)"
  part="$OUT_DIR/sql-cases-step.log"
  start=$(date +%s)
  export SQL_CASES_OUT="$DETAIL"
  watch_run "$part" node scripts/sql-cases.mjs
  code=$?
  end=$(date +%s)
  cat "$part" >> "$LOG"
  if [ "$code" = 99 ]; then
    STOP="SQL 사례"
    say "✗ SQL 사례 중단 · $((end - start))초 — 남은 일을 못 쓰게 하는 실패: $FATAL_LINE"
  elif [ "$code" = 0 ]; then
    say "✓ SQL 사례 $((end - start))초 · $(grep -m1 '^쿼리 ' "$part")"
  else
    STATUS=1
    say "✗ SQL 사례 종료 코드 $code · $((end - start))초"
    grep -vE "^\s*$" "$part" | head -15 | sed 's/^/    /' | tee -a "$OUT"
  fi
  rm -f "$part"
  if [ -f "$DETAIL" ]; then
    say ""
    cat "$DETAIL" >> "$OUT"
    rm -f "$DETAIL"
  fi
fi

if [ "$STOP" != 0 ]; then
  STATUS=1
  VERDICT="판정: 중단 — $STOP · 모두 $(($(date +%s) - T0))초"
else
  VERDICT="판정: $([ "$STATUS" = 0 ] && echo 통과 || echo 실패) · 모두 $(($(date +%s) - T0))초"
fi
echo "$VERDICT"
# 판정을 맨 위로 — Discord 알림은 요약 파일 앞부분만 붙이므로
{
  echo "$VERDICT"
  cat "$OUT"
  echo "자세히 $LOG"
} > "$OUT.new" && mv "$OUT.new" "$OUT"
echo "결과 파일: $OUT"
NOTIFY="$HOME/.claude/hooks/notify-done.sh"
[ -x "$NOTIFY" ] && "$NOTIFY" "sql:cases" "$OUT"
exit "$STATUS"
}
main "$@"
exit $?
