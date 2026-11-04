import { NextRequest, NextResponse } from "next/server";
import { reviewVerificationCase, type ReviewInput } from "@/lib/supabase/admin-service";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * POST /api/admin/verification/[caseId]/review
 *
 * Atomically review a verification case. The RPC enforces:
 *   - Caller is verification_officer or super_admin
 *   - Caller is not reviewing their own submission
 *   - State-machine transitions are valid
 *   - Rejection / escalation / request_info require a reason
 *
 * Body:
 *   { action: 'approve'|'reject'|'request_info'|'escalate'|'assign_to_me',
 *     reason?: string, notes?: string, escalateTo?: 'super_admin'|'finance_admin' }
 *
 * GA-SEC-001 FIX: Added securityCheck (CSRF validateOrigin + rate limit) at
 * the top of the handler. Previously this route relied solely on the
 * requireRole() check inside reviewVerificationCase() — which enforced
 * authorization but not CSRF. The SameSite=Lax cookie setting provided
 * partial mitigation, but defense-in-depth requires explicit origin
 * validation on every mutation.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ caseId: string }> }) {
  // CSRF + rate limit (capacity 30, refill 2/s = burst of 30 then sustained 2/s)
  const sec = await securityCheck(request, "admin-verification-review", { capacity: 30, refillPerSecond: 2 });
  if (sec) return sec;

  const { caseId } = await params;
  if (!caseId) return NextResponse.json({ error: "caseId is required" }, { status: 400 });

  let body: ReviewInput;
  try {
    body = (await request.json()) as ReviewInput;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body.action || !["approve", "reject", "request_info", "escalate", "assign_to_me"].includes(body.action)) {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }

  const result = await reviewVerificationCase(caseId, body, request);
  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json(result.data);
}
