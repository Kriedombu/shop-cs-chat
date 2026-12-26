#!/usr/bin/env bash
# 사람이 돌리는 실제 모드 확인 — pnpm suggest:live(순서 B6 · 계획 3-E · 결정 D-038 A13)
#   시험 T-86 · T-209(test/live/suggest-live.test.mjs)를 실제 모델로: 답장 후보 — 시드 대화 셋에 한 번씩 · 자동 분류 — 새 문의 다섯에 한 번씩 · 수 센트(추정)
#   키 파일: 기본 ~/.config/shop-cs-chat/ai.env(한 줄 ANTHROPIC_API_KEY=… · 사람이 만듦) · 다른 파일이면 SCS_AI_ENV=<파일>
#     이 스크립트는 파일을 읽지 않는다 — 있는지만 보고 `node --env-file`로 시험 프로세스에만 넘긴다(세션도 열지 않음)
#   요약 .test-tmp/suggest-live.txt — 판정(맨 위) · 작업 트리 지문 · 걸린 시간 · 토큰 · 후보 글(사람이 접근이 다른지 판정) · 분류 기대 → 받은 값(사람이 맞는지 판정)
#   출력 · 요약에서 sk-ant-로 시작하는 낱말은 가림 · 끝나면(통과 · 실패 · 중단) 알림 한 번(~/.claude/hooks/notify-done.sh — 없으면 건너뜀)
set -uo pipefail
# 전체를 main 안에 — bash가 끝까지 읽은 뒤 돌므로 도는 동안 이 파일이 바뀌어도 엉뚱한 줄이 돌지 않음
main() {
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=lib/runner.sh
source "$ROOT/scripts/lib/runner.sh"
OUT_DIR="${SUGGEST_OUT_DIR:-$ROOT/.test-tmp}" # 시험(test/unit/suggest-live.test.mjs)은 임시 폴더로
OUT="$OUT_DIR/suggest-live.txt"
LOG="$OUT_DIR/suggest-live.log"
DETAIL="$OUT_DIR/suggest-live-detail.txt"
KEY_FILE="${SCS_AI_ENV:-$HOME/.config/shop-cs-chat/ai.env}"
mkdir -p "$OUT_DIR"
cd "$ROOT"
export NO_COLOR=1 FORCE_COLOR=0
: > "$LOG"
: > "$OUT"
rm -f "$DETAIL"
# sk-ant-로 시작하는 낱말 가림(키가 오류 글 등에 섞여도 요약 · 기록 · 알림에 남지 않게)
mask() { sed -E 's/sk-ant-[A-Za-z0-9_-]+/sk-ant-(가림)/g'; }
say() { echo "$*" | mask | tee -a "$OUT"; }
STOP=0
STATUS=0

say "shop-cs-chat suggest:live · $(date '+%Y-%m-%d %H:%M:%S %Z') · $(git rev-parse --short HEAD 2>/dev/null || echo '커밋 없음')$(git diff --quiet HEAD -- . 2>/dev/null || echo ' + 커밋 안 한 변경') · 트리 $(fingerprint)"
T0=$(date +%s)

# 시작 전 짧은 확인 — 키 파일이 있는지(열지 않음) · Node 판 · 시험 포트 빔. 실패면 모델을 부르지 않음
if [ ! -f "$KEY_FILE" ]; then
  STOP="시작 전 확인"
  say "✗ 시작 전 확인: 키 파일이 없습니다 — $KEY_FILE(한 줄 ANTHROPIC_API_KEY=… · 다른 파일이면 SCS_AI_ENV)"
else
  PRE=$(node scripts/lib/preflight.mjs server 2>&1)
  if [ $? != 0 ]; then
    STOP="시작 전 확인"
    say "✗ 시작 전 확인: $(echo "$PRE" | head -3 | tr '\n' ' ')"
  fi
fi

if [ "$STOP" = 0 ]; then
  echo "… T-86 · T-209 실제 호출 도는 중 — $(date +%H:%M:%S) 시작 · 멈추려면 Ctrl-C(끊고 「중단」으로 요약 · 알림)"
  part="$OUT_DIR/suggest-live-step.log"
  start=$(date +%s)
  export SUGGEST_LIVE_OUT="$DETAIL"
  watch_run "$part" node --env-file="$KEY_FILE" --test --test-reporter=spec --test-timeout=180000 test/live/suggest-live.test.mjs
  code=$?
  end=$(date +%s)
  mask < "$part" >> "$LOG"
  if [ "$code" = 99 ]; then
    STOP="T-86 · T-209"
    say "✗ T-86 · T-209 중단 · $((end - start))초 — 남은 일을 못 쓰게 하는 실패: $FATAL_LINE"
  elif [ "$code" = 0 ]; then
    say "✓ T-86 · T-209 $((end - start))초"
  else
    STATUS=1
    say "✗ T-86 · T-209 종료 코드 $code · $((end - start))초"
    grep -vE "^\s*$" "$part" | grep -E "✖|Error|assert|AssertionError|expected|actual|[0-9]{3} " | head -15 | sed 's/^/    /' | mask | tee -a "$OUT"
  fi
  rm -f "$part"
  if [ -f "$DETAIL" ]; then
    say "후보 글 · 분류(사람 판정 — 세 접근이 정말 다른지 · 분류가 맞는지):"
    mask < "$DETAIL" | tee -a "$OUT"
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
} | mask > "$OUT.new" && mv "$OUT.new" "$OUT"
echo "결과 파일: $OUT"
NOTIFY="$HOME/.claude/hooks/notify-done.sh"
[ -x "$NOTIFY" ] && "$NOTIFY" "suggest:live" "$OUT"
exit "$STATUS"
}
main "$@"
exit $?
