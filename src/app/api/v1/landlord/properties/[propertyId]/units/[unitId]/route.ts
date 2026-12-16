import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePropertyOwnership } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { notify } from "@/lib/notifications/notify";
import { z } from "zod";

export const dynamic = "force-dynamic";

const updateUnitSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  capacity: z.number().int().min(1).max(20).optional(),
  rent_kobo: z.number().int().min(0).optional(),
  caution_fee_kobo: z.number().int().min(0).optional(),
  legal_fee_kobo: z.number().int().min(0).optional(),
  available_from: z.string().date().optional().nullable(),
  status: z.enum(["available", "held", "maintenance", "off_market"]).optional(),
}).strict();

/** GET /api/v1/landlord/properties/[propertyId]/units/[unitId] — unit detail. */
export async function GET(_request: Request, { params }: { params: Promise<{ propertyId: string; unitId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId, unitId } = await params;
    const { profileId } = await requirePropertyOwnership(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:unit:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data } = await supabase
      .from("units")
      .select("id, name, unit_type, status, capacity, rent_kobo, caution_fee_kobo, legal_fee_kobo, available_from, created_at, updated_at")
      .eq("id", unitId)
      .eq("property_id", propertyId)
      .maybeSingle();
    if (!data) return fail("not_found", "Resource not available");
    return ok(data);
  });
}

/** PATCH /api/v1/landlord/properties/[propertyId]/units/[unitId] — update unit. */
export async function PATCH(request: Request, { params }: { params: Promise<{ propertyId: string; unitId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId, unitId } = await params;
    const { profileId } = await requirePropertyOwnership(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:unit:patch`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = updateUnitSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    const supabase = await createTypedClient();
    const { data: updatedUnit, error } = await supabase.from("units")
      .update(parsed.data).eq("id", unitId).eq("property_id", propertyId)
      .select("id").maybeSingle();
    if (error) return fail("internal_error", "The room could not be updated. Please try again.");
    if (!updatedUnit) return fail("not_found", "Room not found in this property.");
    await notify({ recipientIds: [profileId], type: "property_update", title: "Room inventory updated", body: "A room or unit in your property inventory was updated.", href: `/landlord/properties/${propertyId}/inventory`, category: "informational", entityType: "property", entityId: propertyId });
    return ok({ updated: true });
  });
}
