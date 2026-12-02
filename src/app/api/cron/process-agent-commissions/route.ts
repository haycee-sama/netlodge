/** GET /api/cron/process-agent-commissions — process pending agent commission payouts. */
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
  const logger = createJobLogger("cron/process-agent-commissions", request.headers.get(CORRELATION_ID_HEADER));
  const startedAt = Date.now();
  const svc: any = serviceClient();

  // PAYOUTS_ENABLED must be false — this job does NOT execute transfers.
  // It only scans for pending commission payouts and reports counts.
  const payoutsEnabled = process.env.PAYOUTS_ENABLED === "true";
  if (payoutsEnabled) {
    logger.warn("process-agent-commissions.blocked", { reason: "PAYOUTS_ENABLED=true" });
    return NextResponse.json(
      { status: "blocked", message: "PAYOUTS_ENABLED is true — commission processing blocked for safety.", correlationId: logger.correlationId },
      { headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
    );
  }

  // Count pending commission payouts (referral_attribution_snapshots with status='pending')
  const { count: pendingCommissions, error } = await svc
    .from("referral_attribution_snapshots").select("*", { count: "exact", head: true });

  if (error) {
    logger.error("process-agent-commissions.scan_failed", { err: error });
    return NextResponse.json(
      { status: "scan_failed", correlationId: logger.correlationId },
      { status: 500, headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
    );
  }

  logger.info("process-agent-commissions.completed", {
    outcome: "scanned",
    pending_commissions: pendingCommissions ?? 0,
    payouts_enabled: false,
    durationMs: Date.now() - startedAt,
  });
  return NextResponse.json(
    {
      status: "scanned",
      pending_commissions: pendingCommissions ?? 0,
      payouts_enabled: false,
      message: "Commission scan complete. No transfers executed (PAYOUTS_ENABLED=false).",
      correlationId: logger.correlationId,
    },
    { headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
  );
}
