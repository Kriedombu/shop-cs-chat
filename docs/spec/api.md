# API 계약

요구: [README](README.md#요구-id). 모두 서버 하나(같은 출처 — 결정 D-002)에 있습니다. 세 갈래입니다.

1. **상담원 인박스**(`/api/inbox/*` · `/api/session` · `/api/push/*`): 세션 쿠키 `__Host-sid`로 인증
2. **위젯(방문자)**(`/embed.js` · `/w/<공개 식별자>` · `/api/w/*`): 방문자 토큰(`Authorization: Bearer`)으로 인증 · 되찾기 하나만 분할 쿠키(결정 D-004)
3. **모의 채널 웹훅**(`/hooks/*`): 서명(HMAC)으로 인증 · 모의 발신기는 서버 안

**응답 칸은 화면에 필요한 값만 싣습니다**(장부 C-023 · REQ-06). 아래 「응답」 칸이 계약이고, 시험 T-24가 실제 응답 칸이 이 표와 같은지 봅니다. 토큰 · 해시 · 비밀 값 · 모델에 보낸 지시문 · 내부 점수 · 원가는 어느 응답에도 없습니다(발급 응답의 토큰 한 칸만 예외).

## 공통 규칙

- **고객사는 서버가 정합니다** — 상담원은 세션, 방문자는 토큰이 묶인 대화, 웹훅은 훅 키. 본문 · 주소 · 머리글의 고객사 값은 읽지 않습니다(T-16)
- **상태를 바꾸는 요청**(POST — 이 API는 상태 변경에 POST만 씁니다)은 아래를 모두 지나야 합니다(결정 D-009)
  1. `Origin` 머리글이 **있고** 서버 출처(`APP_ORIGIN`)와 같음 — 없거나 다르면 403 `origin_rejected`(T-17 · T-18). 위젯 API도 같습니다(iframe 문서가 같은 출처라 위젯이 보내는 `Origin`은 서버 출처). 되찾기는 여기에 더해 전용 머리글 · 쿠키를 봅니다 — [되찾기](#되찾기)
  2. `Content-Type: application/json` — 아니면 415 `json_only`(T-19)
  3. 인증(상담원 세션 · 방문자 토큰) — 없으면 401 `unauthenticated` · 서버가 모르는 토큰(만료 · 없앰 포함)이면 401 `token_unknown`
  4. 빈도 한도 — 넘으면 429 `rate_limited` + `Retry-After`(T-57). 한도 값은 [README 정한 값](README.md#이-문서가-정한-값)
  5. 입력 검사 — 모르는 칸 · 틀린 꼴 · 길이 넘침 · 빈 글은 400 `invalid` + `fields`(칸 이름만)(T-58)
- **웹훅(`/hooks/*`)은 위 1 – 3의 예외입니다** — 바깥 채널이 보내는 요청이라 `Origin`이 없고, 인증은 세션 · 토큰이 아니라 서명입니다. 이 경로는 앱 공통 처리(JSON 해석 · `Origin` · `json_only` · 세션) **앞**에 따로 붙고 본문을 원문 바이트로 받습니다 — 검사 차례는 [웹훅 받기](#웹훅-받기)(README N53)
- 거절은 아무것도 바꾸지 않습니다(변경 0 · 이벤트 0)
- 내 고객사에 없는 것(다른 고객사의 대화 · 라벨 · 처리 건 · 입금 · 규칙)은 404 `not_found` — 남의 것인지 알리지 않습니다(T-14)
- 준비 끝 전에는 `/healthz` 말고 모두 503 `not_ready` + `Retry-After: 2`(결정 D-008)
- 응답과 서버 로그에 요청 ID(`x-request-id` — 없거나 꼴이 틀리면 서버가 만듦)를 답니다
- 오류 본문: `{ "error": "<오류 유형>", "message": "<화면 글>" }`(+ `fields` · `retryAfter`). 오류 유형 목록은 [예외 문서](exceptions.md)
- CORS는 열지 않습니다 — 어떤 응답에도 `Access-Control-Allow-*`가 없습니다(사전 요청에도 · T-39). **출처 확인은 인증이 아닙니다**: 브라우저 밖 프로그램은 `Origin`을 꾸밀 수 있으므로 빈도 한도 · 입력 검사 · 고객사 가리기 · 방문자 가리기를 서버가 따로 합니다(원문 4번 · T-40)
- 공통 보안 머리글(모든 HTML): `Content-Security-Policy`(스크립트 · 연결은 자기 출처만 · `object-src 'none'` · `base-uri 'none'`) · `X-Content-Type-Options: nosniff` · `Referrer-Policy: no-referrer`. 인박스 HTML은 `frame-ancestors 'none'`, 위젯 문서는 [고객사 목록](#위젯-문서)

## 상담원 로그인

`POST /api/session` — 데모 계정으로 로그인(REQ-02)

| 칸   | 값                                                                                                                                           |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 본문 | `{ "account": "agent-a" \| "agent-b" }`                                                                                                      |
| 처리 | 세션 토큰 = 암호용 난수 32바이트(base64url) · DB에는 SHA-256만 · **로그인마다 새 토큰**(들고 온 쿠키를 이어 쓰지 않음 — T-11) · 수명 12시간  |
| 성공 | 200 `{ "agent": { "name" }, "tenant": { "name" } }` + `Set-Cookie: __Host-sid=<토큰>; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=43200` |
| 거절 | 없는 계정 400 `invalid` · 빈도 429                                                                                                           |

- 로그인할 때 들고 온 쿠키가 살아 있는 세션이면 그 행은 지웁니다(같은 브라우저가 다른 고객사 계정으로 다시 로그인 — REQ-51). 지운 세션의 열린 스트림은 모두 닫습니다(다른 탭 포함 — 로그아웃과 같음 · T-206). 같은 계정의 다른 세션은 그대로입니다
- 서버 출처 `APP_ORIGIN`: 운영은 환경 변수로 꼭 줍니다(없으면 뜨지 않음 — 종료 1) · 로컬 기본 `http://localhost:<PORT>`. 빈도 한도의 주소는 `TRUST_PROXY`(앞에 선 프록시 수 · 기본 0)만큼 `X-Forwarded-For`에서 읽습니다

`POST /api/session/logout` — 그 세션 행만 지움 · 204 + 쿠키 지움(T-12)

`GET /api/session` — 지금 세션 · 200 `{ "agent": { "id", "name" }, "tenant": { "name" } }` · 없으면 401. `agent.id`는 화면이 본 상담원을 스트림에 실어 보내는 값(T-206)

## 문의 목록

`GET /api/inbox/conversations?status=&channel=&tag=&label=&cursor=`

- 거르기 값: `status` `waiting` · `in_progress` · `done` · `channel` `web` · `store` · `email` · `tag` [태그 값](data-model.md#자동-분류뒤-순서-12) · `label` 라벨 ID. 모르는 값은 400 · 거르기 값은 모두 함께 걸림
- `label`: 꼴(`l_` + base64url 10자)이 틀리면 400 `invalid` · 꼴은 맞는데 이 고객사 라벨이 아니면 404 `not_found`(남의 것인지 알리지 않음 · 결정 D-039 L12)
- 정렬: `last_message_at` 내림차순, 같으면 `id` 내림차순 · 한 쪽 50 · `cursor`는 서버가 준 불투명 글

응답 200

| 칸                      | 값                                                                       |
| ----------------------- | ------------------------------------------------------------------------ |
| `items[]`               | 대화 요약 — 아래                                                         |
| `items[].id`            | 대화 ID                                                                  |
| `items[].channel`       | `web` · `store` · `email`                                                |
| `items[].status`        | `waiting` · `in_progress` · `done`                                       |
| `items[].customer`      | 손님 표시(웹 채팅 「방문자 #<짧은 번호>」 · 스토어 · 이메일은 모의 이름) |
| `items[].preview`       | 마지막 글 앞 40자                                                        |
| `items[].lastMessageAt` | ISO 시각                                                                 |
| `items[].unread`        | 상담원이 아직 열지 않은 손님 글 수                                       |
| `items[].tag`           | 태그 값 · `null`(분류하는 중) · `"failed"`(분류하지 못함)                |
| `items[].labels[]`      | `{ id, name }`                                                           |
| `items[].needsReview`   | 웹훅 충돌이 풀리지 않았으면 `true`                                       |
| `nextCursor`            | 다음 쪽 · 없으면 `null`                                                  |

- 칸을 더하는 순서: `tag`는 B12 · `labels[]`는 B7 · `needsReview`는 B8 — 그 전 응답에는 이 칸이 없습니다(T-24는 순서마다 늘림). 거르기 값 `tag` · `label`도 그 순서가 더하고, 그 전에는 모르는 칸이라 400입니다
- 거르기 `tag`는 태그 값 열만 — 분류하는 중 · 실패는 거르기 값이 아님(결정 D-049 P9)
- `preview`는 마지막 글의 공백(줄바꿈 포함)을 한 칸으로 줄인 뒤 앞 40자(코드 포인트)입니다

인박스 화면은 이 목록을 부르지 않습니다 — [인박스 스트림](#인박스-스트림)의 스냅샷(그 고객사 대화 전부 · README N4)이 화면 서버 상태의 근원이고, 거르기 · 「더 보기」(50줄씩)는 화면이 스냅샷 상태 안에서 합니다(README N32). 이 API는 계약 · 시험 · 바깥 도구용으로 그대로 둡니다.

## 대화 상세

`GET /api/inbox/conversations/<id>` → 200

| 칸                         | 값                                                                                                     |
| -------------------------- | ------------------------------------------------------------------------------------------------------ |
| 요약 칸                    | 목록 `items[]`과 같음                                                                                  |
| `messages[]`               | `{ id, author: "customer" \| "agent" \| "auto", agentName, body, createdAt, viaSuggestion }` — 시간 순 |
| `messages[].viaSuggestion` | 상담원 글만 · `"as_is"` · `"edited"` · `null`                                                          |
| `order`                    | 연결된 주문([주문 정보](#주문-정보)) · 없으면 `null`                                                   |
| `review`                   | 풀리지 않은 충돌 `{ currentStatus, incomingStatus, version, receivedAt }` · 없으면 `null`(README N56)  |
| `webhookLog[]`             | 웹훅 문의만 · `{ eventId, version, status, result, receivedAt }` 받은 차례 · 최근 20(웹 채팅은 `[]`)   |
| `returns[]`                | 이 대화의 [처리 건](#처리-건) 요약 · 접수 차례(결정 D-050 R7)                                          |

열면 그 대화의 `unread`를 0으로 합니다(이벤트 `conversation.read` — 상담원 쪽만). 인박스 화면은 대화를 열 때 이 요청을 읽음 처리로만 부르고, 메시지 줄은 스트림 상태로 그립니다(응답의 메시지로 그리지 않음 — 스트림과 엇갈리지 않게 · README N32). 이미 0이면 바꾸지 않고 이벤트도 쓰지 않습니다. 칸을 더하는 순서: `returns[]`는 B13 · `order`는 B11 · `review` · `webhookLog[]`는 B8 — 그 전 응답에는 없습니다. `messages[].viaSuggestion`은 답변 후보(B6) 전에는 늘 `null`

## 답장

`POST /api/inbox/conversations/<id>/messages` — 본문 `{ "body", "clientId", "suggestion": { "runId", "index" } | null }`

- 같은 대화 · 같은 `clientId`가 다시 오면 처음 만든 메시지를 그대로 200으로 돌려줌(두 번 누름 · 다시 보내기 — T-22)
- `body`는 앞뒤 공백을 뺀 뒤 1 – 2,000자로 저장합니다
- `suggestion`(고른 답변 후보 — B6): `null` · 빠짐이면 후보 없이 보낸 글. 객체면 `runId`가 **같은 고객사 · 같은 대화 · 보내는 상담원**의 실행이고 결과가 `ok` · `partial`이며 그 `index` 후보가 있어야 합니다 — 아니면 400 `invalid_suggestion` · 변경 0(E66). 한 실행을 여러 번 써도 됩니다. 칸은 `runId` · `index` 둘뿐(모르는 칸이면 400)
- 「후보를 고쳐 보냄」은 **서버가 정합니다**: 저장할 글(앞뒤 공백 뺌)이 그 후보 글(앞뒤 공백 뺌)과 같으면 `via_suggestion = as_is` · 다르면 `edited` · `suggestion_run_id`를 함께 저장(README N39 — 화면이 보내는 값은 꾸밀 수 있음)
- 웹 채팅 대화의 `message.created`는 `scope = visitor`(방문자 스트림에도 감 — README N5)
- 처리: 한 트랜잭션에 메시지 + 대화 `last_message_at` · 상태(대기면 처리 중으로) + 이벤트(`message.created` · 필요하면 `conversation.status`)(REQ-14)
- 응답 201 `{ "message": <메시지 칸> }`
- 세대가 바뀐 뒤 옛 대화 ID로 보내면 404 — 화면은 [SC-3](screens.md#sc-3-대화-상세)대로 보내기를 막아 이 요청이 나가지 않습니다

## 상태

`POST /api/inbox/conversations/<id>/status` — 본문 `{ "status" }`

- 같은 상태면 200 `{ "changed": false }` · 변경 0 · 이벤트 0(T-23)
- 다르면 한 트랜잭션에 대화 상태 + 이벤트 `conversation.status` · 200 `{ "changed": true, "status" }`
- 상담원 변경에는 웹훅 버전이 없습니다. 그 뒤 오는 웹훅은 지금 상태 기준으로 [전이 표](data-model.md#웹훅-상태-전이-표와-충돌-규칙)를 탑니다(README N2)

## 라벨

- `GET /api/inbox/labels` → `{ "items": [{ id, name, count }] }` — 만든 차례(`created_at` · `id`) · `count`는 그 라벨이 달린 대화 수
- `POST /api/inbox/labels` `{ "name" }` → 201 `{ id, name }`(정리한 이름) · 한 트랜잭션에 라벨 + 이벤트 `label.created`
  - 이름 정리(README N45): NFC 정규화 → 앞뒤 공백 뺌 → 안쪽 거듭 공백을 한 칸 → 1 – 20자(코드 포인트) · 제어 문자 · 줄바꿈이 있으면 400 `invalid`
  - 같은 이름(정리한 뒤 소문자로 견줌 — 고유 색인이라 동시에 만들어도 하나만) 409 `duplicate` · 고객사 30개가 이미 있으면 409 `limit` `{ scope: "tenant" }`
- `POST /api/inbox/conversations/<id>/labels` `{ "add": [...], "remove": [...] }` — **바꿀 것만** 보냅니다(README N46 · 결정 D-039 L1). 서버가 지금 달린 집합에 `add`를 더하고 `remove`를 뺀 결과를 씁니다 — 다른 탭이 그사이 바꾼 라벨을 지우지 않고, 같은 요청을 다시 보내도 결과가 같습니다
  - 두 칸 모두 라벨 ID 배열(없으면 빈 배열로 봄) · 합쳐 1 – 30개 · 두 칸에 같은 ID · 한 칸 안 겹침 · 꼴이 틀린 ID는 400 `invalid`
  - 대화 · 라벨 ID 가운데 하나라도 이 고객사에 없으면 404 `not_found` · 변경 0(T-14)
  - 결과가 5개를 넘으면 409 `limit` `{ scope: "conversation" }` · 변경 0
  - 결과가 지금과 같으면 200 `{ "changed": false, "labels" }` · 변경 0 · 이벤트 0(상태 바꾸기 T-23과 같은 꼴)
  - 다르면 한 트랜잭션에 대화 라벨 행 + 이벤트 `conversation.labels` · 200 `{ "changed": true, "labels" }`
  - `labels`는 `[{ id, name }]` — 대화에 단 차례(T-87)
- 빈도 한도: 라벨 만들기와 대화 라벨 바꾸기를 한 통으로 세션마다 1분 30번(README 정한 값)
- 라벨 지우기 · 이름 바꾸기 · 색 고르기는 없습니다(원문 7번에 없음)

## 답변 후보

`POST /api/inbox/conversations/<id>/suggestions` — 본문 `{}` (REQ-17)

- 처리 순서: 빈도 한도(상담원마다 1분 10번 — 실패도 셈 · 429는 기록 안 함) → 같은 고객사 대화인지(아니면 404) → 모드 → 모델 호출(**트랜잭션 밖**) → 꼴 검사 → `suggestion_run` · `suggestion` 기록 한 트랜잭션(실패도 `result = failed` · `error_type`으로 기록) → 응답. 이벤트는 쓰지 않습니다(받은 상담원만 봄 — 보낸 글은 `message.created`로 감)
- 모델에 보내는 것: 고정 지시문 + 그 대화의 최근 메시지 20개(글쓴이 손님 · 상담원 · 자동 · 글) + 고객사 표시 이름 · 채널. 내부 메모 · 다른 대화 · 주문 금액 · 연락처 · 세션 값은 보내지 않습니다. 지시문 · 원본 응답은 저장 · 응답 · 로그에 없습니다(README N41)
- 모드: `AI_MODE`가 없으면 모의(대화 내용에서 정해진 규칙으로 — 같은 내용이면 같은 후보 · README N40) · `AI_MODE=live` + 서버 키(`ANTHROPIC_API_KEY`)면 실제 호출 · 공개 배포는 늘 모의(원문 2장 5번) — `NODE_ENV=production`에서 `AI_MODE=live`면 서버가 뜨지 않습니다(종료 1 · README N38)
- 실제 호출: 모델 `claude-opus-5-5` · effort `low` · 구조화된 출력(JSON 스키마 — 칸 `direct` · `empathy` · `clarify` 글 하나씩) · 거절 때 서버 쪽 대체 모델(`fallbacks: "default"`) · 시간 한도 30초 · SDK 재시도 0(한 번 누름 = 한 번 호출 — 다시는 상담원이)
- 꼴 검사: 칸마다 앞뒤 공백을 뺀 글이 1 – 2,000자이고 앞 칸과 같지 않아야 통과. 통과 셋 → `partial: false` · 1 – 2 → 온 것만 `partial: true`(E63) · 0 → 502(E62)
- 응답 200

| 칸        | 값                                                                           |
| --------- | ---------------------------------------------------------------------------- |
| `runId`   | 후보 실행 ID(보낼 때 함께 보냄)                                              |
| `mode`    | `mock` · `live`                                                              |
| `items[]` | `{ index: 0 \| 1 \| 2, approach: "direct" \| "empathy" \| "clarify", body }` |
| `partial` | 셋 중 일부만 만들었으면 `true`                                               |

- 실패 — **모의 후보로 바꾸지 않습니다**(T-84):

| 까닭                                                                                                              | 응답                 | `error_type`                                                                              |
| ----------------------------------------------------------------------------------------------------------------- | -------------------- | ----------------------------------------------------------------------------------------- |
| 실제 모드인데 키 없음 · 키가 틀림(401) · 권한 없음(403)                                                           | 503 `ai_unavailable` | `no_key` · `auth`                                                                         |
| 시간 넘김(30초)                                                                                                   | 504 `ai_timeout`     | `timeout`                                                                                 |
| 한도(429) · 과부하(529) · 그 밖 5xx · 연결 실패 · 거절(`stop_reason: "refusal"`) · 잘림(`max_tokens`) · 꼴 통과 0 | 502 `ai_failed`      | `rate_limit` · `overloaded` · `server` · `connection` · `refusal` · `truncated` · `shape` |

- 보내기는 [답장](#답장)으로 — 후보를 고르기만 해서는 아무것도 보내지 않습니다(T-82)

## 주문 정보

- 대화 상세 · 인박스 스냅샷 대화의 `order` 칸: `{ orderNo, items: [{ name, qty }], amount, paymentStatus, shippingStatus, orderedAt }` · 연결이 없으면 `null` — 원가 · 수수료 · 내부 메모 · 주문자 표기 없음(T-130 · 장부 C-023)
  - `paymentStatus`: `paid` · `awaiting_deposit` · `refunded` · `shippingStatus`: `preparing` · `shipping` · `delivered` · `returning` · 배송 정보가 아직 없으면 `null`(화면 「배송 정보가 아직 없습니다」 — 결정 D-048 O2)
  - 목록 요약(`items[]`)에는 없습니다
- `POST /api/inbox/conversations/<id>/order` `{ "orderNo" }`(1 – 32자 · 영문 · 숫자 · `-`) — 웹 채팅 · 이메일 대화에 주문 연결(T-131)
  - 내 고객사에 없는 번호면 404 `not_found` · 연결하지 않음(E70 — 다른 고객사 주문도 같음)
  - 스토어 대화면 409 `store_order` · 변경 0(E90 — 스토어 문의의 주문은 웹훅이 보낸 번호로만 · D-048 O3)
  - 이미 그 주문이면 200 `{ "changed": false, "order" }` · 이벤트 0 · 다른 주문이면 바꿔 이음(다시 연결 — 끊기는 없음 · O4) · 바뀌면 한 트랜잭션에 대화 칸 + 이벤트 `conversation.order` · 200 `{ "changed": true, "order" }`
- 모의 스토어 문의는 새 문의를 만드는 웹훅 본문의 `orderNo`로 저절로 연결됩니다(내 고객사 주문에 없으면 연결 없이 들어옴). 이메일 웹훅에는 `orderNo` 칸이 없습니다(있으면 400 — [웹훅 받기](#웹훅-받기) · 상담원이 연결 · README N7)

## 자동 분류

- 따로 부르는 API는 없습니다 — 새 문의(위젯 새 대화 · 스토어 · 이메일 새 문의 웹훅)가 커밋되면 서버가 트랜잭션 밖에서 분류하고 결과를 이벤트 `conversation.tag`로 냅니다([데이터 모델](data-model.md#자동-분류뒤-순서-12) · 결정 D-049)
- 모드는 [답변 후보](#답변-후보)와 같습니다: 모의(낱말 규칙 — 앞 차례부터 처음 맞는 것 · 같은 글이면 같은 태그 · T-132) · 실제(같은 모델 · 구조화된 출력 — 태그 값 열 중 하나 · 지시문 `src/server/ai/tag-prompt.txt` · 대화 글은 데이터로 감쌈)
- 모델에 보내는 것: 고객사 표시 이름 · 채널 · 제목(스토어 · 이메일) · 첫 손님 글 — 손님 표시 이름 · 주문 번호는 보내지 않음
- 실제 모드 실패(키 없음 · 시간 넘김 · 거절 · 잘림 · 열 밖 값 · 모델 오류)는 `tag: "failed"` · 모의로 바꾸지 않음 · 다시 분류는 없음(E64 · T-133) · 로그 `tag.failed`에 까닭(글 · 지시문은 싣지 않음)

## 처리 건

- 처리 건 요약(목록 · 이벤트 · 스냅샷의 대화 `returns[]`): `{ id, no, kind, orderNo, stage, amountDue, reconResult, product, customer, conversationId, createdAt, updatedAt, version }` — `no`는 고객사 안 표시 번호(화면 「RT-0001」) · `kind` `exchange` · `return` · `refund` · `stage`는 [단계 표](data-model.md#교환--환불--수거뒤-순서-13)의 키 · `reconResult` `matched` · `amount_mismatch` · `missing` · `null`(대조 안 함 · 7일 안 기다림 — [판정](data-model.md#입금-대조뒤-순서-13)) · `product`는 주문 첫 상품 이름(둘 이상이면 「외 N」) · `customer`는 원래 대화의 손님 표시 이름(결정 D-050 R8)
- `GET /api/inbox/returns?stage=` → `{ items: [요약…] }` — 그 고객사 처리 건 전부(접수 최근 차례) · `stage`는 단계 키 하나(없으면 전부 · 모르는 값 400). 화면이 20줄씩 나눔(가정 A4)
- `GET /api/inbox/returns/<id>` → 요약 + `reason` · `history[] { kind: "stage" | "link", stage, agentName, depositAmount, at }`(옛것 차례 · `agentName` null은 모의 은행 · `depositAmount`는 잇기만) · `pickup { status: "before" | "waiting" | "done" }`(모의 수거 — 단계에서 계산: 접수 전 · 수거 요청 기다림 · 수거 완료 뒤 완료 · 거절이면 거절 때 단계로) · `deposit { id, amount, depositorLabel, at, link } | null`(짝 입금 — 이어진 것 · 「맞음」 · 「금액 다름」의 짝) · `order { orderNo, items, amount, paymentStatus, orderedAt, address }` · `channel`(원래 대화 채널) · `next[]`(지금 옮길 수 있는 단계 — 화면 단추) · 다른 고객사 · 없는 ID는 404
- `POST /api/inbox/returns` `{ conversationId, kind, orderNo, reason, amountDue }` → 201 `{ case: 요약 }` — `reason` 1 – 500자 · `amountDue` 0 – 10,000,000 정수(원) · 없는 · 다른 고객사 대화 · 주문은 404 · 같은 주문에 끝나지 않은 처리 건이 있으면 409 `open_case_exists` + `caseId` · `no`(T-134)
- `POST /api/inbox/returns/<id>/stage` `{ stage, version }` → 200 `{ case: 요약 }` — 단계 표의 「됨」만 · 표 밖은 409 `stage_not_allowed` · `version`이 지금과 다르면 409 `version_conflict` · 입금 기다림 → 끝인데 대조가 「맞음」이 아니면 409 `deposit_required` — 409 셋 모두 지금 `stage` · `version`을 함께 줌(T-134 · 결정 D-050 R3). 입금 기다림에 들어가면 같은 트랜잭션에 모의 입금(R5) · 끝으로 옮길 때 「맞음」 짝을 고정(`link = auto` — R4)
- 쓰기 셋(접수 · 단계 · 손 연결)은 한 통 빈도 한도(세션마다 1분 30번 — 라벨과 같은 값 · 429)

## 입금 대조

- `GET /api/inbox/deposits` → `{ rows: [{ deposit: { id, amount, depositorLabel, depositedAt, link } | null, case: { id, no, kind, amountDue, stage, customer, orderNo } | null, result }], summary: { matched, amount_mismatch, missing, unowned } }` — 한 줄은 입금 하나와 짝 처리 건 하나(한 표 — 와이어프레임 W6-1). 「입금 없음」 줄은 `deposit` null · 「주인 없는 입금」 줄은 `case` null · 결과가 없는 처리 건(7일 안 기다림)은 줄 없음 · `summary`는 결과마다 `{ count, amount }` · `result` `matched` · `amount_mismatch` · `missing` · `unowned`. 차례: 입금 · 처리 건 시각 최근 차례
- `POST /api/inbox/deposits/<id>/link` `{ caseId }` → 200 `{ deposit, case: 요약 }` — 손으로 이어 붙임(`link = manual` · 결과 「맞음」 · 이력 줄) · 입금이나 처리 건이 이미 이어졌으면 409 `already_linked` · 처리 건이 입금 기다림이 아니면 409 `stage_not_allowed` · 다른 고객사 · 없는 입금 · 처리 건 ID는 404 · 이벤트 `deposit.updated` + `return.updated`(T-135 · 결정 D-050 R6)

## 자동 답변

- `GET /api/inbox/auto-replies` → `{ items: [{ id, name, intentExamples, body, enabled, sentCount }] }`
- `POST /api/inbox/auto-replies` `{ name, intentExamples, body, enabled }` → 201 · 20개 넘음 409 `limit`
- `POST /api/inbox/auto-replies/<id>` `{ name?, intentExamples?, body?, enabled? }` → 200
- `GET /api/inbox/auto-replies/history?cursor=` → `{ items: [{ at, conversationId, ruleName, result: "sent" | "no_match" | "failed", mode }], nextCursor }`
- 판정은 웹 채팅 손님 글이 저장된 **뒤**, 트랜잭션 밖에서 합니다. 맞으면 둘째 트랜잭션에 자동 답 메시지 + 이력 + 이벤트. 실패하면 보내지 않고 이력에 `failed`(T-137)

## Web Push(뒤 순서 15)

- `GET /api/push/key` → `{ publicKey }`(VAPID 공개 키 · 서버에 키가 없으면 503 `push_unavailable`)
- `POST /api/push/subscribe` `{ endpoint, keys: { p256dh, auth } }` → 201 `{ "restored": <이 세션에 앞선 구독이 없었고 이 브라우저가 구독을 들고 있었으면 true> }` — 같은 endpoint면 바꿔 씀(T-139)
- `POST /api/push/unsubscribe` `{ endpoint }` → 204
- 알림 본문: `{ type: "conversation.created" | "message.created", conversationId, title }` — 글 내용은 앞 40자만 · TTL 60초. 보내기는 커밋 뒤 트랜잭션 밖 · 실패한 구독(404 · 410)은 지움

## SSE 공통

| 항목                  | 값                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 꼴                    | `text/event-stream` · `Cache-Control: no-store` · 이벤트마다 `id: <세대>-<순번>` · `event: <종류>` · `data: <JSON>`                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 이벤트 ID             | [이벤트 기록](data-model.md#이벤트-기록) — 마지막 `-`로 갈라 (세대, 순번) · 순번은 수로 견줌                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 처음 · 무효 ID        | `event: snapshot` + `id: <기준 ID>` 하나 → 그 뒤 이벤트(결정 D-006)                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 잇는 순서             | ① 실시간 구독을 먼저 붙여 모아 둠 ② 한 읽기 트랜잭션에서 (ID 확인 + 저장분) 또는 (스냅샷 + 기준 ID) ③ 저장분 보냄 ④ 모아 둔 것 중 마지막으로 보낸 순번보다 큰 것만 보냄 ⑤ 그 뒤 실시간                                                                                                                                                                                                                                                                                                                                                       |
| 모아 두기             | 연결마다 256 — 넘치거나 구독이 끊기면 잇지 않고 `snapshot`을 다시 보냄                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 스냅샷 다시 주는 조건 | [예외 E40 – E44](exceptions.md#sse--이벤트-id) — 세대 다름 · 보존 기간보다 오래됨 · 서버에 없음 · 마지막 순번보다 큼 · 꼴이 틀림                                                                                                                                                                                                                                                                                                                                                                                                             |
| 거름                  | ID의 유효 · 보존은 이벤트 기록 **전체** 기준으로 보고, 보낼 이벤트만 보는 사람으로 거름(상담원 = 고객사 · 방문자 = 그 대화의 `visitor` 범위 이벤트)                                                                                                                                                                                                                                                                                                                                                                                          |
| 연결 유지             | 10초마다 — 상담원(인박스): 이름 있는 이벤트 `event: ping` · `data: {}`(ID 없음 — `EventSource`는 주석 줄을 알리지 않아 감시가 볼 수 없음 · HTML 표준) · 방문자(위젯 — `fetch`로 읽음): 주석 `: ping`. 받는 쪽은 25초 넘게 아무것도 안 오면(핑 포함) 끊김으로 봄(README N33) — 서버를 깨워 두는 수단이 아님(원문 9번)                                                                                                                                                                                                                         |
| 다시 붙기             | 인박스: `retry: 2000` + 브라우저 기본 `EventSource`(`Last-Event-ID` 자동) — 25초 감시에 걸리거나 bfcache에서 돌아오면 화면이 닫고 새로 엶(새 연결은 ID가 없어 스냅샷 · 빠짐 없음) · 200이 아닌 응답(브라우저가 다시 붙지 않음)이면 `GET /api/session`으로 까닭을 물어 401은 로그인으로 · 세션의 상담원이 화면이 본 상담원과 다르면(409) 쪽을 새로 읽음(T-206) · 503은 「준비 중」 · 그 밖은 위젯과 같은 늘려 가는 간격으로 새로 엶 · 실패가 일곱 번 이어지면 「실시간 연결이 되지 않습니다」(README N36) · 위젯: [위젯 스트림](#위젯-스트림) |
| 화면 규칙             | 같은 이벤트 ID는 한 번만 그림 · 세대가 지금 화면과 다른 이벤트는 그리지 않음 · `snapshot`을 받으면 서버에서 온 상태를 통째로 바꿈(쓰던 글은 따로 둠) · 반쪽으로 끝난 스냅샷은 쓰지 않음                                                                                                                                                                                                                                                                                                                                                      |

이벤트 종류(`data` 칸은 화면에 필요한 값만)

| 종류                   | 보는 사람       | `data`                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `snapshot`             | 상담원 · 방문자 | 상담원: `{ generation, aiMode, labels: [{ id, name }], conversations: [대화 요약 + messages + order + review + webhookLog + returns] }`(`returns`는 그 대화의 처리 건 요약 — 옆 칸 「처리 건」 카드 · 결정 D-050 R7)(`aiMode` `mock` · `live` — 대화 머리 「모의 분류」 · 결정 D-049 P7)(`labels`는 고객사 라벨 전부 · 만든 차례 — README N47 · 대화마다 달린 라벨은 요약의 `labels[]`) · 방문자: `{ generation, conversation: { id, messages } }` |
| `label.created`        | 상담원          | `{ id, name }`                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `conversation.created` | 상담원          | 대화 요약 + `order`(새 스토어 문의가 웹훅 주문 번호로 이어졌으면 그 주문 · 없으면 `null` — B11)                                                                                                                                                                                                                                                                                                                                                    |
| `message.created`      | 상담원 · 방문자 | `{ conversationId, message }` — 방문자에게는 `viaSuggestion` 칸 없음                                                                                                                                                                                                                                                                                                                                                                               |
| `conversation.status`  | 상담원          | `{ conversationId, status }`                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `conversation.read`    | 상담원          | `{ conversationId }`                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `conversation.labels`  | 상담원          | `{ conversationId, labels }` — 바뀐 뒤 전부(`[{ id, name }]` · 단 차례)                                                                                                                                                                                                                                                                                                                                                                            |
| `conversation.tag`     | 상담원          | `{ conversationId, tag }` — 분류가 끝남(`tag`는 태그 값 · 실패면 `"failed"` — 결정 D-049)                                                                                                                                                                                                                                                                                                                                                          |
| `conversation.order`   | 상담원          | `{ conversationId, order }` — 상담원이 이음(웹훅의 저절로 연결은 `conversation.created`의 `order`)                                                                                                                                                                                                                                                                                                                                                 |
| `conversation.review`  | 상담원          | `{ conversationId, review }`(충돌 생김 · 겹친 충돌로 바뀜 — 새 `review` · 풀림 `null` — README N56)                                                                                                                                                                                                                                                                                                                                                |
| `webhook.logged`       | 상담원          | `{ conversationId, eventId, version, status, result, receivedAt }` — 대화가 있는 웹훅 기록마다 하나(같은 이벤트 W01은 기록이 없어 이벤트도 없음 · 대화가 없는 기록은 대화가 생길 때 스냅샷 · 상세로 — README N55)                                                                                                                                                                                                                                  |
| `return.updated`       | 상담원          | `{ conversationId, case }` — 처리 건 요약(접수 · 단계 바꿈 · 손 연결 · 대조 결과가 바뀐 쓰기)                                                                                                                                                                                                                                                                                                                                                      |
| `deposit.updated`      | 상담원          | `{ deposit: { id, amount, depositorLabel, depositedAt, link, caseId } }` — 모의 입금이 들어옴 · 손 연결 · 끝낼 때 짝 고정                                                                                                                                                                                                                                                                                                                          |

## 인박스 스트림

`GET /api/inbox/stream?agent=<상담원 ID>` — 쿠키 세션 · `Last-Event-ID`(브라우저가 붙임) · `agent`는 화면이 그릴 때 본 상담원(`GET /api/session`의 `agent.id`). 세션이 없으면 401(스트림을 열지 않음). `agent`가 세션의 상담원과 다르면 409 `session_changed`(스트림을 열지 않음 — 다른 탭에서 다른 계정으로 다시 로그인해 쿠키가 바뀜 · E17 · T-206). 세션이 스트림 도중 끝나면(로그아웃 · 다른 계정으로 다시 로그인) 서버가 그 세션의 열린 스트림을 모두(다른 탭 포함) 닫습니다 — 다시 붙는 요청은 새 쿠키로 와서 401 · 409를 받거나(다른 상담원) 같은 상담원이면 `Last-Event-ID`로 이어집니다.

## 위젯 문서

- `GET /embed.js` — 공용 스크립트(고객사마다 같음) · `Cache-Control: public, max-age=300`. 하는 일: `data-widget` 값으로 iframe 주소 `/w/<공개 식별자>#o=<바깥 페이지 출처>`를 만들어 끼움(sandbox `allow-scripts allow-same-origin allow-forms` — 결정 D-007) · 여닫기 · [위젯 메시지](#위젯-메시지postmessage). iframe을 끼운 뒤 10초 안에 `scs:ready`가 안 오면 여는 단추를 숨김(허용 목록 밖 · 서버 닿지 않음 — E20). 조각(`#`)은 서버로 가지 않음. 여는 단추는 iframe 안에 그리고(바깥 CSS가 닿지 않음 — T-31), iframe 크기는 `scs:resize`의 폭 · 높이를 바깥 화면 크기 안으로 줄여 씀 — 바깥 화면이 위젯 칸보다 좁으면 화면 전체(360 전체 폭 · 위젯은 iframe 폭이 연 칸보다 좁고 닫힘 칸보다 넓으면 테두리 · 여는 단추 없이 화면을 채움 — 연 직후 바깥이 크기를 바꾸기 전 닫힘 폭에서는 창 꼴 그대로), 낮기만 하면 높이만 화면 높이로 줄임(창 안 메시지 흐름이 스크롤). `scs:ready` 전에는 크기 0(README N31 · 결정 D-036)
- `GET /w/<공개 식별자>` — iframe 문서(T-38 · T-55)
  - 없는 공개 식별자 404
  - 머리글: `Content-Security-Policy: frame-ancestors <그 고객사의 허용 출처 목록>; …` · `Cache-Control: no-store` · `Referrer-Policy: no-referrer` · `X-Content-Type-Options: nosniff`
  - 문서 안에 그 고객사의 허용 출처 목록(공개 값)을 실어 iframe이 `event.origin`과 견줌
  - 허용 출처: 고객사마다 쇼핑몰 출처 목록(환경 변수 `SHOP_ORIGINS_A` · `SHOP_ORIGINS_B` — 띄어 쓴 출처 목록 · 로컬 기본은 [README N16](README.md#이-문서에서-새로-고른-것)에서 잰 주소 `http://shop-a.localhost:4311` · `http://shop-b.localhost:4312`)
  - 준비 끝 전에는 `/embed.js` · `/w/`도 503(결정 D-008 그대로) — 위젯 「준비 중」은 문서가 뜬 뒤 API가 503을 받을 때

## 위젯 메시지(postMessage)

| 방향          | 종류(`type`) | 칸                                                                                              | 받는 쪽 확인                                                                           |
| ------------- | ------------ | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 바깥 → iframe | `scs:open`   | 없음                                                                                            | `event.origin`이 허용 목록 · `event.source === window.parent` · 꼴 `{ v: 1, type }`    |
| 바깥 → iframe | `scs:close`  | 없음                                                                                            | 같음                                                                                   |
| iframe → 바깥 | `scs:ready`  | 없음                                                                                            | `embed.js`: `event.origin`이 서버 출처 · `event.source`가 자기가 끼운 iframe의 창 · 꼴 |
| iframe → 바깥 | `scs:resize` | `{ state: "closed" \| "open", width, height }`(정수 CSS 픽셀 1 – 4000 — 위젯이 자기 칸을 잰 값) | 같음                                                                                   |
| iframe → 바깥 | `scs:unread` | `{ count }`(0 – 99)                                                                             | 같음                                                                                   |

- 보낼 때 받는 쪽 출처를 정확히 적습니다 — iframe은 확인한 바깥 출처, `embed.js`는 서버 출처. `*`를 쓰지 않습니다(T-36)
- iframe이 바깥 출처를 아는 법: 주소 조각 `#o=<출처>`가 허용 목록에 있고, `location.ancestorOrigins`가 있는 브라우저면 그 첫 값과도 같을 때만 그 출처를 「확인한 바깥 출처」로 둡니다. 맞지 않으면 `scs:ready`를 보내지 않습니다(→ 단추 숨김). 조각은 꾸밀 수 있으나 `frame-ancestors`가 목록 밖 페이지를 막으므로, 목록 안 다른 쇼핑몰 출처를 적어도 메시지가 그 페이지에 닿지 않을 뿐입니다(README N29)
- 표에 없는 종류 · 칸이 더 있거나 틀린 꼴 · `v`가 다른 메시지는 버립니다(T-35). 토큰 · 대화 내용 · 공개 식별자 바꾸기는 어느 종류에도 없습니다

## 위젯 대화

`POST /api/w/<공개 식별자>/conversations` — 새 대화(토큰 없이 되는 유일한 쓰기 · T-43)

| 칸   | 값                                                                                                                                                                                                                                                                                                                                                                             |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 본문 | `{ "body", "clientId" }` — 첫 글                                                                                                                                                                                                                                                                                                                                               |
| 처리 | 방문자 · 토큰 · 대화 · 메시지 · 이벤트(`conversation.created` · `message.created`)를 한 트랜잭션. 방문자: 그 고객사의 유효한 `Authorization: Bearer` 토큰이 함께 오면 그 토큰의 방문자, 없거나 서버가 모르는 토큰이면 새 방문자, 다른 고객사의 유효한 토큰이면 404(T-41 · README N28). 토큰은 대화마다 새로 · 암호용 난수 32바이트 · DB에는 해시만(T-51) · 되찾기 값도 늘 새로 |
| 성공 | 201 `{ "conversationId", "token", "message" }` + 되찾기 쿠키 `Set-Cookie: __Host-scs_rv=<되찾기 값>; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=604800`                                                                                                                                                                                                     |
| 거절 | 없는 공개 식별자 404 · 빈도 429 · 고객사 대화 수 상한 429 `tenant_full`                                                                                                                                                                                                                                                                                                        |

- **토큰이 실리는 곳은 이 응답과 되찾기 응답의 본문뿐**입니다. 다른 응답 · 주소 · 로그 · SSE 이벤트 · 바깥 페이지로 가는 메시지에는 넣지 않습니다(T-50)
- 위젯은 토큰을 `localStorage`(쇼핑몰 사이트별로 분할됨)에 둡니다. 저장소를 쓸 수 없으면 메모리에만 두고 [SC-8.2](screens.md#sc-8--sc-81--sc-82--sc-83-위젯) 「저장소 막힘」을 보입니다(T-52)

`POST /api/w/conversations/<id>/messages` — `Authorization: Bearer <토큰>` · 본문 `{ "body", "clientId" }`

- 성공: 201 `{ "message" }`(같은 `clientId`면 200 처음 것) · `message` = `{ id, author, agentName, body, createdAt }`(인박스 메시지 칸에서 `viaSuggestion`만 뺌 — 스트림 `message.created` · 스냅샷의 메시지와 같은 칸 · 손님 글은 `author: "customer"` · `agentName: null`) · 손님 글은 `unread`를 하나 올림
- 토큰 없음 401 `unauthenticated`(E30)

- 토큰이 이 대화의 것이 아니면 404(남의 대화가 있는지 알리지 않음 — T-42) · 서버가 모르는 토큰이면 401 `token_unknown`(서버가 다시 뜸 · 되찾기로 바뀜 — T-49 · T-54)
- 같은 `clientId` 두 번 → 처음 것 · 완료된 대화면 상태를 대기로 돌림(이벤트 `conversation.status`)
- 커밋 뒤 트랜잭션 밖에서 자동 답변 판정(B14) · 첫 글이면 자동 분류(B12)

## 위젯 스트림

`GET /api/w/stream` — `Authorization: Bearer <토큰>` · `Last-Event-ID` 머리글(스크립트가 직접 실음)

- `fetch`로 읽는 스트림입니다(결정 D-004 — 브라우저 기본 `EventSource`는 머리글을 싣지 못함). 그래서 한 번 쓰는 표가 필요 없습니다(원문 4번 「표를 골랐을 때만」의 시험은 해당 없음)
- 끊기면 1 · 2 · 4 · 8 · 15초(최대) ±20%로 다시 붙고, 마지막으로 받은 ID를 `Last-Event-ID`로 보냅니다(T-78). 401 `token_unknown`이면 다시 붙지 않고 [되찾기](#되찾기)로
- 보내는 이벤트: 그 토큰의 대화의 `visitor` 범위 이벤트만(README N5). 다른 방문자 · 고객사의 이벤트 ID를 보내도 그 이벤트는 오지 않습니다(T-44 · T-72)

## 되찾기

`POST /api/w/<공개 식별자>/recover` — 저장소가 지워져 토큰이 없을 때 한 번(결정 D-004)

| 칸   | 값                                                                                                                                                                      |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 조건 | `Origin`이 서버 출처 · 전용 머리글 `X-SCS-Recover: 1` · 쿠키 `__Host-scs_rv` · 본문 `{}`(JSON)                                                                          |
| 처리 | 쿠키 값의 해시로 방문자를 찾아 **그 방문자의 가장 최근 대화**에 새 토큰을 주고 옛 토큰은 없앰(한 트랜잭션) · 되찾기 쿠키도 새 값으로                                    |
| 성공 | 200 `{ "conversationId", "token" }` + 새 `Set-Cookie`                                                                                                                   |
| 거절 | `Origin`이 서버 출처가 아님 · 전용 머리글 없음 403 `origin_rejected`(T-53) · 쿠키 없음 · 서버가 모름 404 `not_found` → 위젯은 「대화가 복구되지 않았습니다」 · 빈도 429 |

- 쿠키를 받는 곳은 이 요청 하나뿐입니다. 다른 위젯 API는 쿠키를 읽지 않습니다(CSRF는 이 요청만 막으면 됨 — 결정 D-004)
- 되찾기는 같은 토큰에 한 번입니다 — 스트림과 보내기가 함께 401 `token_unknown`을 받아도 요청은 하나이고 둘이 같은 결과를 씁니다. 되찾는 사이 토큰이 바뀌었으면(「새 대화로 보내기」로 새 대화가 생김 · 창을 열 때의 되찾기) 늦게 온 결과로 지금 토큰을 지우거나 덮지 않고, 「대화가 복구되지 않았습니다」로 되돌리지도 않습니다(T-49 · 결정 D-043)
- 잃은 토큰은 401을 받은 요청이 실제로 쓴 토큰입니다 — 되찾은 뒤에 늦게 온 옛 토큰의 401은 같은 되찾기 결과를 쓰고(그 글은 새 토큰으로 다시) 새 토큰으로 다시 되찾지 않습니다. 토큰이 없을 때 토큰을 정하는 일(첫 글의 새 대화 · 창을 열 때의 되찾기)은 하나씩이고, 그동안 보내는 글은 끝나기를 기다려 정해진 토큰으로 갑니다 — 첫 글 둘이 대화 둘로 갈리지 않고, 되찾는 동안 보낸 첫 글은 되찾은 대화로 갑니다(T-59)

## 웹훅 받기

`POST /hooks/<채널>/<훅 키>` — 채널 `store` · `email` · 훅 키는 고객사마다 하나(공개 식별자와 다른 값 · 시드 고정 `seed-data.json` — 주소에 실리므로 비밀이 아니고, 인증은 서명입니다)

| 칸     | 값                                                                                                                                                                                                                                                                                                                                                        |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 머리글 | `X-Signature: t=<보낸 시각 · 10진 초>,v1=<64자 소문자 16진 HMAC-SHA256(비밀, "<t>.<원문 본문 바이트>")>` · `Content-Type: application/json`                                                                                                                                                                                                               |
| 본문   | `{ "eventId", "inquiryId", "version", "status": "waiting" \| "in_progress" \| "done", "sentAt", "customer": { "name" }, "subject", "body"?, "orderNo"? }` — 칸 꼴은 아래 · 64KB 이하                                                                                                                                                                      |
| 확인   | 이 차례로 보고 처음 틀린 것에서 멈춥니다 · **아무것도 바꾸지 않음**(`webhook_event`에도 없음): ① 채널 · 훅 키 → 고객사(없으면 404 `not_found`) ② 원문 바이트 64KB(넘으면 413 `payload_too_large`) ③ 서명 400 `signature_invalid`(T-96 · T-102) ④ `t`가 지금 ±300초 안 — 아니면 400 `timestamp_out_of_range`(T-98) ⑤ JSON · 칸 400 `invalid_payload`(T-97) |
| 처리   | [판정 규칙 W01 – W06](data-model.md#웹훅-상태-전이-표와-충돌-규칙)을 한 쓰기 트랜잭션에(웹훅 기록 + 문의 상태 · 메시지 + 충돌 + 이벤트) · 응답은 커밋 뒤                                                                                                                                                                                                  |
| 성공   | 200 `{ "result": "applied" \| "stale" \| "same" \| "conflict" \| "not_allowed" }` · 처리한 이벤트 ID가 다시 오면(W01) **처음 응답 본문 그대로** + `X-Webhook-Replay: 1`(README N3 · N59 · T-91)                                                                                                                                                           |
| 거절   | 위 확인 · 새 문의(「없음 → 대기」)인데 고객사 대화가 1,000개면 429 `tenant_full`(기록 0 — 상한이 풀린 뒤 같은 이벤트를 다시 보내면 처리 · 이미 있는 문의의 상태 이벤트는 받음 · T-57)                                                                                                                                                                     |

서명 확인(README N53)

- 머리글 꼴이 `t=<1 – 12자리 수>,v1=<64자 16진>`(쉼표 하나 · 이 차례 · 공백 없음)이 아니면 `signature_invalid` — 서버 오류(500)로 가지 않습니다
- `v1`을 32바이트로 바꾸고, 같은 비밀로 `"<t>.<원문 바이트>"`의 HMAC-SHA256(32바이트)을 계산해 `crypto.timingSafeEqual`로 견줍니다(길이는 꼴 검사가 32로 맞춰 둠 — 길이가 다르면 이 함수가 던짐). JSON을 해석한 뒤 다시 직렬화한 글로 계산하지 않습니다 — 공백 · 칸 차례가 달라져 정상 웹훅도 거절됩니다(T-102)
- 시각은 서명을 확인한 뒤에 봅니다(`t`는 서명에 들어 있어 꾸밀 수 없음)

칸 꼴(⑤ — 모르는 칸이 있어도 400)

| 칸              | 꼴                                                                                                                         |
| --------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `eventId`       | 1 – 64자 `[A-Za-z0-9_-]`                                                                                                   |
| `inquiryId`     | 1 – 64자 `[A-Za-z0-9_-]` — 고객사 · 채널 안에서 바깥 문의 하나(대화 `external_id`)                                         |
| `version`       | 정수 1 – 1,000,000,000                                                                                                     |
| `status`        | `waiting` · `in_progress` · `done`                                                                                         |
| `sentAt`        | ISO 시각 글(기록용 — 허용 시차는 머리글 `t`로 봄)                                                                          |
| `customer.name` | 1 – 60자(앞뒤 공백 뺀 뒤)                                                                                                  |
| `subject`       | 1 – 200자(앞뒤 공백 뺀 뒤)                                                                                                 |
| `body`          | 1 – 2,000자(앞뒤 공백 뺀 뒤) — **새 문의(「없음 → 대기」)에서만 필수** · 그 밖은 있으면 손님 추가 글(README N54)           |
| `orderNo`       | `store`만 · 1 – 32자 `[A-Za-z0-9-]` · `email`에 있으면 400 — 새 문의일 때 그 고객사 주문이면 연결([주문 정보](#주문-정보)) |

- 비밀은 고객사 × 채널마다 하나 · 환경 변수(`WEBHOOK_SECRET_<고객사>_<채널>` — 예 `WEBHOOK_SECRET_A_STORE`)가 없으면 뜰 때 암호용 난수 32바이트로 만듦(README N14 — 발신기가 같은 서버라 바깥에 줄 필요가 없음) · 로그 · 응답 · 화면 문서 · 스냅샷에 싣지 않음(T-103)
- 응답을 쓰기 전에 커밋합니다 — 커밋 뒤 응답이 가지 않으면 발신 쪽이 다시 보내고 W01로 버려집니다(T-100)
- 같은 이벤트 둘이 함께 와도 「이벤트 ID 찾기 → 판정 → 기록」이 한 쓰기 트랜잭션(`BEGIN IMMEDIATE`)이라 차례로 지나고, 둘째는 W01입니다. 기본 키 (`tenant_id`, `channel`, `event_id`)가 뒤를 받칩니다(E59)
- 이 데모의 웹훅은 모두 [모의 발신기](#모의-발신기)가 보냅니다 — 화면의 「모의 채널 사고」 표시는 그래서 늘 붙습니다

## 모의 발신기

로그인한 상담원만(REQ-21 · SC-7 · 세션 없음 401). 발신기는 바깥 채널 흉내이고, 바깥 상태는 **복사본**(`mock_outbox` — README N15 · 장부 C-026)에만 둡니다. 복사본의 버전 · 상태는 인박스 표에서 읽지 않습니다 — `conversationId`만 결과 링크를 위해 고객사 · 채널 · 문의 ID로 찾아 싣습니다(README N58).

`GET /api/inbox/mock-channel` → 200 `{ "items": [...] }` — 이 고객사의 복사본 전부 · 마지막으로 반영된 차례(새것 먼저)

| 칸                       | 값                                                                                                                                                                                                                                 |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `items[].channel`        | `store` · `email`                                                                                                                                                                                                                  |
| `items[].inquiryId`      | 바깥 문의 ID                                                                                                                                                                                                                       |
| `items[].subject`        | 제목                                                                                                                                                                                                                               |
| `items[].customer`       | 손님 이름                                                                                                                                                                                                                          |
| `items[].version`        | 복사본 버전                                                                                                                                                                                                                        |
| `items[].status`         | 복사본 상태                                                                                                                                                                                                                        |
| `items[].conversationId` | 그 문의의 대화 ID · 없으면 `null`                                                                                                                                                                                                  |
| `items[].scenarios`      | `{ advance, replay, stale, conflict, not_allowed }` — 각 `{ ok, reason }` · `reason`은 `ok: false`일 때 `"version_one"`(버전 1이라 거꾸로 보낼 버전이 없음) · `"not_done"`(완료가 아니라 전이 표 밖을 만들 수 없음), 아니면 `null` |

`POST /api/inbox/mock-channel/send`

| 칸   | 값                                                                                                                                                                                                                                                                                        |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 본문 | `{ "channel": "store" \| "email", "scenario": "new" \| "advance" \| "replay" \| "stale" \| "conflict" \| "not_allowed", "inquiryId"? }` — `new`는 `inquiryId` 없음 · 그 밖은 꼭 있음(이 고객사 · 채널 복사본에 있는 것)                                                                   |
| 처리 | 복사본에서 이벤트를 만들고 서명해 **HTTP로** 자기 서버의 [웹훅 주소](#웹훅-받기)에 보냄(트랜잭션 밖) — 주소는 서버가 듣는 되돌이 주소 `http://127.0.0.1:<듣는 포트>`(앞단 프록시를 돌지 않음) · 시간 한도 5초 · 같은 고객사 · 채널 · 문의는 프로세스 안에서 한 줄 차례(README N58)        |
| 성공 | 200 `{ "scenario", "inquiryId", "eventId", "version", "status", "result", "replayOf", "conversationId" }` — 웹훅이 200이면. `result`는 웹훅 응답의 결과, 재전송 머리글(`X-Webhook-Replay: 1`)이 오면 `"duplicate"`이고 `replayOf`에 처음 응답의 결과(그 밖은 `null` — README N59)         |
| 거절 | 세션 없음 401 · 본문 꼴 400 `invalid` · 모르는 `inquiryId` 404 · 보낼 수 없는 시나리오 409 `scenario_not_applicable` + `reason` · 빈도 429 `rate_limited` · 웹훅이 200이 아니면 그 상태 코드와 오류 본문 그대로(예: 429 `tenant_full`) · 연결 실패 · 5초 넘김 502 `mock_send_failed`(E67) |

시나리오가 만드는 이벤트(글은 `seed-data.json`의 모의 글 묶음을 채널마다 돌려 씀 — 실제 상표 없음)

| 시나리오      | 이벤트 ID     | 버전          | 상태                                                                        | 글(`body`)                          | 기대 결과                                                             |
| ------------- | ------------- | ------------- | --------------------------------------------------------------------------- | ----------------------------------- | --------------------------------------------------------------------- |
| `new`         | 새            | 1             | `waiting`                                                                   | 첫 글                               | `applied`                                                             |
| `advance`     | 새            | 복사본 + 1    | 대기 → 처리 중 → 완료 → 대기 차례의 다음                                    | 「대기로」면 추가 글 · 그 밖은 없음 | `applied`                                                             |
| `replay`      | 마지막 그대로 | 마지막 그대로 | 마지막 그대로                                                               | 마지막 그대로(같은 바이트)          | `duplicate`(`replayOf` = 처음 결과)                                   |
| `stale`       | 새            | 복사본 − 1    | 복사본 그대로                                                               | 없음                                | `stale`                                                               |
| `conflict`    | 새            | 복사본 그대로 | 복사본 다음 차례의 상태(복사본과 다름)                                      | 없음                                | `conflict`(상담원이 이미 그 상태로 바꿨으면 `same` — README N2 · N58) |
| `not_allowed` | 새            | 복사본 + 1    | 처리 중(복사본이 완료일 때만 — 전이 표에서 빈 칸은 「완료 → 처리 중」 하나) | 없음                                | `not_allowed`                                                         |

- `stale`은 복사본 버전이 2 이상일 때만, `not_allowed`는 복사본이 완료일 때만 됩니다. 아니면 409 `scenario_not_applicable`(화면은 그 시나리오를 비활성 + 까닭 — E58)
- 서명 틀림 · 칸 빠짐 · 오래된 시각은 화면 시나리오가 아니라 서버 시험이 직접 만듭니다(T-96 – T-98)
- 웹훅이 `applied`가 아니면 복사본을 바꾸지 않습니다 — `replay`는 늘 마지막으로 반영된 이벤트를 다시 보냅니다
- 빈도 한도: 보내기만 상담원마다 1분 30번(목록은 세지 않음)
- 받은 결과를 그대로 보입니다. 기대 결과는 상담원이 상태를 바꾸지 않았을 때의 것입니다 — 화면 시나리오 설명에 적음

## 준비 문

`GET /healthz` — 준비 끝 전 503(`{ state: "filling", generation, commit }` + `Retry-After`) · 뒤 200(`{ state: "ready", generation, commit }`)(결정 D-008) · `commit`은 도는 커밋(Render 기본 환경 변수 `RENDER_GIT_COMMIT` · 로컬 `null` — 배포 뒤 확인이 HEAD와 견줌 · 결정 D-045)

## 시험 손잡이

시험이 늦음 · 실패를 주입하는 환경 변수입니다. `NODE_ENV=production`이면 읽지 않습니다(T-06). 옛 꼴 빨강 · 새 꼴 초록을 보는 데 씁니다.

| 손잡이                       | 값                     | 하는 일                                                                                                                                                                                                                                                                                                                                        | 쓰는 시험             |
| ---------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| `SCS_FAULT_FILL`             | `fail` · `hold:<파일>` | 시드 채우기 실패 · 파일이 생길 때까지 붙잡음(B1)                                                                                                                                                                                                                                                                                               | T-01 T-04             |
| `SCS_FAULT_SNAPSHOT_HOLD`    | `hold:<파일>`          | 스냅샷 읽기 트랜잭션 안에서 붙잡음                                                                                                                                                                                                                                                                                                             | T-66                  |
| `SCS_FAULT_READ_GATE`        | `gate:<파일>`          | 파일이 있는 동안 구독한 뒤 · 읽기 트랜잭션을 열기 전에서 붙잡음(그사이 쓴 글이 모아 둔 것과 읽은 것 양쪽에 듦)                                                                                                                                                                                                                                 | T-112                 |
| `SCS_FAULT_SNAPSHOT_GATE`    | `gate:<파일>`          | 파일이 있는 동안 스냅샷 읽기 트랜잭션 안에서 붙잡음(화면 시험이 고른 때에 열린 스트림만 — 처음부터 붙잡는 `SCS_FAULT_SNAPSHOT_HOLD`와 짝)                                                                                                                                                                                                      | T-110                 |
| `SCS_FAULT_REPLAY_SLOW`      | 밀리초                 | 저장분 보내기 사이마다 늦춤                                                                                                                                                                                                                                                                                                                    | T-68                  |
| `SSE_BUFFER`                 | 수                     | 모아 두는 크기                                                                                                                                                                                                                                                                                                                                 | T-69                  |
| `EVENT_RETENTION_MS`         | 밀리초                 | 보존 기간                                                                                                                                                                                                                                                                                                                                      | T-63                  |
| `EVENT_PRUNE_MS`             | 밀리초                 | 보존 정리 간격(기본 1분 — 결정 D-037)                                                                                                                                                                                                                                                                                                          | T-63                  |
| `SCS_FAULT_STREAM_DROP`      | `hold:<파일>`          | 파일이 생기면 열린 스트림을 모두 끊고 파일을 지움(서버 · 세대는 그대로 — 결정 D-037)                                                                                                                                                                                                                                                           | T-61 T-78 T-80        |
| `STREAM_RETRY_SCALE`         | 0 초과 1 이하          | 다시 붙기 간격 배수(위젯 문서 · 인박스 문서에 `data-retry-scale`로 실음 — 「연결하지 못했습니다」까지 약 1분을 시험이 짧게)                                                                                                                                                                                                                    | T-06 T-70 T-78 T-141  |
| `SCS_FAULT_PRUNE_BETWEEN`    | `1`                    | ID 확인과 저장분 읽기 사이에 보존 정리를 한 번 돌림(보존 기간을 0으로 보고 그때까지 생긴 것을 모두 지움 — 옛 꼴: 두 읽기로 나눴을 때 빨강)                                                                                                                                                                                                     | T-74                  |
| `SCS_FAULT_EVENT_INSERT`     | 이벤트 종류            | 그 종류의 이벤트 기록 INSERT를 실패시킴                                                                                                                                                                                                                                                                                                        | T-75                  |
| `SCS_FAULT_WEBHOOK_MID`      | `1`                    | 웹훅 기록 INSERT 뒤 · 문의 변경 전에 실패                                                                                                                                                                                                                                                                                                      | T-99                  |
| `SCS_FAULT_WEBHOOK_DROP`     | `1`                    | 커밋 뒤 응답을 쓰지 않고 연결을 끊음                                                                                                                                                                                                                                                                                                           | T-100                 |
| `SCS_FAULT_SNAPSHOT_CUT`     | `1`                    | 스냅샷 이벤트를 반쯤 쓴 뒤 연결을 끊음                                                                                                                                                                                                                                                                                                         | T-79                  |
| `ANTHROPIC_BASE_URL`         | 주소                   | 실제 모드 모델 호출을 시험의 가짜 모델 서버(`test/helpers/fake-anthropic.mjs`)로 — 늦게 · 401 · 429 · 500 · 529 · 거절 · 잘림 · 꼴 일부를 냄. SDK의 오류 분류 · 시간 한도 길을 그대로 지남(결정 D-038 — 옛 `SCS_FAULT_AI`를 바꿈). SDK가 읽는 변수라 운영에서도 막지 않음 — 운영은 늘 모의라 호출 자체가 없음                                  | T-83 T-84 T-133 T-137 |
| `AI_TIMEOUT_MS`              | 밀리초                 | 모델 호출 시간 한도(기본 30,000 — 시험이 시간 넘김을 짧게)                                                                                                                                                                                                                                                                                     | T-84                  |
| `SCS_WIDGET_OPEN_LIMIT`      | 수                     | 위젯 새 대화 · 되찾기 빈도 한도(IP마다 1분 · 기본 10)를 바꿈 — 한 서버에서 새 대화를 많이 여는 화면 시험이 한 1분 창에 몰려 429가 나지 않게(결정 D-043 · 한도 동작은 T-57이 기본값으로)                                                                                                                                                        |
| (앱 손잡이 없음 — 시험 앞단) | —                      | 잠듦 모사는 앱 손잡이가 아니라 시험 앞단 `test/helpers/sleep-proxy.mjs`가 함: 실제 서버 프로세스 앞에서 요청을 넘기고, 들어오는 요청이 정한 시간 없으면 열린 연결을 끊거나(끊음 꼴) 조용히 멈추고(조용함 꼴) 서버 프로세스를 끝냄 → 다음 요청이 새 프로세스를 띄움(새 세대 · 새 파일 · 준비 전 503 — README N62 · 옛 `SCS_FAULT_SLEEP`을 바꿈) | T-115                 |
