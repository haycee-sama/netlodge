/**
 * POST /api/v1/agent/properties/[id]/submit — submit an assigned property
 * for verification. The agent must hold an active listing_agent assignment.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireActiveAssignment } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id: propertyId } = await params;
    const parsedId = uuidSchema.safeParse(propertyId);
    if (!parsedId.success) return fail("invalid_uuid", "Invalid property id");

    const { profileId } = await requireActiveAssignment(parsedId.data);
    const rl = await enforceRateLimit(`${profileId}:agent:property:submit`, "mutation");
    if (rl) return rl;

    const supabase = await createTypedClient();
    const { data: verificationCaseId, error: submitError } = await supabase.rpc(
      "submit_property_for_verification",
      { p_property_id: parsedId.data },
    );
    if (submitError) {
      if (["P0001", "55000", "55006"].includes(submitError.code ?? "")) {
        return fail("conflict", "Prepare the property verification case and required evidence before submitting, or check its current status.");
      }
      if (submitError.code === "23514") {
        return fail("validation_failed", "Required property verification evidence is missing or has been rejected.");
      }
      if (submitError.code === "42501") {
        return fail("unauthorized", "You do not have permission to submit this property.");
      }
      if (submitError.code === "P0002") {
        return fail("not_found", "Property not available");
      }
      console.error("Agent property submission RPC failed", {
        propertyId: parsedId.data,
        code: submitError.code,
        // Keep SQL diagnostics out of logs; the stable code is enough for triage.
        diagnostic: "property-verification-submit",

      });
      return fail("internal_error", "Property submission failed");
    }
    if (!verificationCaseId) return fail("conflict", "Property is not eligible for verification submission");

    return ok({
      submitted: true,
      property_id: parsedId.data,
      status: "pending_verification",
      verification_case_id: verificationCaseId,
    });
  });
}
