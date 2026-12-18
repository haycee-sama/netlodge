/** GET /api/cron/security-drift — detect operational and financial drift. */
import { serviceClient } from "@/lib/api/service-client";
import { authenticateCronRequest } from "@/lib/api/cron-auth";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!authenticateCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const svc = serviceClient();
  const driftIssues: string[] = [];

  // This endpoint cannot inspect pg_catalog through PostgREST. RLS/schema
  // configuration is checked by Supabase advisors and DB regression tests.
  // Do not pretend an information_schema REST query is a successful scan.
  if (process.env.PAYOUTS_ENABLED === "true") {
    driftIssues.push("PAYOUTS_ENABLED is true — payout readiness has not been approved");
  }

  const { count: stuckEvents, error: stuckError } = await svc
    .from("notification_outbox")
    .select("id", { count: "exact", head: true })
    .eq("status", "processing")
    .lt("processing_lease_expires_at", new Date().toISOString());

  if (stuckError) {
    return NextResponse.json({ error: "Security drift scan incomplete", check: "notification_outbox" }, { status: 500 });
  }
  if ((stuckEvents ?? 0) > 0) {
    driftIssues.push(`${stuckEvents} notification outbox events have expired processing leases`);
  }

  // Use the database-owned reconciliation routine instead of an unsupported
  // PostgREST subquery filter. It performs bounded SQL aggregation and returns
  // issue counts plus small diagnostic samples.
  const [paymentReconciliation, transferFeeReconciliation] = await Promise.all([
    svc.rpc("run_financial_reconciliation"),
    (svc as any).rpc("run_paystack_transfer_fee_reconciliation"),
  ]);
  if (paymentReconciliation.error || transferFeeReconciliation.error) {
    return NextResponse.json({ error: "Security drift scan incomplete", check: "financial_reconciliation" }, { status: 500 });
  }
  const reconciliation = [
    ...(paymentReconciliation.data ?? []),
    ...(transferFeeReconciliation.data ?? []),
  ];

  const reconciliationIssues = reconciliation.reduce(
    (total, row) => total + Number(row.issue_count ?? 0),
    0,
  );
  if (reconciliationIssues > 0) {
    driftIssues.push(`${reconciliationIssues} financial reconciliation issues detected`);
  }

  return NextResponse.json({
    status: "completed",
    drift_issues: driftIssues,
    drift_count: driftIssues.length,
    payouts_enabled: process.env.PAYOUTS_ENABLED === "true",
    stuck_notifications: stuckEvents ?? 0,
    financial_reconciliation: reconciliation ?? [],
    rls_catalog_scan: "not_performed_by_this_endpoint",
  });
}
