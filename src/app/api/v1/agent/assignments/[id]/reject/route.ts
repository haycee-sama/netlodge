/**
 * POST /api/v1/agent/assignments/[id]/reject — agent rejects a pending
 * assignment invitation.
 *
 * Delegates to the atomic reject_assignment() SECURITY DEFINER RPC, which
 * enforces identity (auth.uid -> self_profile_id), account-active, row lock,
 * ownership (agent_user_id = caller), and pending-state, records the optional
 * reason, and writes the audit row — all in one transaction. The route never
 * returns HTTP 200 unless the RPC committed both the state transition and the
 * audit insert.
 *
 * Design: docs/api/AGENT_ASSIGNMENT_ACCEPT_REJECT_DEFECT_ANALYSIS.md §14.6.
 * No client-supplied identity or status; no service-role credentials; stable
 * SQLSTATE-based error mapping; no swallowed errors; no false-success.
 */
import { z } from "zod";
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { API_ERROR_CODES } from "@/lib/api/errors";
import { createRequestLogger } from "@/lib/api/logger";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { mapAssignmentRpcError } from "@/lib/api/assignment-rpc-errors";

export const dynamic = "force-dynamic";

const rejectBodySchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid assignment id");

    // Parse the optional rejection reason (max 500 chars). The DB function
    // enforces the same bound as defense-in-depth. Read the body defensively:
    // a missing/empty/non-JSON body is treated as "no reason". We do NOT rely
    // on Content-Length (it is absent for chunked bodies and undici Requests).
    let reason: string | undefined;
    try {
      const text = await req.text();
      if (text.trim()) {
        const parsedBody = rejectBodySchema.safeParse(JSON.parse(text));
        if (!parsedBody.success) {
          return fail("validation_failed", "Invalid request body");
        }
        reason = parsedBody.data.reason || undefined;
      }
    } catch {
      // Empty or non-JSON body: no reason. (Not a client error — reject with
      // no reason is a legitimate call.)
    }

    // Identity + account-active gate. profileId is server-derived and is NOT
    // passed to the RPC — the RPC re-derives identity from auth.uid().
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(
      `${profileId}:agent:assignment:reject`,
      "mutation",
    );
    if (rl) return rl;

    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("reject_assignment", {
      p_assignment_id: parsed.data,
      ...(reason !== undefined ? { p_reason: reason } : {}),
    });

    // NO swallowed errors. Every RPC error is mapped to a stable non-200
    // response. HTTP 200 only when error is falsy AND data is present.
    const mapped = mapAssignmentRpcError(error);
    if (mapped) return mapped;

    // Defensive success guard (C5): the function returns the assignment id on
    // success and raises on failure, so a falsy/empty data should not occur.
    // If it ever does (function-signature change, PostgREST edge case), do NOT
    // return a false 200 — treat as internal error, log server-side, and
    // respond with the generic envelope (no raw DB details).
    if (!data) {
      const logger = createRequestLogger({});
      logger.error("reject_assignment RPC returned no error but no data", {});
      return fail(API_ERROR_CODES.INTERNAL, "Could not complete the request");
    }

    return ok({ rejected: true, assignment_id: data });
  });
}
