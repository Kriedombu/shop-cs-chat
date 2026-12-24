// 시험이 웹훅을 보내는 곳 — 비밀은 실행마다 무작위(createSecrets — 환경 변수 없음) · 서명은 서버와 같은 함수
//   payload()는 이 시험만의 이벤트 ID · 문의 ID(표지 — 시험 위생 ⑨)로 새 이벤트를 만든다
import { SEED, TENANTS } from "../../src/server/seed.js"
import {
  createSecrets,
  secretKey,
  signatureHeader,
} from "../../src/server/webhook.js"
import { newId } from "../../src/server/ids.js"

/** 실행마다 새 비밀(고객사 × 채널) */
export const randomSecrets = () => createSecrets(TENANTS)

/**
 * @typedef {{ eventId?: string, inquiryId?: string, version?: number, status?: "waiting" | "in_progress" | "done", sentAt?: string, customer?: { name: string }, subject?: string, body?: string, orderNo?: string }} Payload
 * @param {Payload} [o]
 */
export function payload(o = {}) {
  return {
    eventId: o.eventId ?? newId("e"),
    inquiryId: o.inquiryId ?? newId("q"),
    version: o.version ?? 1,
    status: o.status ?? "waiting",
    sentAt: o.sentAt ?? new Date().toISOString(),
    customer: o.customer ?? { name: "시험 손님" },
    subject: o.subject ?? "시험 문의",
    ...("body" in o
      ? o.body === undefined
        ? {}
        : { body: o.body }
      : { body: "시험 첫 글입니다." }),
    ...(o.orderNo ? { orderNo: o.orderNo } : {}),
  }
}

/**
 * 웹훅 보내기 — raw를 주면 그 바이트 그대로 · signature로 머리글을 바꾸고 · t로 보낸 시각(초)을 바꾼다
 * @param {{ base: string }} app
 * @param {import("../../src/server/webhook.js").Secrets} secrets
 * @typedef {{ tenant?: "a" | "b", channel?: "store" | "email", body?: unknown, raw?: string | Buffer, t?: number, signature?: string | null, key?: string, secret?: Buffer }} HookOpts
 * @param {HookOpts} o
 */
export function sendHook(app, secrets, o = {}) {
  const tenant = o.tenant ?? "a"
  const channel = o.channel ?? "store"
  const raw = o.raw ?? JSON.stringify(o.body ?? payload())
  const t = o.t ?? Math.floor(Date.now() / 1000)
  const secret =
    o.secret ?? /** @type {Buffer} */ (secrets.get(secretKey(tenant, channel)))
  /** @type {Record<string, string>} */
  const headers = { "content-type": "application/json" }
  const sig =
    o.signature === undefined ? signatureHeader(secret, t, raw) : o.signature
  if (sig !== null) headers["x-signature"] = sig
  return fetch(`${app.base}/hooks/${channel}/${o.key ?? SEED.hooks[tenant]}`, {
    method: "POST",
    headers,
    body: typeof raw === "string" ? raw : new Uint8Array(raw),
  })
}
