// 배포 실행기의 node 몫 — scripts/deploy/run.sh가 부름(결정 D-045 K5)
//   node scripts/deploy/main.mjs <env | prod | check> [꼴] — 문제가 있으면 종료 1
import { checkDeploy } from "./check.mjs"
import { report } from "./common.mjs"
import { deployEnv } from "./env.mjs"
import { deployProd } from "./prod.mjs"

const [what, mode] = process.argv.slice(2)
let bad = 0
try {
  bad =
    what === "env"
      ? await deployEnv()
      : what === "prod"
        ? await deployProd()
        : what === "check"
          ? await checkDeploy(mode)
          : report("배포 실행기", [
              `할 일을 모름(${what}) — env · prod · check`,
            ])
} catch (e) {
  // 자세한 것(원인 · 스택)은 stderr — 실행기 기록 파일에 남음
  console.error(e, /** @type {Error} */ (e)?.cause ?? "")
  bad += report("배포 실행기", [
    `멈춤: ${String(/** @type {Error} */ (e)?.message ?? e).split("\n")[0]}`,
  ])
}
// 브라우저 · 서버 핸들이 남아도 끝나게
process.exit(bad ? 1 : 0)
