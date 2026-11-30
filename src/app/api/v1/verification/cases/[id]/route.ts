/**
 * GET /api/v1/verification/cases/[id] — own case detail.
 * PATCH /api/v1/verification/cases/[id] — resubmit a case.
 * ===========================================================================
 * Phase 5.4 + Phase 5.6 §8 review.
 *
 * The PATCH resubmission previously used the service-role client to UPDATE
 * verification_cases because the RLS UPDATE policy required officer
 * permission (applicants could not UPDATE their own case directly).
 *
 * Phase 5.6 replaces that workaround with a SECURITY DEFINER RPC,
 * `resubmit_verification_case(p_case_id)`, which:
 *   - derives the actor from the authenticated session (not caller-supplied),
 *   - verifies case ownership inside the transactional boundary,
 *   - only permits transitions from 'rejected' / 'resubmission_required' -> 'pending',
 *   - updates ONLY non-reviewer fields (status, submitted_at, reviewed_at=NULL,
 *     decision_notes=NULL). It does NOT touch reviewed_by.
 *   - writes a trusted audit event in the same transaction.
 *
 * The applicant still cannot UPDATE verification_cases generally — the RPC
 * is the narrowly-scoped path. The applicant UPDATE policy on
 * verification_cases is NOT broadened.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  resubmit: z.boolean().optional(),
  submit_for_review: z.boolean().optional(),
}).strict();

/** GET /api/v1/verification/cases/[id] — own case detail. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid case id");
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:verification:case:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data } = await supabase
      .from("verification_cases")
      .select("id, entity_type, status, submitted_at, reviewed_at, decision_notes, created_at, updated_at")
      .eq("id", parsed.data)
      .eq("entity_user_id", profileId)
      .maybeSingle();
    if (!data) return fail("not_found", "Resource not available");
    const { data: decisions } = await supabase
      .from("verification_decisions")
      .select("decision, reason, decided_at")
      .eq("verification_case_id", parsed.data)
      .order("decided_at", { ascending: false });
    return ok({
      ...data,
      decisions: (decisions ?? []).map((d) => ({
        decision: d.decision,
        reason: d.reason,
        decided_at: d.decided_at,
      })),
    });
  });
}

/** PATCH /api/v1/verification/cases/[id] — resubmit a case (via RPC). */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid case id");
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:verification:case:patch`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsedBody = patchSchema.safeParse(body);
    if (!parsedBody.success) return fail("validation_failed", "Validation failed", { details: parsedBody.error.issues });
    if (!parsedBody.data.resubmit && !parsedBody.data.submit_for_review) {
      return fail("invalid_request", "No valid update operation specified");
    }

    const supabase = await createTypedClient();

    // Two-step flow: submitting a freshly-created draft (not_submitted) for
    // review. Uses the SECURITY DEFINER RPC `submit_verification_case`,
    // which derives the actor from the session, verifies ownership, requires
    // at least one uploaded document, and atomically moves the case to
    // `pending` with submitted_at=now().
    if (parsedBody.data.submit_for_review) {
      const { data, error } = await supabase.rpc("submit_verification_case", {
        p_case_id: parsed.data,
      });
      if (error) {
        const msg = error.message || "";
        if (/case not found|not your case/i.test(msg)) return fail("not_found", "Resource not available");
        if (/not in a submittable state/i.test(msg)) return fail("conflict", "Case is not in a submittable state");
        if (/no uploaded documents/i.test(msg)) return fail("conflict", "Upload at least one document before submitting");
        if (/not authenticated|account not active/i.test(msg)) return fail("unauthorized", "Not authorized");
        console.error("[verification/cases/[id]] submit_for_review failed", { caseId: parsed.data, code: error.code, message: msg });
        return fail("internal_error", "Submission failed");
      }
      return ok({ updated: true, case_id: data, status: "pending" });
    }

    // Otherwise: resubmit (rejected / resubmission_required -> pending)

    // Atomic, safeguarded RPC. Actor is derived inside the function from the
    // authenticated session — not from the request body or URL.
    const { data, error } = await supabase.rpc("resubmit_verification_case", {
      p_case_id: parsed.data,
    });

    if (error) {
      const msg = error.message || "";
      if (/case not found|not your case/i.test(msg)) return fail("not_found", "Resource not available");
      if (/not resubmittable/i.test(msg)) return fail("conflict", `Case status is not resubmittable`);
      if (/not authenticated|account not active/i.test(msg)) return fail("unauthorized", "Not authorized");
      return fail("internal_error", "Resubmission failed");
    }

    return ok({ updated: true, case_id: data, status: "pending" });
  });
}
