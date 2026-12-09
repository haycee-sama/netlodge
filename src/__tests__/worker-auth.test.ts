import { afterEach, describe, expect, it, vi } from "vitest";
import { authenticateWorkerRequest } from "@/lib/api/worker-auth";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("authenticateWorkerRequest", () => {
  it("rejects requests when WORKER_SECRET is not configured", () => {
    vi.stubEnv("WORKER_SECRET", "");
    expect(authenticateWorkerRequest(new Request("https://example.test", {
      headers: { "x-worker-secret": "anything" },
    }))).toBe(false);
  });

  it("accepts the configured worker secret", () => {
    vi.stubEnv("WORKER_SECRET", "worker-test-secret");
    expect(authenticateWorkerRequest(new Request("https://example.test", {
      headers: { "x-worker-secret": "worker-test-secret" },
    }))).toBe(true);
  });

  it("rejects incorrect and missing secrets", () => {
    vi.stubEnv("WORKER_SECRET", "worker-test-secret");
    expect(authenticateWorkerRequest(new Request("https://example.test", {
      headers: { "x-worker-secret": "wrong" },
    }))).toBe(false);
    expect(authenticateWorkerRequest(new Request("https://example.test"))).toBe(false);
  });

  it("never treats the Supabase service credential as the worker secret", () => {
    vi.stubEnv("WORKER_SECRET", "");
    vi.stubEnv("SUPABASE_SECRET_KEY", "database-service-secret");
    expect(authenticateWorkerRequest(new Request("https://example.test", {
      headers: { "x-worker-secret": "database-service-secret" },
    }))).toBe(false);
  });
});
