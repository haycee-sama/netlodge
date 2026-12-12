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
