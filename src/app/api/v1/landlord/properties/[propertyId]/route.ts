import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePropertyManagement } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const updatePropertySchema = z.object({
  name: z.string().min(1).max(200).optional(),
  description: z.string().max(5000).optional(),
  university_id: z.string().uuid().optional().nullable(),
  state_id: z.string().uuid().optional().nullable(),
  city_id: z.string().uuid().optional().nullable(),
  neighbourhood_id: z.string().uuid().optional().nullable(),
  address: z.string().max(500).optional(),
  house_rules: z.string().max(5000).optional(),
  contact_phone: z.string().max(30).optional(),
}).strict();

/** GET /api/v1/landlord/properties/[propertyId] — own property detail. */
export async function GET(_request: Request, { params }: { params: Promise<{ propertyId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId } = await params;
    // L-9: validate the path param before it reaches the ownership RPC.
    if (!uuidSchema.safeParse(propertyId).success) return fail("invalid_uuid", "Invalid property id");
    const { profileId } = await requirePropertyManagement(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:property:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data } = await supabase
      .from("properties")
      .select("id, name, description, property_type, status, university_id, state_id, city_id, neighbourhood_id, address, house_rules, contact_phone, published_at, created_at, updated_at")
      .eq("id", propertyId)
      .maybeSingle();
    return ok(data);
  });
}

/** PATCH /api/v1/landlord/properties/[propertyId] — update own property. */
export async function PATCH(request: Request, { params }: { params: Promise<{ propertyId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId } = await params;
    if (!uuidSchema.safeParse(propertyId).success) return fail("invalid_uuid", "Invalid property id");
    const { profileId } = await requirePropertyManagement(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:property:patch`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = updatePropertySchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    const supabase = await createTypedClient();
    const { error } = await supabase.from("properties").update(parsed.data).eq("id", propertyId);
    if (error) return fail("internal_error", "Update failed");
    await supabase.rpc("log_audit_event", { p_action: "property.updated", p_resource_type: "property", p_resource_id: propertyId, p_severity: "info" });
    return ok({ updated: true });
  });
}
