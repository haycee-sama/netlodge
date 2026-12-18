import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { resendDeliveryOutcome, termiiDeliveryOutcome, verifyTermiiWebhookSignature, verifyNineBitsWebhookBasicAuth, nineBitsDeliveryOutcome } from "./provider-webhooks";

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

describe("provider delivery outcome mapping", () => {
  it("keeps complaints delivered while recording the complaint event type", () => {
    expect(resendDeliveryOutcome("email.delivered")).toBe("delivered");
    expect(resendDeliveryOutcome("email.complained")).toBe("delivered");
    expect(resendDeliveryOutcome("email.bounced")).toBe("failed");
    expect(resendDeliveryOutcome("email.failed")).toBe("failed");
    expect(resendDeliveryOutcome("email.delivery_delayed")).toBeNull();
  });

  it("maps documented Termii handset delivery report statuses", () => {
    expect(termiiDeliveryOutcome("DELIVERED")).toBe("delivered");
    expect(termiiDeliveryOutcome("Message Failed")).toBe("failed");
    expect(termiiDeliveryOutcome("DND Active on Phone Number")).toBe("failed");
    expect(termiiDeliveryOutcome("Rejected")).toBe("failed");
    expect(termiiDeliveryOutcome("Expired")).toBe("failed");
    expect(termiiDeliveryOutcome("Message Sent")).toBeNull();
  });
});


describe("9bits delivery webhook authentication and outcomes", () => {
  const credentials = `Basic ${Buffer.from("netlodge-user:long-random-password").toString("base64")}`;
  it("accepts only the configured HTTP Basic credentials", () => {
    expect(verifyNineBitsWebhookBasicAuth(credentials, "netlodge-user", "long-random-password")).toBe(true);
    expect(verifyNineBitsWebhookBasicAuth(credentials, "netlodge-user", "wrong-password")).toBe(false);
    expect(verifyNineBitsWebhookBasicAuth("Bearer token", "netlodge-user", "long-random-password")).toBe(false);
    expect(verifyNineBitsWebhookBasicAuth(credentials, "", "long-random-password")).toBe(false);
  });
  it("maps only final 9bits delivery states", () => {
    expect(nineBitsDeliveryOutcome("delivered")).toBe("delivered");
    expect(nineBitsDeliveryOutcome("failed")).toBe("failed");
    expect(nineBitsDeliveryOutcome("expired")).toBe("failed");
    expect(nineBitsDeliveryOutcome("submitted")).toBeNull();
    expect(nineBitsDeliveryOutcome("pending")).toBeNull();
  });
});
