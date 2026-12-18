import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, created, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(50).default(20),
}).strict();

const createPropertySchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(5000).optional(),
  property_type: z.enum(["hostel_block", "apartment_building", "terrace_house", "detached_house", "self_contain_block", "shared_house"]),
  university_id: z.string().uuid().optional().nullable(),
  state_id: z.string().uuid().optional().nullable(),
  city_id: z.string().uuid().optional().nullable(),
  neighbourhood_id: z.string().uuid().optional().nullable(),
  address: z.string().max(500).optional(),
  house_rules: z.string().max(5000).optional(),
  contact_phone: z.string().max(30).optional(),
}).strict();

/** GET /api/v1/landlord/properties — list own properties. */
export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("landlord.properties.read_own");
    const rl = await enforceRateLimit(`${profileId}:landlord:properties:get`, "read"); if (rl) return rl;
    const parsed = listQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail("validation_failed", "Invalid property list filters", { details: parsed.error.issues });
    const { page, per_page: perPage } = parsed.data;
    const from = (page - 1) * perPage;
    const supabase = await createTypedClient();
    const { data, count, error } = await supabase
      .from("property_ownerships")
      .select("property_id, ownership_share, is_primary_owner, assigned_at, properties(id, name, property_type, status, published_at, address, universities(name), cities(name))", { count: "exact" })
      .eq("landlord_user_id", profileId)
      .order("assigned_at", { ascending: false })
      .range(from, from + perPage - 1);
    if (error) return fail("internal_error", "Could not load owned properties");
    return ok(
      (data ?? []).map((o) => ({ property_id: o.property_id, ownership_share: o.ownership_share, is_primary_owner: o.is_primary_owner, property: o.properties })),
      { pagination: { page, perPage, total: count ?? 0 } },
    );
  });
}

/** POST /api/v1/landlord/properties — create a property + ownership atomically.
 *  Uses the transactional SECURITY DEFINER RPC (migration 0024). No service-role
 *  client needed — the RPC runs as postgres and handles both INSERTs in one
 *  transaction with authorization checks inside. */
export function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("landlord.properties.create");
    const rl = await enforceRateLimit(`${profileId}:landlord:properties:post`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = createPropertySchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    const supabase = await createTypedClient();
    // Call the transactional RPC — atomic property + ownership creation.
    // The RPC derives landlord_user_id from self_profile_id() (auth session),
    // verifies has_permission, creates property (draft) + ownership, and audits.
    const { data: propertyId, error } = await supabase.rpc("create_property_with_ownership", {
      p_name: parsed.data.name,
      p_property_type: parsed.data.property_type,
      p_description: parsed.data.description ?? undefined,
      p_university_id: parsed.data.university_id ?? undefined,
      p_state_id: parsed.data.state_id ?? undefined,
      p_city_id: parsed.data.city_id ?? undefined,
      p_neighbourhood_id: parsed.data.neighbourhood_id ?? undefined,
      p_address: parsed.data.address ?? undefined,
      p_house_rules: parsed.data.house_rules ?? undefined,
      p_contact_phone: parsed.data.contact_phone ?? undefined,
    });
    if (error?.message?.includes("Landlord verification required")) {
      return fail("landlord_verification_required", "Complete landlord identity verification before creating a property.");
    }
    if (error || !propertyId) {
      console.error("[landlord/property-create] RPC failed", { profileId, code: error?.code });
      return fail("internal_error", "Property creation failed. Please try again.");
    }
    // Fetch the created property (RLS: owner can read own draft properties).
    const { data: prop } = await supabase
      .from("properties")
      .select("id, name, property_type, status, created_at")
      .eq("id", propertyId)
      .single();
    return created(prop);
  });
}
