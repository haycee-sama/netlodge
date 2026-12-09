/** GET /api/cron/process-deletions — identify deactivated accounts for manual review. */
import { serviceClient } from "@/lib/api/service-client";
import { authenticateCronRequest } from "@/lib/api/cron-auth";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const SCAN_LIMIT = 5000;

export async function GET(request: Request) {
  if (!authenticateCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const svc = serviceClient();

  // This endpoint only identifies candidates. It must not delete accounts:
  // legal retention, financial obligations and Auth/storage cleanup require
  // a separate approved workflow.
  const [{ data: profiles, error: profilesError }, { data: bookings, error: bookingsError }] =
    await Promise.all([
      svc.from("profiles")
        .select("id, email")
        .eq("account_status", "deactivated")
        .order("id")
        .limit(SCAN_LIMIT + 1),
      svc.from("bookings")
        .select("student_id")
        .in("status", ["confirmed", "checked_in", "occupied", "pending_payment", "payment_processing"])
        .order("student_id")
        .limit(SCAN_LIMIT + 1),
    ]);

  if (profilesError || bookingsError) {
    return NextResponse.json({ error: "Deletion candidate scan failed" }, { status: 500 });
  }

  const scanTruncated =
    (profiles?.length ?? 0) > SCAN_LIMIT || (bookings?.length ?? 0) > SCAN_LIMIT;
  const activeStudentIds = new Set((bookings ?? []).slice(0, SCAN_LIMIT).map((row) => row.student_id));
  const candidates = (profiles ?? [])
    .slice(0, SCAN_LIMIT)
    .filter((profile) => !activeStudentIds.has(profile.id));

  return NextResponse.json({
    status: scanTruncated ? "incomplete" : "scanned",
    deletion_candidates: candidates.length,
    scan_truncated: scanTruncated,
    message: "Candidates are for manual review only. No account data was deleted.",
  });
}
