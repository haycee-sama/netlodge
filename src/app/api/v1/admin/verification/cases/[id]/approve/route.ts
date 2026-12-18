import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAuth } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";
const decisionSchema = z.object({ reason: z.string().min(1).max(1000) }).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid case id");

    // The database RPC performs entity-specific permission checks, locks the
    // case, writes the decision/profile/audit records and commits atomically.
    const { profileId } = await requireAuth();
    const rl = await enforceRateLimit(`${profileId}:admin:verif:approved`, "mutation");
    if (rl) return rl;

    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsedBody = decisionSchema.safeParse(body);
    if (!parsedBody.success) {
      return fail("validation_failed", "Reason required", { details: parsedBody.error.issues });
    }

    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("decide_verification_case_atomic", {
      p_case_id: parsed.data,
      p_decision: "approved",
      p_decision_notes: parsedBody.data.reason,
    });

    if (error) {
      if (error.code === "42501") return fail("missing_permission", "You are not authorized to decide this case");
      if (error.code === "P0002") return fail("not_found", "Case not found");
      if (error.code === "23514") {
        return fail("conflict", "Every required document must be individually approved before the case can be approved.");
      }
      if (error.code === "55006" || error.code === "23505") {
        return fail("conflict", "Case is no longer in a reviewable state");
      }
      return fail("internal_error", "Verification decision failed");
    }

    return ok({ decided: true, decision: "approved", status: data ?? "approved" });
  });
}
