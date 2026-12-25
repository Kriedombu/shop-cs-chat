#!/usr/bin/env bash
# 사람이 돌리는 배포 실행기 — pnpm deploy:env · pnpm deploy:prod · pnpm check:deploy <꼴>(순서 B10 · 결정 D-045 K5)
#   env    배포 환경 확인(CLI 로그인 · Render 서비스 · Dockerfile ENV · 로컬 Docker 컨테이너)
#   prod   🛑 첫 배포 승인(M7) 뒤에만 — 서버(Render) + 쇼핑몰 둘(Vercel)
#   check  before · after · restart · redeploy · sleep · local(scripts/deploy/check.mjs)
#   요약 .test-tmp/<이름>.txt — 판정(맨 위) · 작업 트리 지문 · ✓ · ✗ 줄 · 자세히는 .log
#   끝나면(통과 · 실패 · 중단) 알림 한 번(~/.claude/hooks/notify-done.sh — 없으면 건너뜀)
#   출력에 메일 · Render 토큰 꼴은 node 쪽(sh.mjs mask)이 가린 뒤 찍음 — 바깥 명령의 원래 출력은 요약에 넣지 않음
set -uo pipefail
# 전체를 main 안에 — bash가 끝까지 읽은 뒤 돌므로 도는 동안 이 파일이 바뀌어도 엉뚱한 줄이 돌지 않음
main() {
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
# shellcheck source=../lib/runner.sh
source "$ROOT/scripts/lib/runner.sh"
WHAT="${1:-}"
MODE="${2:-}"
case "$WHAT" in
  env) NAME="deploy-env" ;;
  prod) NAME="deploy-prod" ;;
  check) NAME="check-deploy-${MODE:-없음}" ;;
  *) echo "쓰는 법: run.sh <env | prod | check> [꼴]"; exit 2 ;;
esac
OUT_DIR="${DEPLOY_OUT_DIR:-$ROOT/.test-tmp}" # 시험(test/unit/deploy-runner.test.mjs)은 임시 폴더로
OUT="$OUT_DIR/$NAME.txt"
LOG="$OUT_DIR/$NAME.log"
DETAIL="$OUT_DIR/$NAME-detail.txt"
mkdir -p "$OUT_DIR"
cd "$ROOT"
export NO_COLOR=1 FORCE_COLOR=0
: > "$LOG"
: > "$OUT"
rm -f "$DETAIL"
say() { echo "$*" | tee -a "$OUT"; }
STOP=0
STATUS=0

say "shop-cs-chat $NAME · $(date '+%Y-%m-%d %H:%M:%S %Z') · $(git rev-parse --short HEAD 2>/dev/null || echo '커밋 없음')$(git diff --quiet HEAD -- . 2>/dev/null || echo ' + 커밋 안 한 변경') · 트리 $(fingerprint)"
T0=$(date +%s)

# 시작 전 짧은 확인(몇 초) — Node 판 · 쓸 명령 · (env) Docker에 닿음. 실패면 긴 단계로 들어가지 않음
NEED="render"
case "$WHAT" in
  env) NEED="render vercel gh docker" ;;
  prod) NEED="render vercel gh git" ;;
esac
[ "$WHAT $MODE" = "check local" ] && NEED=""
PRE=$(node scripts/lib/preflight.mjs deploy 2>&1)
if [ $? != 0 ]; then
  STOP="시작 전 확인"
  say "✗ 시작 전 확인: $(echo "$PRE" | head -3 | tr '\n' ' ')"
fi
for c in $NEED; do
  if [ "$STOP" = 0 ] && ! command -v "$c" > /dev/null 2>&1; then
    STOP="시작 전 확인"
    say "✗ 시작 전 확인: 명령 $c 없음"
  fi
done
if [ "$STOP" = 0 ] && [ "$WHAT" = env ] && ! timeout 20 docker info > /dev/null 2>&1; then
  STOP="시작 전 확인"
  say "✗ 시작 전 확인: Docker에 닿지 않음 — Docker Desktop을 켠 뒤 다시"
fi

if [ "$STOP" = 0 ]; then
  # 브라우저를 띄우는 꼴은 기계 자물쇠(scripts/lib/runner.sh — 데모 A와 같은 파일)를 쥐고
  case "$WHAT $MODE" in
    "check after" | "check restart" | "check redeploy" | "check sleep" | "check local")
      browser_lock
      [ "$BROWSER_LOCK_WAITED" != 0 ] && say "· 기계 자물쇠를 ${BROWSER_LOCK_WAITED}초 기다림"
      ;;
  esac
  echo "… $NAME 도는 중 — $(date +%H:%M:%S) 시작 · 멈추려면 Ctrl-C(끊고 「중단」으로 요약 · 알림)"
  part="$OUT_DIR/$NAME-step.log"
  start=$(date +%s)
  export DEPLOY_OUT="$DETAIL"
  watch_run "$part" node scripts/deploy/main.mjs "$WHAT" $MODE
  code=$?
  end=$(date +%s)
  cat "$part" >> "$LOG"
  if [ "$code" = 99 ]; then
    STOP="$NAME"
    say "✗ $NAME 중단 · $((end - start))초 — 남은 일을 못 쓰게 하는 실패: $FATAL_LINE"
  elif [ "$code" = 0 ]; then
    say "✓ $NAME $((end - start))초"
  else
    STATUS=1
    say "✗ $NAME 종료 코드 $code · $((end - start))초"
  fi
  rm -f "$part"
  if [ -f "$DETAIL" ]; then
    say ""
    cat "$DETAIL" >> "$OUT"
    rm -f "$DETAIL"
  elif [ "$code" != 0 ] && [ "$code" != 99 ]; then
    # 요약 줄을 하나도 못 씀(시작하자마자 멈춤) — 출력 끝을 붙임
    # 메일 · Render 토큰 꼴은 가림(sh.mjs mask와 같은 꼴 — 알림에 붙는 요약에 들어가므로)
    tail -n 15 "$LOG" | sed -E 's/[[:alnum:]._+-]+@[[:alnum:]-]+(\.[[:alnum:]-]+)+/<메일>/g; s/rnd_[A-Za-z0-9]{8,}/<토큰>/g; s/^/    /' | tee -a "$OUT"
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
[ -x "$NOTIFY" ] && "$NOTIFY" "$NAME" "$OUT"
exit "$STATUS"
}
main "$@"
exit $?
