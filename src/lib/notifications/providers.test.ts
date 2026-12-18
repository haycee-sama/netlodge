import { describe, expect, it, vi } from "vitest";
import {
  normalizeNigerianPhone,
  sendResendEmail,
  sendTermiiSms,
  sendMailjetEmail,
  sendNineBitsSms,
} from "./providers";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("notification provider adapters", () => {
  describe("Resend", () => {
    it("skips when credentials or sender are missing", async () => {
      await expect(sendResendEmail({
        apiKey: undefined,
        from: "notifications@example.test",
        to: "student@example.test",
        subject: "Booking update",
        html: "<p>Update</p>",
        idempotencyKey: "event-1-email",
      })).resolves.toEqual({ status: "skipped", reason: "resend_not_configured" });
    });

    it("sends with a stable per-event idempotency key", async () => {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ id: "re_msg_123" }));
      const result = await sendResendEmail({
        apiKey: "re_test_key",
        from: "NetLodge <notifications@example.test>",
        to: "student@example.test",
        subject: "Booking confirmed",
        html: "<p>Confirmed</p>",
        idempotencyKey: "outbox-event-123-email",
        fetcher,
      });

      expect(result).toEqual({ status: "sent", messageId: "re_msg_123" });
      expect(fetcher).toHaveBeenCalledOnce();
      const [url, init] = fetcher.mock.calls[0];
      expect(url).toBe("https://api.resend.com/emails");
      const headers = new Headers(init?.headers);
      expect(headers.get("Idempotency-Key")).toBe("outbox-event-123-email");
      expect(headers.get("Authorization")).toBe("Bearer re_test_key");
      expect(JSON.parse(String(init?.body))).toMatchObject({
        to: ["student@example.test"],
        subject: "Booking confirmed",
      });
    });

    it.each([429, 500, 503])("marks HTTP %i as retryable", async (status) => {
      const result = await sendResendEmail({
        apiKey: "re_test_key",
        from: "notifications@example.test",
        to: "student@example.test",
        subject: "Update",
        html: "<p>Update</p>",
        idempotencyKey: "event-2-email",
        fetcher: vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({}, status)),
      });
      expect(result).toEqual({ status: "retry", errorCode: `resend_http_${status}` });
    });

    it("does not retry permanent provider rejection", async () => {
      const result = await sendResendEmail({
        apiKey: "re_test_key",
        from: "notifications@example.test",
        to: "student@example.test",
        subject: "Update",
        html: "<p>Update</p>",
        idempotencyKey: "event-3-email",
        fetcher: vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({}, 400)),
      });
      expect(result).toEqual({ status: "failed", errorCode: "resend_http_400" });
    });

    it("treats a transport error as retryable because the provider idempotency key is stable", async () => {
      const result = await sendResendEmail({
        apiKey: "re_test_key",
        from: "notifications@example.test",
        to: "student@example.test",
        subject: "Update",
        html: "<p>Update</p>",
        idempotencyKey: "event-4-email",
        fetcher: vi.fn<typeof fetch>().mockRejectedValue(new Error("network")),
      });
      expect(result).toEqual({ status: "retry", errorCode: "resend_transport_error" });
    });
  });

  it("sends Mailjet with Basic auth and treats ambiguous responses as unknown", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ Messages: [{ Status: "success", To: [{ MessageID: 123 }] }] }));
    await expect(sendMailjetEmail({ apiKey: "pub", secretKey: "priv", from: "sender@example.test", to: "to@example.test", subject: "Update", html: "<p>Hi</p>", idempotencyKey: "event", fetcher })).resolves.toEqual({ status: "sent", messageId: "123" });
    expect(new Headers(fetcher.mock.calls[0][1]?.headers).get("Authorization")).toBe(`Basic ${Buffer.from("pub:priv").toString("base64")}`);
    await expect(sendMailjetEmail({ apiKey: "k", secretKey: "s", from: "f@example.test", to: "t@example.test", subject: "U", html: "U", idempotencyKey: "e", fetcher: vi.fn<typeof fetch>().mockRejectedValue(new Error("timeout")) })).resolves.toEqual({ status: "unknown", errorCode: "mailjet_outcome_unknown" });
  });
  it("sends 9bits with a stable idempotency key and batch reference", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ reference_id: "batch-123", status: "accepted" }));
    await expect(sendNineBitsSms({ token: "token", senderId: "NetLodge", to: "2348031234567", message: "Update", idempotencyKey: "event-sms", fetcher })).resolves.toEqual({ status: "sent", messageId: "batch-123" });
    expect(new Headers(fetcher.mock.calls[0][1]?.headers).get("Idempotency-Key")).toBe("event-sms");
  });
  describe("Termii", () => {
    it("normalizes supported Nigerian phone formats", () => {
      expect(normalizeNigerianPhone("0803 123 4567")).toBe("2348031234567");
      expect(normalizeNigerianPhone("+2348031234567")).toBe("2348031234567");
      expect(normalizeNigerianPhone("2348031234567")).toBe("2348031234567");
      expect(normalizeNigerianPhone("080312345")).toBeNull();
      expect(normalizeNigerianPhone(null)).toBeNull();
    });

    it("skips when provider credentials are missing", async () => {
      await expect(sendTermiiSms({
        apiKey: undefined,
        senderId: "NetLodge",
        to: "2348031234567",
        message: "Booking confirmed",
      })).resolves.toEqual({ status: "skipped", reason: "termii_not_configured" });
    });

    it("rejects invalid sender IDs before making a provider request", async () => {
      const fetcher = vi.fn<typeof fetch>();
      const result = await sendTermiiSms({
        apiKey: "termii_test_key",
        senderId: "NetLodge!",
        to: "2348031234567",
        message: "Booking confirmed",
        fetcher,
      });
      expect(result).toEqual({ status: "skipped", reason: "termii_sender_id_invalid" });
      expect(fetcher).not.toHaveBeenCalled();
    });

    it("sends to a normalized Nigerian number and records the provider message ID", async () => {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({
        code: "ok",
        message_id: "termii-message-123",
      }));
      const result = await sendTermiiSms({
        apiKey: "termii_test_key",
        senderId: "NetLodge",
        to: "2348031234567",
        message: "Booking confirmed",
        fetcher,
      });
      expect(result).toEqual({ status: "sent", messageId: "termii-message-123" });
      const [, init] = fetcher.mock.calls[0];
      expect(JSON.parse(String(init?.body))).toMatchObject({
        to: "2348031234567",
        from: "NetLodge",
        sms: "Booking confirmed",
        channel: "generic",
      });
    });

    it("retries rate limiting but does not blindly retry uncertain server outcomes", async () => {
      const rateLimited = await sendTermiiSms({
        apiKey: "termii_test_key",
        senderId: "NetLodge",
        to: "2348031234567",
        message: "Update",
        fetcher: vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({}, 429)),
      });
      const serverError = await sendTermiiSms({
        apiKey: "termii_test_key",
        senderId: "NetLodge",
        to: "2348031234567",
        message: "Update",
        fetcher: vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({}, 503)),
      });
      expect(rateLimited).toEqual({ status: "retry", errorCode: "termii_http_429" });
      expect(serverError).toEqual({ status: "unknown", errorCode: "termii_server_outcome_unknown" });
    });

    it("marks a network timeout as unknown to prevent duplicate SMS sends", async () => {
      const result = await sendTermiiSms({
        apiKey: "termii_test_key",
        senderId: "NetLodge",
        to: "2348031234567",
        message: "Update",
        fetcher: vi.fn<typeof fetch>().mockRejectedValue(new Error("timeout")),
      });
      expect(result).toEqual({ status: "unknown", errorCode: "termii_outcome_unknown" });
    });
  });
});
