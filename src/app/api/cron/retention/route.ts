/** GET /api/cron/retention — daily data retention cleanup. */
import { serviceClient } from "@/lib/api/service-client";
import { authenticateCronRequest } from "@/lib/api/cron-auth";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";



export async function GET(request: Request) {
  if (!authenticateCronRequest(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const svc: any = serviceClient();
  const results: Record<string, number> = {};

  // 1. Expire stale pending-payment holds through the database lifecycle RPC.
  // Do not update booking status directly: expire_hold() also performs the
  // required inventory, idempotency and audit work. Payment-processing rows
  // are deliberately not force-expired by this worker.
  const { data: expiredHolds, error: expiryError } = await svc.rpc("expire_holds_batch", {
    p_limit: 100,
  });
  if (expiryError) {
    return NextResponse.json({ error: "Could not expire booking holds" }, { status: 500 });
  }
  results.expired_holds = Number(expiredHolds ?? 0);

  // The configured retention catalogue currently has no approved deletion
  // periods. Do not delete notification/outbox data using hard-coded ages;
  // wait until legal/operations approves and records explicit policies.
  return NextResponse.json({
    status: "partial",
    ...results,
    retention_cleanup: "deferred_pending_approved_policy",
  });
}
