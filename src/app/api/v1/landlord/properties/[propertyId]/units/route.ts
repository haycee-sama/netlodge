import { ok, created, fail } from "@/lib/api/response";
import { requirePropertyManagement } from "@/lib/auth/authorization";
import { apiHandler } from "@/lib/api/handler";
import { koboAmount, uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

// L-8: reuse the shared koboAmount validator instead of inline
// z.number().int().min(0), so money rules stay in one place.
const createUnitSchema = z.object({
  name: z.string().min(1).max(200),
  unit_type: z.enum(["single_room", "self_contain", "shared_room", "bed_space", "apartment", "studio"]),
  capacity: z.number().int().min(1).max(20).default(1),
  rent_kobo: koboAmount,
  caution_fee_kobo: koboAmount.default(0),
  legal_fee_kobo: koboAmount.default(0),
  available_from: z.string().date().optional().nullable(),
}).strict();

/** GET /api/v1/landlord/properties/[propertyId]/units — list units in an owned property. (apiHandler pilot) */
export const GET = apiHandler(
  { auth: "required", rateLimit: { key: "landlord:units:get", tier: "read" } },
  async ({ params, supabase }) => {
    const { propertyId } = params;
    // L-9: validate the path param before it reaches the DB (RPC). A malformed
    // id would otherwise 500 inside requirePropertyManagement; 400 is correct.
    if (!uuidSchema.safeParse(propertyId).success) return fail("invalid_uuid", "Invalid property id");
    const { profileId } = await requirePropertyManagement(propertyId);
    const { data } = await supabase
      .from("units")
      .select("id, name, unit_type, status, capacity, rent_kobo, caution_fee_kobo, legal_fee_kobo, available_from, created_at")
      .eq("property_id", propertyId)
      .order("created_at", { ascending: false });
    return ok(data ?? []);
  },
);

/** POST /api/v1/landlord/properties/[propertyId]/units — create a unit in an owned property. (apiHandler pilot) */
export const POST = apiHandler(
  {
    auth: "required",
    rateLimit: { key: "landlord:units:post", tier: "mutation" },
    bodySchema: createUnitSchema,
  },
  async ({ params, body, supabase }) => {
    const { propertyId } = params;
    if (!uuidSchema.safeParse(propertyId).success) return fail("invalid_uuid", "Invalid property id");
    const { profileId } = await requirePropertyManagement(propertyId);
    const parsed = body as z.infer<typeof createUnitSchema>;
    const { data, error } = await supabase
      .from("units")
      .insert({ ...parsed, property_id: propertyId, status: "available" })
      .select("id, name, unit_type, status, capacity, rent_kobo, created_at")
      .single();
    if (error) return fail("internal_error", "Unit creation failed");
    return created(data);
  },
);
