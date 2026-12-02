/**
 * POST /api/v1/agent/assignments/[id]/accept — agent accepts a pending
 * assignment invitation.
 *
 * Delegates to the atomic accept_assignment() SECURITY DEFINER RPC, which
 * enforces identity (auth.uid -> self_profile_id), account-active, row lock,
 * ownership (agent_user_id = caller), and pending-state, and writes the audit
 * row — all in one transaction. The route never returns HTTP 200 unless the
 * RPC committed both the state transition and the audit insert.
 *
 * Design: docs/api/AGENT_ASSIGNMENT_ACCEPT_REJECT_DEFECT_ANALYSIS.md §14.6.
 * No client-supplied identity or status; no service-role credentials; stable
 * SQLSTATE-based error mapping; no swallowed errors; no false-success.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { mapAssignmentRpcError } from "@/lib/api/assignment-rpc-errors";

export const dynamic = "force-dynamic";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid assignment id");

    // Identity + account-active gate. profileId is server-derived and is NOT
    // passed to the RPC — the RPC re-derives identity from auth.uid().
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(
      `${profileId}:agent:assignment:accept`,
      "mutation",
    );
    if (rl) return rl;

    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("accept_assignment", {
      p_assignment_id: parsed.data,
    });

    // NO swallowed errors. Every RPC error is mapped to a stable non-200
    // response. HTTP 200 only when error is falsy AND data (the returned
    // assignment id) is present.
    const mapped = mapAssignmentRpcError(error);
    if (mapped) return mapped;

    return ok({ accepted: true, assignment_id: data });
  });
}
