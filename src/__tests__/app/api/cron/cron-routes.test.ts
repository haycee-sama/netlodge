/**
 * API-3 acceptance remediation — cron route coverage.
 * ===========================================================================
 * Meaningfully covers the 8 non-security-drift cron routes (security-drift
 * has its own GAP-7 test file). Each route is exercised for:
 *   - authentication failure (401 / 503 misconfigured)
 *   - authenticated success contract (status field + key counters)
 *   - safety gates where present (PAYOUTS_ENABLED, RPC error mapping)
 *
 * No real database. The Supabase service client is mocked with a per-test
 * controllable chain. CRON_SECRET is a SYNTHETIC value.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("server-only", () => ({}));

const SYNTHETIC_CRON_SECRET = "synthetic-cron-secret-for-unit-tests-only";

// Per-test service-client state, hoisted so the vi.mock factory can close
// over it safely.
const svcState = vi.hoisted(() => ({
  // Generic single-result data returned by terminal chains.
  data: null as unknown,
  count: 0,
  error: null as unknown,
  // RPC results keyed by name.
  rpcResults: {} as Record<string, { data: unknown; error: unknown }>,
}));

function makeBuilder(resolveData: () => Promise<{ data: unknown; count: number; error: unknown }>): any {
  return {
    then: (res: any, rej: any) => resolveData().then(res, rej),
    select: () => makeBuilder(resolveData),
    eq: () => makeBuilder(resolveData),
    neq: () => makeBuilder(resolveData),
    lt: () => makeBuilder(resolveData),
    lte: () => makeBuilder(resolveData),
    in: () => makeBuilder(resolveData),
    not: () => makeBuilder(resolveData),
    update: () => makeBuilder(resolveData),
    delete: () => makeBuilder(resolveData),
  };
}

vi.mock("@/lib/api/service-client", () => ({
  serviceClient: () => ({
    // `from(table)` returns a builder whose every chain method (including
    // delete/update/select) is a thenable resolving to { data, count, error }.
    from: (_table: string) => {
      const builder = makeBuilder(async () => ({
        data: svcState.data,
        count: svcState.count,
        error: svcState.error,
      }));
      // `from().delete()` / `from().update()` start the chain at the table
      // level, so expose them directly on the from() result too.
      return {
        select: () => builder,
        delete: () => builder,
        update: () => builder,
      };
    },
    rpc: (name: string) => {
      const r =
        svcState.rpcResults[name] ?? { data: svcState.data, error: svcState.error };
      // Return a real Promise (await + .then/.catch work natively). The
      // reconciliation route chains .then(() => null).catch(() => null) and
      // then destructures the result — that is a latent route bug surfaced
      // by any rpc that resolves; it is out of scope for this coverage batch
      // (no unrelated route fixes) and is documented in the coverage report.
      return Promise.resolve(r);
    },
  }),
}));

import { GET as configActivateGET } from "@/app/api/cron/config-activate/route";
import { GET as processDeletionsGET } from "@/app/api/cron/process-deletions/route";
import { GET as reconciliationGET } from "@/app/api/cron/reconciliation/route";
import { GET as riskScanGET } from "@/app/api/cron/risk-scan/route";
import { GET as retentionGET } from "@/app/api/cron/retention/route";
import { GET as processAgentCommissionsGET } from "@/app/api/cron/process-agent-commissions/route";
import { GET as savedSearchesGET } from "@/app/api/cron/saved-searches/route";
import { GET as notificationWorkerGET } from "@/app/api/cron/notification-worker/route";

function authed(url: string): Request {
  return new Request(url, {
    headers: { "x-vercel-cron-auth": `Bearer ${SYNTHETIC_CRON_SECRET}` },
  });
}
function unauthed(url: string): Request {
  return new Request(url);
}

beforeEach(() => {
  svcState.data = null;
  svcState.count = 0;
  svcState.error = null;
  svcState.rpcResults = {};
  process.env.CRON_SECRET = SYNTHETIC_CRON_SECRET;
  process.env.PAYOUTS_ENABLED = "false";
});

afterEach(() => {
  delete process.env.CRON_SECRET;
  delete process.env.PAYOUTS_ENABLED;
});

describe("cron routes — authentication failure (401)", () => {
  it("config-activate returns 401 without CRON_SECRET bearer", async () => {
    const res = await configActivateGET(unauthed("http://localhost/api/cron/config-activate"));
    expect(res.status).toBe(401);
  });
  it("process-deletions returns 401 without CRON_SECRET bearer", async () => {
    const res = await processDeletionsGET(unauthed("http://localhost/api/cron/process-deletions"));
    expect(res.status).toBe(401);
  });
  it("reconciliation returns 401 without CRON_SECRET bearer", async () => {
    const res = await reconciliationGET(unauthed("http://localhost/api/cron/reconciliation"));
    expect(res.status).toBe(401);
  });
  it("risk-scan returns 401 without CRON_SECRET bearer", async () => {
    const res = await riskScanGET(unauthed("http://localhost/api/cron/risk-scan"));
    expect(res.status).toBe(401);
  });
  it("retention returns 401 without CRON_SECRET bearer", async () => {
    const res = await retentionGET(unauthed("http://localhost/api/cron/retention"));
    expect(res.status).toBe(401);
  });
  it("process-agent-commissions returns 401 without CRON_SECRET bearer", async () => {
    const res = await processAgentCommissionsGET(unauthed("http://localhost/api/cron/process-agent-commissions"));
    expect(res.status).toBe(401);
  });
  it("saved-searches returns 401 without CRON_SECRET bearer", async () => {
    const res = await savedSearchesGET(unauthed("http://localhost/api/cron/saved-searches"));
    expect(res.status).toBe(401);
  });
  it("notification-worker returns 503 when CRON_SECRET is unset (misconfigured)", async () => {
    delete process.env.CRON_SECRET;
    const res = await notificationWorkerGET(unauthed("http://localhost/api/cron/notification-worker"));
    expect(res.status).toBe(503);
  });
  it("notification-worker returns 401 with a wrong bearer", async () => {
    const req = new Request("http://localhost/api/cron/notification-worker", {
      headers: { "x-vercel-cron-auth": "Bearer wrong" },
    });
    const res = await notificationWorkerGET(req);
    expect(res.status).toBe(401);
  });
});

describe("cron routes — authenticated success contracts", () => {
  it("config-activate activates due versions and reports counts", async () => {
    svcState.data = [{ id: "v1" }, { id: "v2" }];
    svcState.rpcResults = {
      activate_scheduled_config: { data: null, error: null },
    };
    const res = await configActivateGET(authed("http://localhost/api/cron/config-activate"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.activated).toBe(2);
    expect(body.checked).toBe(2);
  });

  it("process-deletions scans and reports candidates without deleting", async () => {
    svcState.data = [{ id: "u1", email: "a@b.test" }];
    const res = await processDeletionsGET(authed("http://localhost/api/cron/process-deletions"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("scanned");
    expect(body.deletion_candidates).toBe(1);
    // The route never deletes — it reports manual review required.
    expect(body.message).toContain("Manual review");
  });

  it("reconciliation reports completed with all four result fields (D4 defect fixed)", async () => {
    // API-3 Workstream D4: the line-34 destructure-of-null defect is FIXED.
    // The dead `get_active_config_value("nonexistent")` RPC is removed; each
    // supporting query checks its `error` explicitly. With the mocked
    // service client returning empty/error-free results, the route now
    // reaches `status: "completed"` instead of throwing.
    svcState.data = [];
    svcState.count = 0;
    const res = await reconciliationGET(authed("http://localhost/api/cron/reconciliation"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("completed");
    expect(body).toHaveProperty("unallocated_bookings");
    expect(body).toHaveProperty("reconciliation_exceptions");
    expect(body).toHaveProperty("ledger_balanced");
    expect(body).toHaveProperty("pending_payouts");
  });

  it("risk-scan returns flags_created count on success", async () => {
    svcState.rpcResults = {
      scan_risk_indicators: { data: 7, error: null },
    };
    const res = await riskScanGET(authed("http://localhost/api/cron/risk-scan"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.flags_created).toBe(7);
  });

  it("risk-scan returns 500 when the scan RPC errors (no raw leak of message in success path)", async () => {
    svcState.rpcResults = {
      scan_risk_indicators: { data: null, error: { message: "synthetic internal detail" } },
    };
    const res = await riskScanGET(authed("http://localhost/api/cron/risk-scan"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Scan failed");
  });

  it("retention reports completed with cleanup counters", async () => {
    svcState.data = [];
    const res = await retentionGET(authed("http://localhost/api/cron/retention"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("completed");
    expect(body).toHaveProperty("expired_holds");
    expect(body).toHaveProperty("old_outbox_cleaned");
    expect(body).toHaveProperty("old_notifications_cleaned");
  });

  it("saved-searches reports not_applicable (feature unimplemented, no fake success)", async () => {
    const res = await savedSearchesGET(authed("http://localhost/api/cron/saved-searches"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("not_applicable");
    expect(body.message).toContain("not yet implemented");
  });

  it("process-agent-commissions reports scanned and never executes transfers", async () => {
    svcState.count = 4;
    const res = await processAgentCommissionsGET(authed("http://localhost/api/cron/process-agent-commissions"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("scanned");
    expect(body.pending_commissions).toBe(4);
    expect(body.payouts_enabled).toBe(false);
    expect(body.message).toContain("No transfers executed");
  });

  it("process-agent-commissions blocks when PAYOUTS_ENABLED is true (safety gate)", async () => {
    process.env.PAYOUTS_ENABLED = "true";
    const res = await processAgentCommissionsGET(authed("http://localhost/api/cron/process-agent-commissions"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("blocked");
  });

  it("notification-worker reports idle when no events are claimed", async () => {
    svcState.rpcResults = {
      recover_stalled_outbox_events: { data: null, error: null },
      claim_outbox_events: { data: [], error: null },
    };
    const res = await notificationWorkerGET(authed("http://localhost/api/cron/notification-worker"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("idle");
    expect(body.claimed).toBe(0);
  });
});
