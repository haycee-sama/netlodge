import { NextRequest, NextResponse } from "next/server";
import { fetchDisputeById } from "@/lib/supabase/finance-service";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * GET /api/admin/finance/disputes/[disputeId]
 *
 * Returns the full dispute record, its transitions (audit history), and
 * uploaded evidence. finance_admin, super_admin, or support_staff only —
 * enforced by fetchDisputeById.
 *
 * Response includes:
 *   - DisputeRow fields (id, reference, booking_id, student_id, landlord_id, subject, description, status, amount, resolved_at, resolved_by, resolution_notes, escalated_to, escalated_at, sla_deadline, created_at, updated_at)
 *   - transitions: DisputeTransition[] (immutable audit log)
 *   - evidence: DisputeEvidence[] (uploaded files)
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ disputeId: string }> },
) {
  const sec = await securityCheck(request, "finance-dispute-detail", { capacity: 30, refillPerSecond: 2 });
  if (sec) return sec;

  const { disputeId } = await params;
  if (!disputeId) {
    return NextResponse.json({ error: "disputeId is required" }, { status: 400 });
  }

  const result = await fetchDisputeById(disputeId, request);
  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json(result.data);
}
