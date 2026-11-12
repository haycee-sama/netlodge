import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireActiveAssignment } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

/** GET /api/v1/agent/properties/[id]/units/[unitId] — unit detail in an assigned property.
 *  Verifies both the property assignment AND the unit-to-property relationship. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; unitId: string }> }) {
  return withErrorHandling(async () => {
    const { id: propertyId, unitId } = await params;
    const parsed = uuidSchema.safeParse(unitId);
    if (!parsed.success) return fail("invalid_uuid", "Invalid unit id");
    const { profileId } = await requireActiveAssignment(propertyId);
    const rl = await enforceRateLimit(`${profileId}:agent:unit:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    // Query unit filtered by BOTH unit_id AND property_id (prevents cross-property access)
    const { data } = await supabase
      .from("units")
      .select("id, name, unit_type, status, capacity, rent_kobo, caution_fee_kobo, legal_fee_kobo, available_from, created_at, updated_at")
      .eq("id", parsed.data)
      .eq("property_id", propertyId)
      .maybeSingle();
    if (!data) return fail("not_found", "Resource not available");
    return ok(data);
  });
}
