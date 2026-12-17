/**
 * POST /api/v1/landlord/properties/[propertyId]/submit
 *
 * Submit a draft property for verification. Property ownership/assignment
 * and the dedicated submit permission are both checked before mutation.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePropertyOwnership, requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: Promise<{ propertyId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId } = await params;
    const parsedId = uuidSchema.safeParse(propertyId);
    if (!parsedId.success) return fail("invalid_uuid", "Invalid property id");

    const { profileId } = await requirePropertyOwnership(parsedId.data);
    await requirePermission("landlord.properties.submit_verification");
    const rl = await enforceRateLimit(`${profileId}:landlord:property:submit`, "mutation");
    if (rl) return rl;

    const supabase = await createTypedClient();
    const { data: verificationCaseId, error: submitError } = await supabase.rpc(
      "submit_property_for_verification",
      { p_property_id: parsedId.data },
    );
    if (submitError) {
      if (["P0001", "23514", "55000", "55006"].includes(submitError.code ?? "")) {
        return fail("conflict", submitError.message || "Upload the required documents for this property before submitting it for verification.");
      }
      console.error("Landlord property submission RPC failed", {
        propertyId: parsedId.data,
        code: submitError.code ?? "unknown",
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
