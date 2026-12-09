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

  // 2. Clean up old delivered notification_outbox entries (older than 30 days)
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const { data: oldOutbox, error: outboxError } = await svc
    .from("notification_outbox").delete().eq("status","delivered").lt("delivered_at", cutoff).select("id");
  if (outboxError) return NextResponse.json({ error: "Could not clean delivered notification events" }, { status: 500 });
  results.old_outbox_cleaned = oldOutbox?.length ?? 0;

  // 3. Clean up old read notifications (older than 90 days)
  const notifCutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
  const { data: oldNotifs, error: notificationsError } = await svc
    .from("notifications").delete().not("read_at","is",null).lt("read_at", notifCutoff).select("id");
  if (notificationsError) return NextResponse.json({ error: "Could not clean old notifications" }, { status: 500 });
  results.old_notifications_cleaned = oldNotifs?.length ?? 0;

  return NextResponse.json({ status: "completed", ...results });
}
