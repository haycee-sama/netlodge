import { afterEach, describe, expect, it, vi } from "vitest";
import { authenticateCronRequest } from "@/lib/api/cron-auth";

describe("authenticateCronRequest", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects requests when CRON_SECRET is not configured", () => {
    vi.stubEnv("CRON_SECRET", "");
    expect(authenticateCronRequest(new Request("https://example.test/api/cron/x"))).toBe(false);
  });

  it("accepts the Vercel cron bearer header", () => {
    vi.stubEnv("CRON_SECRET", "test-cron-secret");
    const request = new Request("https://example.test/api/cron/x", {
      headers: { "x-vercel-cron-auth": "Bearer test-cron-secret" },
    });
    expect(authenticateCronRequest(request)).toBe(true);
  });

  it("accepts the Authorization bearer header", () => {
    vi.stubEnv("CRON_SECRET", "test-cron-secret");
    const request = new Request("https://example.test/api/cron/x", {
      headers: { authorization: "Bearer test-cron-secret" },
    });
    expect(authenticateCronRequest(request)).toBe(true);
  });

  it("rejects mismatched and missing tokens", () => {
    vi.stubEnv("CRON_SECRET", "test-cron-secret");
    expect(authenticateCronRequest(new Request("https://example.test/api/cron/x"))).toBe(false);
    const request = new Request("https://example.test/api/cron/x", {
      headers: { authorization: "Bearer wrong-secret" },
    });
    expect(authenticateCronRequest(request)).toBe(false);
  });
});
