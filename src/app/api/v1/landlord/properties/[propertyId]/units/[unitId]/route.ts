import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePropertyManagement } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { koboAmount, uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

// L-8: reuse koboAmount instead of inline z.number().int().min(0).
const updateUnitSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  capacity: z.number().int().min(1).max(20).optional(),
  rent_kobo: koboAmount.optional(),
  caution_fee_kobo: koboAmount.optional(),
  legal_fee_kobo: koboAmount.optional(),
  available_from: z.string().date().optional().nullable(),
  status: z.enum(["available", "held", "maintenance", "off_market"]).optional(),
}).strict();

/** GET /api/v1/landlord/properties/[propertyId]/units/[unitId] — unit detail. */
export async function GET(_request: Request, { params }: { params: Promise<{ propertyId: string; unitId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId, unitId } = await params;
    // L-9: validate both path params before any DB use.
    if (!uuidSchema.safeParse(propertyId).success) return fail("invalid_uuid", "Invalid property id");
    if (!uuidSchema.safeParse(unitId).success) return fail("invalid_uuid", "Invalid unit id");
    const { profileId } = await requirePropertyManagement(propertyId);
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
    if (!uuidSchema.safeParse(propertyId).success) return fail("invalid_uuid", "Invalid property id");
    if (!uuidSchema.safeParse(unitId).success) return fail("invalid_uuid", "Invalid unit id");
    const { profileId } = await requirePropertyManagement(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:unit:patch`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = updateUnitSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    const supabase = await createTypedClient();
    const { error } = await supabase.from("units").update(parsed.data).eq("id", unitId).eq("property_id", propertyId);
    if (error) return fail("internal_error", "Update failed");
    return ok({ updated: true });
  });
}
