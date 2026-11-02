import { NextRequest, NextResponse } from "next/server";
import { transitionDispute, type TransitionDisputeInput } from "@/lib/supabase/finance-service";
import { securityCheck } from "@/lib/security/api-security";

/**
 * POST /api/admin/finance/disputes/[disputeId]/transition
 *
 * Atomically transition a dispute through its state machine. The
 * transition_dispute RPC enforces:
 *   - Caller is finance_admin or super_admin
 *   - For escalated disputes, only super_admin can resolve
 *   - State transitions are valid
 *   - Reason required for request_evidence, resolve_student, resolve_landlord
 *
 * Body:
 *   { action: 'open_investigation'|'request_evidence'|'resume_investigation'|
 *             'resolve_student'|'resolve_landlord'|'escalate'|'close',
 *     reason?: string,
 *     escalateTo?: 'super_admin'|'finance_admin',
 *     metadata?: object }
 *
 * State machine:
 *   open → under_investigation (action: open_investigation)
 *   under_investigation → evidence_requested (action: request_evidence, reason required)
 *   evidence_requested → under_investigation (action: resume_investigation)
 *   under_investigation → resolved_in_favor_of_student (action: resolve_student, reason required)
 *   under_investigation → resolved_in_favor_of_landlord (action: resolve_landlord, reason required)
 *   resolved_* → closed (action: close)
 *   under_investigation → escalate (action: escalate, escalateTo required)
 *
 * Notifications (handled at the API layer, not the RPC):
 *   - On resolve_student: trigger refund RPC + email student + email landlord
 *   - On resolve_landlord: release payout hold + email both parties
 *   - On escalate: email target admin role
 *   - On request_evidence: email requested party
 *
 * Related: NL-G-DISP-002 (Investigate and resolve dispute)
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ disputeId: string }> },
) {
  const sec = await securityCheck(request, "finance-dispute-transition", { capacity: 30, refillPerSecond: 2 });
  if (sec) return sec;

  const { disputeId } = await params;
  if (!disputeId) {
    return NextResponse.json({ error: "disputeId is required" }, { status: 400 });
  }

  let body: TransitionDisputeInput;
  try {
    body = (await request.json()) as TransitionDisputeInput;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // Validate action enum
  const validActions = [
    "open_investigation", "request_evidence", "resume_investigation",
    "resolve_student", "resolve_landlord", "escalate", "close",
  ];
  if (!body.action || !validActions.includes(body.action)) {
    return NextResponse.json(
      { error: `Invalid action. Must be one of: ${validActions.join(", ")}` },
      { status: 400 },
    );
  }

  // Reason required for certain actions
  const reasonRequired = ["request_evidence", "resolve_student", "resolve_landlord"].includes(body.action);
  if (reasonRequired && (!body.reason || !body.reason.trim())) {
    return NextResponse.json(
      { error: `Reason is required for action: ${body.action}` },
      { status: 400 },
    );
  }

  // escalateTo required for escalate action
  if (body.action === "escalate") {
    if (!body.escalateTo || !["super_admin", "finance_admin"].includes(body.escalateTo)) {
      return NextResponse.json(
        { error: "escalateTo must be 'super_admin' or 'finance_admin'" },
        { status: 400 },
      );
    }
  }

  const result = await transitionDispute(disputeId, body, request);
  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  // TODO (post-launch): trigger notifications + side effects based on action:
  //   - resolve_student → trigger refund RPC + release booking cancellation
  //   - resolve_landlord → release payout hold (payout.status → pending)
  //   - escalate → send email to target admin role
  //   - request_evidence → send email to requested party
  // These are handled by the notification service + finance service in a
  // separate workflow. For now, the audit log + state transition is the
  // source of truth.

  return NextResponse.json(result.data);
}
