import { describe, it, expect, afterEach, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { authenticateCronRequest } from "@/lib/security/cron-auth";

const ORIGINAL_SECRET = process.env.CRON_SECRET;

function setSecret(secret: string | undefined) {
  if (secret === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = secret;
}

function makeRequest(headers: Record<string, string> = {}): Request {
  return new Request("https://example.com/api/cron/test", { headers });
}

describe("authenticateCronRequest — shared cron-secret helper", () => {
  afterEach(() => { setSecret(ORIGINAL_SECRET); });

  it("authenticates when Bearer token matches", () => {
    setSecret("my-secret-123");
    expect(authenticateCronRequest(makeRequest({ authorization: "Bearer my-secret-123" }))).toBe(true);
  });

  it("authenticates via x-vercel-cron-auth header", () => {
    setSecret("my-secret-123");
    expect(authenticateCronRequest(makeRequest({ "x-vercel-cron-auth": "my-secret-123" }))).toBe(true);
  });

  it("authenticates with a long secret", () => {
    const s = "a".repeat(1000);
    setSecret(s);
    expect(authenticateCronRequest(makeRequest({ authorization: `Bearer ${s}` }))).toBe(true);
  });

  it("rejects when CRON_SECRET is not set", () => {
    setSecret(undefined);
    expect(authenticateCronRequest(makeRequest({ authorization: "Bearer x" }))).toBe(false);
  });

  it("rejects when CRON_SECRET is empty", () => {
    setSecret("");
    expect(authenticateCronRequest(makeRequest({ authorization: "Bearer x" }))).toBe(false);
  });

  it("rejects when no auth header provided", () => {
    setSecret("s");
    expect(authenticateCronRequest(makeRequest())).toBe(false);
  });

  it("rejects incorrect same-length secret", () => {
    setSecret("my-secret-123");
    expect(authenticateCronRequest(makeRequest({ authorization: "Bearer xy-secret-999" }))).toBe(false);
  });

  it("rejects incorrect different-length secret", () => {
    setSecret("short");
    expect(authenticateCronRequest(makeRequest({ authorization: "Bearer a-much-longer-wrong-secret" }))).toBe(false);
  });

  it("never throws on unusual input", () => {
    setSecret("s");
    // Very long token — exercises the SHA-256 digest path
    const longToken = "x".repeat(10000);
    expect(() => authenticateCronRequest(makeRequest({ authorization: `Bearer ${longToken}` }))).not.toThrow();
    expect(authenticateCronRequest(makeRequest({ authorization: `Bearer ${longToken}` }))).toBe(false);
  });
});
