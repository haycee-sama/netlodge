/** GET /api/cron/process-agent-commissions — diagnostic only; commission processing is not implemented. */
import { serviceClient } from "@/lib/api/service-client";
import { authenticateCronRequest } from "@/lib/api/cron-auth";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";



export async function GET(request: Request) {
  if (!authenticateCronRequest(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const svc: any = serviceClient();

  // PAYOUTS_ENABLED must be false — this job does NOT execute transfers.
  // It only scans for pending commission payouts and reports counts.
  const payoutsEnabled = process.env.PAYOUTS_ENABLED === "true";
  if (payoutsEnabled) {
    return NextResponse.json({ status: "blocked", message: "PAYOUTS_ENABLED is true — commission processing blocked for safety." });
  }

  // This table stores attribution snapshots, not a pending-payout queue.
  // Count it accurately and do not describe this diagnostic as processing.
  const { count: attributionSnapshots, error } = await svc
    .from("referral_attribution_snapshots").select("id", { count: "exact", head: true });

  if (error) {
    return NextResponse.json({ error: "Could not inspect referral attribution snapshots" }, { status: 500 });
  }

  return NextResponse.json({
    status: "scan_only",
    attribution_snapshots: attributionSnapshots ?? 0,
    payouts_enabled: false,
    message: "Diagnostic only. No commission allocation or payout processing is implemented."
  });
}
