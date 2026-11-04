import { NextRequest, NextResponse } from "next/server";
import { securityCheck } from "@/lib/security/api-security";
import { cancelAccountDeletion } from "@/lib/supabase/ndpa-service";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * POST /api/account/delete-cancel
 * Body: { reason?: string }
 * Cancels a pending account deletion request (within the 14-day cooling-off).
 */
export async function POST(request: NextRequest) {
  const sec = await securityCheck(request, "deletion-cancel", { capacity: 10, refillPerSecond: 1 });
  if (sec) return sec;

  let body: { reason?: string } = {};
  try {
    body = await request.json();
  } catch {
    // Body is optional
  }

  const result = await cancelAccountDeletion(body.reason, request);
  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  return NextResponse.json({
    success: true,
    message: "Account deletion cancelled. Your account is no longer scheduled for deletion.",
  });
}
