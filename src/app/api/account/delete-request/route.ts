import { NextRequest, NextResponse } from "next/server";
import { securityCheck } from "@/lib/security/api-security";
import { requestAccountDeletion, fetchAccountDeletionStatus } from "@/lib/supabase/ndpa-service";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * GET /api/account/delete-request
 * Returns the current user's pending (or most recent) deletion request.
 *
 * POST /api/account/delete-request
 * Body: { reason: string }
 * Requests account deletion. Rejects if user has active bookings.
 * 14-day cooling-off period before processing.
 */
export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "deletion-status", { capacity: 30, refillPerSecond: 2 });
  if (sec) return sec;

  const status = await fetchAccountDeletionStatus(request);
  return NextResponse.json({ status });
}

export async function POST(request: NextRequest) {
  const sec = await securityCheck(request, "deletion-request", { capacity: 3, refillPerSecond: 0.1 });
  if (sec) return sec;

  let body: { reason?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body.reason || body.reason.trim().length < 10) {
    return NextResponse.json(
      { error: "reason must be at least 10 characters" },
      { status: 400 },
    );
  }

  const result = await requestAccountDeletion(body.reason.trim(), request);
  if (result.error) {
    // Active booking rejection is a 400 (user action required)
    // Auth errors are 401
    const isAuthError = result.error.includes("Not authenticated");
    return NextResponse.json(
      { error: result.error },
      { status: isAuthError ? 401 : 400 },
    );
  }

  return NextResponse.json({
    success: true,
    requestId: result.requestId,
    scheduledDeletionAt: result.scheduledDeletionAt,
    message: "Account deletion requested. 14-day cooling-off period starts now. You can cancel at any time before the scheduled deletion date.",
  }, { status: 201 });
}
