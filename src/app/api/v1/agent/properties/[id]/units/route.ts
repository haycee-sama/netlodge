import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireActiveAssignment } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(50).default(20),
}).strict();

/** GET /api/v1/agent/properties/[id]/units — units in an assigned property. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id: propertyId } = await params;
    const { profileId } = await requireActiveAssignment(propertyId);
    const rl = await enforceRateLimit(`${profileId}:agent:units:get`, "read"); if (rl) return rl;
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    // M-S8: an invalid query must be rejected (400), not silently reported as
    // an empty success.
    if (!parsed.success) return fail("validation_failed", "Invalid query parameters", { details: parsed.error.flatten().fieldErrors });
    const supabase = await createTypedClient();
    const from = (parsed.data.page - 1) * parsed.data.per_page;
    const { data, count, error } = await supabase
      .from("units")
      .select("id, name, unit_type, status, capacity, rent_kobo, caution_fee_kobo, legal_fee_kobo, available_from, created_at", { count: "exact" })
      .eq("property_id", propertyId)
      .order("created_at", { ascending: false })
      .range(from, from + parsed.data.per_page - 1);
    // M-S8: a DB error on the units list must NOT be reported as empty.
    if (error) {
      console.error("[agent/properties/[id]/units] query failed", { code: error.code, message: error.message, profileId, propertyId });
      return fail("internal_error", "Lookup failed");
    }
    return ok(data ?? [], { pagination: { page: parsed.data.page, perPage: parsed.data.per_page, total: count ?? 0 } });
  });
}
