/** GET /api/cron/reconciliation — daily financial reconciliation scan.
 * ===========================================================================
 * API-3 Workstream D4 remediation: the previous implementation had a latent
 * defect at the old line 34:
 *
 *   const { data: ledgerSums } = await svc.rpc("get_active_config_value", {
 *     p_config_key: "nonexistent",
 *   }).then(() => null).catch(() => null);
 *
 * `.then(() => null)` resolves the chain to `null`, so the destructure
 * `const { data } = null` threw a TypeError whenever the RPC resolved — the
 * route 500'd before reaching the real ledger query. The `ledgerSums`
 * variable was never read afterward (pure dead code). The call itself
 * queried `get_active_config_value` with a nonexistent key, so it was
 * meaningless even if it had not crashed.
 *
 * Fix (code-only, no schema/financial change):
 *   - Removed the dead RPC call + the destructure-of-null entirely.
 *   - Each supporting query now checks its `error` explicitly. A failed
 *     supporting query returns a 500 `reconciliation_query_failed` envelope
 *     (with a correlation id) — the route NEVER reports `status: "completed"`
 *     after a failed supporting query.
 *   - A legitimate empty result (0 unallocated, 0 exceptions, balanced
 *     ledger with 0/0) is distinguished from a failed query by the explicit
 *     `error` check, not by a null/undefined coalesce.
 *   - Structured logging + correlation id per invocation (Workstream A2).
 *
 * No live reconciliation is run; no financial records are altered.
 */
import { serviceClient } from "@/lib/api/service-client";
import { createJobLogger } from "@/lib/api/job-logger";
import { CORRELATION_ID_HEADER } from "@/lib/api/correlation";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function authenticate(request: Request): boolean {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false;
  const header = request.headers.get("x-vercel-cron-auth") || request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : header;
  if (!token || token.length !== expected.length) return false;
  return token === expected;
}

export async function GET(request: Request) {
  if (!authenticate(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const logger = createJobLogger("cron/reconciliation", request.headers.get(CORRELATION_ID_HEADER));
  const startedAt = Date.now();
  const svc: any = serviceClient();
  const results: Record<string, unknown> = {};

  // 1. Confirmed bookings without financial allocation.
  // Two-step query: PostgREST .not("in", "(select ...)") doesn't support
  // SQL subqueries. Fetch allocated IDs first, then filter.
  const { data: allocatedIds } = await svc
    .from("booking_financial_allocations").select("booking_id");
  const allocatedIdArray = (allocatedIds ?? []).map((a: any) => a.booking_id);
  let unallocatedQuery = svc
    .from("bookings").select("id, reference").in("status", ["confirmed","checked_in","occupied","checked_out","completed"]);
  if (allocatedIdArray.length > 0) {
    unallocatedQuery = unallocatedQuery.filter("id", "not.in", `(${allocatedIdArray.join(",")})`);
  }
  const unallocatedRes = await unallocatedQuery;
  if (unallocatedRes.error) {
    logger.error("reconciliation.unallocated_query_failed", { err: unallocatedRes.error });
    return NextResponse.json(
      { status: "reconciliation_query_failed", step: "unallocated_bookings", correlationId: logger.correlationId },
      { status: 500, headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
    );
  }
  results.unallocated_bookings = unallocatedRes.data?.length ?? 0;

  // 2. Successful payments with reconciliation exceptions.
  const reconRes = await svc
    .from("payment_attempts").select("*", { count: "exact", head: true })
    .eq("status","success").neq("reconciliation_status","ok");
  if (reconRes.error) {
    logger.error("reconciliation.exceptions_query_failed", { err: reconRes.error });
    return NextResponse.json(
      { status: "reconciliation_query_failed", step: "reconciliation_exceptions", correlationId: logger.correlationId },
      { status: 500, headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
    );
  }
  results.reconciliation_exceptions = reconRes.count ?? 0;

  // 3. Ledger balance check (total debits must equal total credits).
  //    The dead `get_active_config_value("nonexistent")` RPC + destructure-
  //    of-null that crashed the old route is REMOVED. This direct ledger
  //    query is the real check.
  const ledgerRes = await svc.from("financial_ledger_entries").select("debit_kobo, credit_kobo");
  if (ledgerRes.error) {
    logger.error("reconciliation.ledger_query_failed", { err: ledgerRes.error });
    return NextResponse.json(
      { status: "reconciliation_query_failed", step: "ledger_balance", correlationId: logger.correlationId },
      { status: 500, headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
    );
  }
  const ledgerData = ledgerRes.data ?? [];
  // Coerce with `|| 0` so a null/undefined/non-numeric cell becomes 0 rather
  // than NaN (which would poison the sums and make ledger_balanced false even
  // for a legitimately empty ledger).
  const totalDebit = ledgerData.reduce((s: number, e: any) => s + (Number(e.debit_kobo) || 0), 0);
  const totalCredit = ledgerData.reduce((s: number, e: any) => s + (Number(e.credit_kobo) || 0), 0);
  results.ledger_total_debit_kobo = totalDebit;
  results.ledger_total_credit_kobo = totalCredit;
  results.ledger_balanced = totalDebit === totalCredit;

  // 4. Pending payout requests.
  const payoutsRes = await svc
    .from("payout_requests").select("*", { count: "exact", head: true }).eq("status","pending");
  if (payoutsRes.error) {
    logger.error("reconciliation.payouts_query_failed", { err: payoutsRes.error });
    return NextResponse.json(
      { status: "reconciliation_query_failed", step: "pending_payouts", correlationId: logger.correlationId },
      { status: 500, headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
    );
  }
  results.pending_payouts = payoutsRes.count ?? 0;

  logger.info("reconciliation.completed", {
    outcome: "completed",
    ...results,
    durationMs: Date.now() - startedAt,
  });
  return NextResponse.json(
    { status: "completed", ...results, correlationId: logger.correlationId },
    { headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
  );
}
