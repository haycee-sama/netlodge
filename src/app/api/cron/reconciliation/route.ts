/** GET /api/cron/reconciliation — daily financial reconciliation scan. */
import { serviceClient } from "@/lib/api/service-client";
import { authenticateCronRequest } from "@/lib/api/cron-auth";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!authenticateCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const svc = serviceClient();
  const [paymentReconciliation, transferFeeReconciliation] = await Promise.all([
    svc.rpc("run_financial_reconciliation"),
    (svc as any).rpc("run_paystack_transfer_fee_reconciliation"),
  ]);

  if (paymentReconciliation.error || transferFeeReconciliation.error) {
    return NextResponse.json({ error: "Financial reconciliation failed" }, { status: 500 });
  }
  const reconciliation = [
    ...(paymentReconciliation.data ?? []),
    ...(transferFeeReconciliation.data ?? []),
  ];

  const { count: pendingPayouts, error: payoutError } = await svc
    .from("payout_requests")
    .select("id", { count: "exact", head: true })
    .eq("status", "pending");

  if (payoutError) {
    return NextResponse.json({ error: "Could not count pending payouts" }, { status: 500 });
  }

  const issueCount = (reconciliation ?? []).reduce(
    (total, row) => total + Number(row.issue_count ?? 0),
    0,
  );

  return NextResponse.json({
    status: "completed",
    reconciliation_issues: issueCount,
    reconciliation: reconciliation ?? [],
    pending_payouts: pendingPayouts ?? 0,
  });
}
