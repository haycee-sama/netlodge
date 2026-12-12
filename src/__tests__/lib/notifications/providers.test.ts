import { describe, expect, it, vi } from "vitest";
import { normalizeNigerianPhone, sendResendEmail, sendTermiiSms } from "@/lib/notifications/providers";

function response(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("notification provider adapters", () => {
  it("does not call Resend when credentials are missing", async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(sendResendEmail({
      to: "user@example.com", subject: "Test", html: "Test", idempotencyKey: "evt-email", fetcher,
    })).resolves.toEqual({ status: "skipped", reason: "resend_not_configured" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("sends a deterministic idempotency key to Resend", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response(200, { id: "re_123" }));
    const result = await sendResendEmail({
      apiKey: "test-key", from: "notifications@example.com", to: "user@example.com",
      subject: "Booking confirmed", html: "Confirmed", idempotencyKey: "outbox-1-email", fetcher,
    });
    expect(result).toEqual({ status: "sent", messageId: "re_123" });
    const init = fetcher.mock.calls[0][1] as RequestInit;
    expect(new Headers(init.headers).get("Idempotency-Key")).toBe("outbox-1-email");
  });

  it("retries transient Resend provider outages", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response(503, { message: "unavailable" }));
    await expect(sendResendEmail({
      apiKey: "test-key", from: "notifications@example.com", to: "user@example.com",
      subject: "Test", html: "Test", idempotencyKey: "outbox-2-email", fetcher,
    })).resolves.toEqual({ status: "retry", errorCode: "resend_http_503" });
  });

  it("does not call Termii without provider credentials", async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(sendTermiiSms({ to: "2348031234567", message: "Test", fetcher }))
      .resolves.toEqual({ status: "skipped", reason: "termii_not_configured" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects invalid Termii sender IDs before making a request", async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(sendTermiiSms({
      apiKey: "test-key", senderId: "NetLodge Sender", to: "2348031234567", message: "Test", fetcher,
    })).resolves.toEqual({ status: "skipped", reason: "termii_sender_id_invalid" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("returns unknown rather than retrying an ambiguous Termii timeout", async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("network timeout"));
    await expect(sendTermiiSms({
      apiKey: "test-key", senderId: "NetLodge", to: "2348031234567", message: "Test", fetcher,
    })).resolves.toEqual({ status: "unknown", errorCode: "termii_outcome_unknown" });
  });

  it("does not blindly retry an ambiguous Termii server failure", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response(503, { message: "unavailable" }));
    await expect(sendTermiiSms({
      apiKey: "test-key", senderId: "NetLodge", to: "2348031234567", message: "Test", fetcher,
    })).resolves.toEqual({ status: "unknown", errorCode: "termii_server_outcome_unknown" });
  });

  it("retries Termii rate limiting responses", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response(429, { message: "rate limited" }));
    await expect(sendTermiiSms({
      apiKey: "test-key", senderId: "NetLodge", to: "2348031234567", message: "Test", fetcher,
    })).resolves.toEqual({ status: "retry", errorCode: "termii_http_429" });
  });

  it("normalizes only valid Nigerian mobile numbers", () => {
    expect(normalizeNigerianPhone("08031234567")).toBe("2348031234567");
    expect(normalizeNigerianPhone("+2348031234567")).toBe("2348031234567");
    expect(normalizeNigerianPhone("2348031234567")).toBe("2348031234567");
    expect(normalizeNigerianPhone("0803123456")).toBeNull();
    expect(normalizeNigerianPhone("+14155552671")).toBeNull();
  });
});
