import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, created, fail } from "@/lib/api/response";
import { requirePropertyOwnership } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { notify } from "@/lib/notifications/notify";
import { z } from "zod";

export const dynamic = "force-dynamic";

const createUnitSchema = z.object({
  name: z.string().min(1).max(200),
  unit_type: z.enum(["single_room", "self_contain", "shared_room", "bed_space", "apartment", "studio"]),
  capacity: z.number().int().min(1).max(20).default(1),
  rent_kobo: z.number().int().min(0),
  caution_fee_kobo: z.number().int().min(0).default(0),
  legal_fee_kobo: z.number().int().min(0).default(0),
  available_from: z.string().date().optional().nullable(),
}).strict();

/** GET /api/v1/landlord/properties/[propertyId]/units — list units in an owned property. */
export async function GET(_request: Request, { params }: { params: Promise<{ propertyId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId } = await params;
    const { profileId } = await requirePropertyOwnership(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:units:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data } = await supabase
      .from("units")
      .select("id, name, unit_type, status, capacity, rent_kobo, caution_fee_kobo, legal_fee_kobo, available_from, created_at, floor_id, floors!units_floor_property_fkey(id, label, level)")
      .eq("property_id", propertyId)
      .order("created_at", { ascending: false });
    return ok(data ?? []);
  });
}

/** POST /api/v1/landlord/properties/[propertyId]/units — create a unit in an owned property. */
export async function POST(request: Request, { params }: { params: Promise<{ propertyId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId } = await params;
    const { profileId } = await requirePropertyOwnership(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:units:post`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = createUnitSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    const supabase = await createTypedClient();
    const { data, error } = await supabase
      .from("units")
      .insert({ ...parsed.data, property_id: propertyId, status: "available" })
      .select("id, name, unit_type, status, capacity, rent_kobo, created_at")
      .single();
    if (error) return fail("internal_error", "Unit creation failed");
    await notify({ recipientIds: [profileId], type: "property_update", title: "Room added to inventory", body: "A new room or unit was added to your property inventory.", href: `/landlord/properties/${propertyId}/inventory`, category: "informational", entityType: "property", entityId: propertyId });
    return created(data);
  });
}
