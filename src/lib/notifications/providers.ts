export type ProviderResult =
  | { status: "sent"; messageId: string }
  | { status: "skipped"; reason: string }
  | { status: "retry"; errorCode: string }
  | { status: "failed"; errorCode: string }
  | { status: "unknown"; errorCode: string };

type Fetcher = typeof fetch;

export async function sendResendEmail(input: {
  apiKey?: string;
  from?: string;
  to: string;
  subject: string;
  html: string;
  idempotencyKey: string;
  fetcher?: Fetcher;
  timeoutMs?: number;
}): Promise<ProviderResult> {
  if (!input.apiKey || !input.from) return { status: "skipped", reason: "resend_not_configured" };
  try {
    const response = await (input.fetcher ?? fetch)("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": input.idempotencyKey,
      },
      body: JSON.stringify({ from: input.from, to: [input.to], subject: input.subject, html: input.html }),
      signal: AbortSignal.timeout(input.timeoutMs ?? 12_000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const errorCode = `resend_http_${response.status}`;
      return response.status === 429 || response.status >= 500
        ? { status: "retry", errorCode }
        : { status: "failed", errorCode };
    }
    // The provider idempotency key makes a retry safe if the response body
    // is incomplete after the provider accepted the request.
    if (typeof data.id !== "string") return { status: "retry", errorCode: "resend_response_missing_id" };
    return { status: "sent", messageId: data.id };
  } catch {
    return { status: "retry", errorCode: "resend_transport_error" };
  }
}

export async function sendTermiiSms(input: {
  apiKey?: string;
  senderId?: string;
  to: string;
  message: string;
  fetcher?: Fetcher;
  timeoutMs?: number;
}): Promise<ProviderResult> {
  if (!input.apiKey || !input.senderId) return { status: "skipped", reason: "termii_not_configured" };
  if (!/^[A-Za-z0-9]{1,11}$/.test(input.senderId)) return { status: "skipped", reason: "termii_sender_id_invalid" };
  try {
    const response = await (input.fetcher ?? fetch)("https://api.ng.termii.com/api/sms/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: input.apiKey,
        to: input.to,
        from: input.senderId,
        sms: input.message.slice(0, 918),
        type: "plain",
        channel: "generic",
      }),
      signal: AbortSignal.timeout(input.timeoutMs ?? 12_000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const errorCode = `termii_http_${response.status}`;
      if (response.status === 429) return { status: "retry", errorCode };
      if (response.status >= 500) return { status: "unknown", errorCode: "termii_server_outcome_unknown" };
      return { status: "failed", errorCode };
    }
    if (data.code !== "ok") return { status: "failed", errorCode: "termii_provider_rejected" };
    if (typeof data.message_id !== "string") return { status: "unknown", errorCode: "termii_response_missing_message_id" };
    return { status: "sent", messageId: data.message_id };
  } catch {
    // Termii does not provide a documented idempotency key for SMS sends.
    // An uncertain network outcome must be reconciled, not blindly retried.
    return { status: "unknown", errorCode: "termii_outcome_unknown" };
  }
}

export function normalizeNigerianPhone(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const phone = value.replace(/[\s\-()]/g, "");
  if (/^234\d{10}$/.test(phone)) return phone;
  if (/^\+234\d{10}$/.test(phone)) return phone.slice(1);
  if (/^0\d{10}$/.test(phone)) return `234${phone.slice(1)}`;
  return null;
}


/** Mailjet Send API v3.1; sender must be validated in the account.
 * No idempotency is assumed: ambiguous outcomes are never auto-retried. */
export async function sendMailjetEmail(input: { apiKey?: string; secretKey?: string; from?: string; to: string; subject: string; html: string; idempotencyKey: string; fetcher?: Fetcher; timeoutMs?: number }): Promise<ProviderResult> {
  if (!input.apiKey || !input.secretKey || !input.from) return { status: "skipped", reason: "mailjet_not_configured" };
  try {
    const auth = Buffer.from(`${input.apiKey}:${input.secretKey}`).toString("base64");
    const response = await (input.fetcher ?? fetch)("https://api.mailjet.com/v3.1/send", { method: "POST", headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" }, body: JSON.stringify({ Messages: [{ From: { Email: input.from, Name: "NetLodge" }, To: [{ Email: input.to }], Subject: input.subject, HTMLPart: input.html }] }), signal: AbortSignal.timeout(input.timeoutMs ?? 12_000) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { const errorCode = `mailjet_http_${response.status}`; if (response.status === 429) return { status: "retry", errorCode }; if (response.status >= 500) return { status: "unknown", errorCode: "mailjet_server_outcome_unknown" }; return { status: "failed", errorCode }; }
    const msg = Array.isArray(data.Messages) ? data.Messages[0] : null, recipient = Array.isArray(msg?.To) ? msg.To[0] : null;
    if (msg?.Status !== "success" || (typeof recipient?.MessageID !== "string" && typeof recipient?.MessageID !== "number")) return { status: "unknown", errorCode: "mailjet_response_unconfirmed" };
    return { status: "sent", messageId: String(recipient.MessageID) };
  } catch { return { status: "unknown", errorCode: "mailjet_outcome_unknown" }; }
}

/** 9bits SMS uses a stable Idempotency-Key; accepted means queued, not delivered. */
export async function sendNineBitsSms(input: { token?: string; senderId?: string; to: string; message: string; idempotencyKey: string; fetcher?: Fetcher; timeoutMs?: number }): Promise<ProviderResult> {
  if (!input.token || !input.senderId) return { status: "skipped", reason: "ninebits_not_configured" };
  if (!/^[A-Za-z0-9]{1,11}$/.test(input.senderId)) return { status: "skipped", reason: "ninebits_sender_id_invalid" };
  try {
    const response = await (input.fetcher ?? fetch)("https://api.9bits.net/ng/v1/sendsms", { method: "POST", headers: { Authorization: `Bearer ${input.token}`, "Content-Type": "application/json", "Idempotency-Key": input.idempotencyKey }, body: JSON.stringify({ from: input.senderId, to: [input.to], content: input.message.slice(0, 918) }), signal: AbortSignal.timeout(input.timeoutMs ?? 12_000) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { const errorCode = `ninebits_http_${response.status}`; return response.status === 429 || response.status >= 500 ? { status: "retry", errorCode } : { status: "failed", errorCode }; }
    if (typeof data.reference_id !== "string" || !data.reference_id) return { status: "retry", errorCode: "ninebits_response_missing_reference" };
    return { status: "sent", messageId: data.reference_id };
  } catch { return { status: "retry", errorCode: "ninebits_transport_error" }; }
}
