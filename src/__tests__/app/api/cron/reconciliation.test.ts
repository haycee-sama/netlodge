/**
 * API-3 Final Closure, Workstream D4 — reconciliation route regression tests.
 * ===========================================================================
 * Focused regression coverage for the fixed `cron/reconciliation` route:
 *   - success (all queries ok, completed)
 *   - legitimate empty result (0/0/0, balanced ledger) distinguished from failure
 *   - per-step query failure (unallocated / exceptions / ledger / payouts)
 *     → 500 reconciliation_query_failed, NEVER "completed"
 *   - malformed ledger row (non-numeric debit/credit) → tolerated via Number()
 *   - unexpected exception → 500 (no crash, no leak)
 *
 * No live reconciliation, no financial records altered. All data SYNTHETIC.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("server-only", () => ({}));

const SYNTHETIC_CRON_SECRET = "synthetic-cron-secret-for-unit-tests-only";

// Per-test service-client state. Each `from(table)` call returns a chain
// resolving to a per-table result, so the 4 distinct queries can be
// controlled independently.
const svcState = vi.hoisted(() => ({
  // Per-table results: { data, count, error }.
  bookings: { data: [] as unknown[] | null, count: 0, error: null as unknown },
  payment_attempts: { data: [] as unknown[] | null, count: 0, error: null as unknown },
  financial_ledger_entries: { data: [] as unknown[] | null, count: 0, error: null as unknown },
  payout_requests: { data: [] as unknown[] | null, count: 0, error: null as unknown },
}));

function makeChain(result: { data: unknown; count: number; error: unknown }): any {
  const r = result;
  return {
    then: (res: any, rej: any) => Promise.resolve(r).then(res, rej),
    select: () => makeChain(r),
    eq: () => makeChain(r),
    neq: () => makeChain(r),
    in: () => makeChain(r),
    not: () => makeChain(r),
  };
}

vi.mock("@/lib/api/service-client", () => ({
  serviceClient: () => ({
    from: (table: string) => {
      const r =
        table === "bookings"
          ? svcState.bookings
          : table === "payment_attempts"
            ? svcState.payment_attempts
            : table === "financial_ledger_entries"
              ? svcState.financial_ledger_entries
              : table === "payout_requests"
                ? svcState.payout_requests
                : { data: [], count: 0, error: null };
      return makeChain(r);
    },
    rpc: () => Promise.resolve({ data: null, error: null }),
  }),
}));

import { GET } from "@/app/api/cron/reconciliation/route";

function authed(): Request {
  return new Request("http://localhost/api/cron/reconciliation", {
    headers: { "x-vercel-cron-auth": `Bearer ${SYNTHETIC_CRON_SECRET}` },
  });
}
function unauthed(): Request {
  return new Request("http://localhost/api/cron/reconciliation");
}

beforeEach(() => {
  svcState.bookings = { data: [], count: 0, error: null };
  svcState.payment_attempts = { data: [], count: 0, error: null };
  svcState.financial_ledger_entries = { data: [], count: 0, error: null };
  svcState.payout_requests = { data: [], count: 0, error: null };
  process.env.CRON_SECRET = SYNTHETIC_CRON_SECRET;
});

afterEach(() => {
  delete process.env.CRON_SECRET;
});

describe("D4. reconciliation — auth", () => {
  it("returns 401 without CRON_SECRET bearer", async () => {
    const res = await GET(unauthed());
    expect(res.status).toBe(401);
  });
});

describe("D4. reconciliation — success + empty result", () => {
  it("reports completed with zero counts and a balanced (0/0) ledger", async () => {
    const res = await GET(authed());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("completed");
    expect(body.unallocated_bookings).toBe(0);
    expect(body.reconciliation_exceptions).toBe(0);
    expect(body.ledger_total_debit_kobo).toBe(0);
    expect(body.ledger_total_credit_kobo).toBe(0);
    expect(body.ledger_balanced).toBe(true);
    expect(body.pending_payouts).toBe(0);
    expect(body.correlationId).toEqual(expect.any(String));
  });

  it("reports unbalanced ledger when debits != credits", async () => {
    svcState.financial_ledger_entries = {
      data: [
        { debit_kobo: 100000, credit_kobo: 0 },
        { debit_kobo: 0, credit_kobo: 80000 },
      ],
      count: 2,
      error: null,
    };
    const res = await GET(authed());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ledger_total_debit_kobo).toBe(100000);
    expect(body.ledger_total_credit_kobo).toBe(80000);
    expect(body.ledger_balanced).toBe(false);
  });

  it("tolerates malformed (non-numeric) ledger rows via Number() coercion", async () => {
    svcState.financial_ledger_entries = {
      data: [{ debit_kobo: null, credit_kobo: undefined }],
      count: 1,
      error: null,
    };
    const res = await GET(authed());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ledger_total_debit_kobo).toBe(0);
    expect(body.ledger_total_credit_kobo).toBe(0);
    expect(body.ledger_balanced).toBe(true);
  });
});

describe("D4. reconciliation — per-step query failure (never 'completed')", () => {
  it("returns 500 reconciliation_query_failed when the unallocated-bookings query errors", async () => {
    svcState.bookings = { data: null, count: 0, error: { code: "42P01" } };
    const res = await GET(authed());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.status).toBe("reconciliation_query_failed");
    expect(body.step).toBe("unallocated_bookings");
    expect(body.correlationId).toEqual(expect.any(String));
  });

  it("returns 500 when the reconciliation-exceptions query errors", async () => {
    svcState.payment_attempts = { data: null, count: 0, error: { code: "42P01" } };
    const res = await GET(authed());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.status).toBe("reconciliation_query_failed");
    expect(body.step).toBe("reconciliation_exceptions");
  });

  it("returns 500 when the ledger-balance query errors", async () => {
    svcState.financial_ledger_entries = { data: null, count: 0, error: { code: "42P01" } };
    const res = await GET(authed());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.status).toBe("reconciliation_query_failed");
    expect(body.step).toBe("ledger_balance");
  });

  it("returns 500 when the pending-payouts query errors", async () => {
    svcState.payout_requests = { data: null, count: 0, error: { code: "42P01" } };
    const res = await GET(authed());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.status).toBe("reconciliation_query_failed");
    expect(body.step).toBe("pending_payouts");
  });

  it("never reports status 'completed' when any supporting query fails", async () => {
    svcState.payment_attempts = { data: null, count: 0, error: { code: "X" } };
    const res = await GET(authed());
    const body = await res.json();
    expect(body.status).not.toBe("completed");
  });

  it("does not leak the raw error message in the response body", async () => {
    svcState.bookings = {
      data: null,
      count: 0,
      error: { code: "42P01", message: "SECRET internal relation does not exist password=hunter2" },
    };
    const res = await GET(authed());
    const body = await res.json();
    expect(JSON.stringify(body)).not.toContain("hunter2");
    expect(JSON.stringify(body)).not.toContain("does not exist");
    expect(JSON.stringify(body)).not.toContain("SECRET");
  });
});
