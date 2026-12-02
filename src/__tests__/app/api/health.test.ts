/**
 * API-3 Final Closure, Workstream B2 — public /api/health liveness probe test.
 * ===========================================================================
 * Verifies the anonymous liveness endpoint returns a static 200 with no
 * internals, no DB probe, no secrets, and no-store caching.
 */
import { describe, it, expect } from "vitest";
import { GET } from "@/app/api/health/route";

describe("B2. /api/health liveness probe", () => {
  it("returns 200 { status: 'ok' }", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ status: "ok" });
  });

  it("sets cache-control: no-store", async () => {
    const res = await GET();
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("discloses no internals (no hostnames, versions, counts, env)", async () => {
    const res = await GET();
    const text = JSON.stringify(await res.json()) + res.headers.get("cache-control");
    expect(text).not.toMatch(/supabase|postgres|paystack|redis|database|version|host|count/i);
  });
});
