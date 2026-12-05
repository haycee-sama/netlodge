/** GET /api/cron/process-deletions — process account deletion requests. */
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
  const logger = createJobLogger("cron/process-deletions", request.headers.get(CORRELATION_ID_HEADER));
  const startedAt = Date.now();
  const svc: any = serviceClient();
  // Check for accounts with account_status = 'deactivated' that have no active bookings
  // Two-step query: PostgREST doesn't support SQL subqueries in .not("in").
  const { data: activeStudentIds } = await svc
    .from("bookings").select("student_id")
    .in("status", ['confirmed','checked_in','occupied','pending_payment','payment_processing']);
  const activeIdArray = (activeStudentIds ?? []).map((b: any) => b.student_id).filter(Boolean);
  let profilesQuery = svc
    .from("profiles").select("id, email")
    .eq("account_status", "deactivated");
  if (activeIdArray.length > 0) {
    profilesQuery = profilesQuery.filter("id", "not.in", `(${activeIdArray.join(",")})`);
  }
  const { data: candidates, error } = await profilesQuery;

  if (error) {
    logger.error("process-deletions.scan_failed", { err: error });
    return NextResponse.json(
      { status: "scan_failed", correlationId: logger.correlationId },
      { status: 500, headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
    );
  }

  // For now, just report — actual deletion requires careful data retention handling
  logger.info("process-deletions.completed", {
    outcome: "completed",
    deletion_candidates: candidates?.length ?? 0,
    durationMs: Date.now() - startedAt,
  });
  return NextResponse.json(
    {
      status: "scanned",
      deletion_candidates: candidates?.length ?? 0,
      message: "Deletion candidates identified. Manual review required before actual deletion.",
      correlationId: logger.correlationId,
    },
    { headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
  );
}
