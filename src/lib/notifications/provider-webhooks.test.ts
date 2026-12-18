import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyTermiiWebhookSignature } from "./provider-webhooks";

describe("Termii delivery webhook signature verification", () => {
  const body = JSON.stringify({ message_id: "termii-123", status: "Delivered" });
  const secret = "termii-test-secret";
  const signature = createHmac("sha512", secret).update(body).digest("hex");

  it("accepts a valid HMAC-SHA512 signature", () => {
    expect(verifyTermiiWebhookSignature(body, signature, secret)).toBe(true);
  });

  it("accepts a valid base64 HMAC-SHA512 signature", () => {
    const base64 = createHmac("sha512", secret).update(body).digest("base64");
    expect(verifyTermiiWebhookSignature(body, base64, secret)).toBe(true);
  });

  it("rejects altered bodies, wrong secrets, and missing signatures", () => {
    expect(verifyTermiiWebhookSignature(body + " ", signature, secret)).toBe(false);
    expect(verifyTermiiWebhookSignature(body, signature, "wrong-secret")).toBe(false);
    expect(verifyTermiiWebhookSignature(body, "", secret)).toBe(false);
    expect(verifyTermiiWebhookSignature(body, signature, "")).toBe(false);
  });
});
