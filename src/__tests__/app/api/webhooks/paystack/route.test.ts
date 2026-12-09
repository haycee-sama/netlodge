import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { POST } from "@/app/api/webhooks/paystack/route";
import { serviceClient } from "@/lib/api/service-client";

vi.mock("@/lib/api/service-client", () => ({
  serviceClient: vi.fn(() => {
    throw new Error("service client must not be created for rejected/ignored events");
  }),
}));

function signature(body: string, secret = "sk_test_webhook_route_test_secret"): string {
  return createHmac("sha512", secret).update(body).digest("hex");
}

function request(body: string, signatureValue?: string): Request {
  return new Request("http://localhost/api/webhooks/paystack", {
    method: "POST",
    headers: signatureValue ? { "x-paystack-signature": signatureValue } : {},
    body,
  });
}

describe("Paystack webhook ingress guard", () => {
  beforeEach(() => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_webhook_route_test_secret");
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("fails closed when the configured key is live", async () => {
    const body = JSON.stringify({ event: "charge.success", data: { reference: "test-ref" } });
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_live_not_allowed");
    const response = await POST(request(body, signature(body, "sk_live_not_allowed")));
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ status: "error" });
    expect(serviceClient).not.toHaveBeenCalled();
  });

  it("fails closed when the TEST secret is missing", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "");
    const response = await POST(request("{}"));
    expect(response.status).toBe(500);
    expect(serviceClient).not.toHaveBeenCalled();
  });

  it("returns 401 when the signature header is missing", async () => {
    const response = await POST(request("{}"));
    expect(response.status).toBe(401);
    expect(serviceClient).not.toHaveBeenCalled();
  });

  it("returns 401 for an invalid signature", async () => {
    const body = JSON.stringify({ event: "charge.success", data: { reference: "test-ref" } });
    const response = await POST(request(body, "0".repeat(128)));
    expect(response.status).toBe(401);
    expect(serviceClient).not.toHaveBeenCalled();
  });

  it("rejects oversized bodies before any database access", async () => {
    const body = "x".repeat(256 * 1024 + 1);
    const response = await POST(request(body, signature(body)));
    expect(response.status).toBe(413);
    expect(serviceClient).not.toHaveBeenCalled();
  });

  it("acknowledges a signed but unsupported event without claiming it", async () => {
    const body = JSON.stringify({ event: "transfer.success", data: { reference: "test-ref" } });
    const response = await POST(request(body, signature(body)));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ignored", reason: "unsupported event" });
    expect(serviceClient).not.toHaveBeenCalled();
  });
});
