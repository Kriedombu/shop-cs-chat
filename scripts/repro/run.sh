#!/usr/bin/env bash
# 사람이 돌리는 재현 실행기 — pnpm repro:<사고> · repro:all(순서 B9 · 원문 9번 「각각 재현 → 실패하는 시험 → 수정 → 통과」 · 결정 D-044 P1)
#   사고마다 막는 장치를 걷어낸 옛 꼴(scripts/repro/patches/<갈래>.patch)을 레포 밖 worktree에 얹어 → 시험 빨강 · 장면(로그 · 데이터 · 화면)에서 사고가 남
#   → 지금 코드(이 작업 트리)에서 같은 시험 초록 · 같은 장면에서 사고가 나지 않음. 판정은 scripts/repro/reproduce.mjs
#   요약 .test-tmp/repro-<이름>.txt(판정 맨 위 · 작업 트리 지문) · 전체 기록 .test-tmp/repro-<이름>.log · 화면 docs/repro/<사고>-<옛꼴|지금>-*.png
#   시험 포트를 그대로 쓰므로 pnpm verify와 함께 돌리지 않는다(시작 전 확인이 포트를 봄) · 끝나면(통과 · 실패 · 중단) 알림 한 번
set -uo pipefail
# 전체를 main 안에 — bash가 끝까지 읽은 뒤 돌므로 도는 동안 이 파일이 바뀌어도 엉뚱한 줄이 돌지 않음
main() {
NAME="${1:-}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
# shellcheck source=../lib/runner.sh
source "$ROOT/scripts/lib/runner.sh"
if [ -z "$NAME" ]; then
  echo "쓰는 법: pnpm repro:<사고> 또는 pnpm repro:all"
  return 2
fi
OUT_DIR="${REPRO_OUT_DIR:-$ROOT/.test-tmp}" # 시험(test/unit/repro-runner.test.mjs)은 임시 폴더로
OUT="$OUT_DIR/repro-$NAME.txt"
LOG="$OUT_DIR/repro-$NAME.log"
DETAIL="$OUT_DIR/repro-$NAME-detail.txt"
mkdir -p "$OUT_DIR"
cd "$ROOT"
export NO_COLOR=1 FORCE_COLOR=0
: > "$LOG"
: > "$OUT"
rm -f "$DETAIL"
say() { echo "$*" | tee -a "$OUT"; }
STOP=0
STATUS=0

say "shop-cs-chat repro:$NAME · $(date '+%Y-%m-%d %H:%M:%S %Z') · $(git rev-parse --short HEAD 2>/dev/null || echo '커밋 없음')$(git diff --quiet HEAD -- . 2>/dev/null || echo ' + 커밋 안 한 변경') · 트리 $(fingerprint)"
T0=$(date +%s)

# 시작 전 짧은 확인 — Node 판 · 시험 포트 빔 · Chrome이 뜸. 실패면 worktree · 시험으로 들어가지 않음
PRE=$(node scripts/lib/preflight.mjs all 2>&1)
if [ $? != 0 ]; then
  STOP="시작 전 확인"
  say "✗ 시작 전 확인: $(echo "$PRE" | head -3 | tr '\n' ' ')"
fi

if [ "$STOP" = 0 ]; then
  # 기계 자물쇠(scripts/lib/runner.sh browser_lock — 데모 A와 같은 파일) — 다른 실행기의 브라우저 시험과 겹치지 않게
  browser_lock
  [ "$BROWSER_LOCK_WAITED" -gt 0 ] && say "⏳ 기계 자물쇠를 ${BROWSER_LOCK_WAITED}초 기다림 — 다른 실행기가 브라우저 시험을 돌림"
  echo "… 재현 도는 중 — $(date +%H:%M:%S) 시작 · 멈추려면 Ctrl-C(끊고 「중단」으로 요약 · 알림)"
  part="$OUT_DIR/repro-$NAME-step.log"
  start=$(date +%s)
  export REPRO_OUT="$DETAIL" REPRO_LOG="$LOG"
  watch_run "$part" node scripts/repro/run.mjs "$NAME"
  code=$?
  end=$(date +%s)
  if [ "$code" = 99 ]; then
    STOP="재현"
    say "✗ 재현 중단 · $((end - start))초 — 남은 일을 못 쓰게 하는 실패: $FATAL_LINE"
  elif [ "$code" = 3 ]; then
    STOP="재현 — $(grep -m1 '^중단 — ' "$part" | sed 's/^중단 — //')"
    say "✗ 재현 중단 · $((end - start))초"
  elif [ "$code" = 0 ]; then
    say "✓ 재현 $((end - start))초 · $(grep -m1 '^사고 ' "$part")"
  else
    STATUS=1
    say "✗ 재현 종료 코드 $code · $((end - start))초 · $(grep -m1 '^사고 ' "$part" || grep -vE '^\s*$' "$part" | tail -3 | tr '\n' ' ')"
  fi
  rm -f "$part"
  if [ -s "$DETAIL" ]; then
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
[ -x "$NOTIFY" ] && "$NOTIFY" "repro:$NAME" "$OUT"
return "$STATUS"
}
main "$@"
exit $?
