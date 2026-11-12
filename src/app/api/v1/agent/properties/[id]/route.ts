import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireActiveAssignment } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

/** GET /api/v1/agent/properties/[id] — assigned property detail.
 *  Requires an active, approved assignment for the EXACT property. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id: propertyId } = await params;
    const { profileId } = await requireActiveAssignment(propertyId);
    const rl = await enforceRateLimit(`${profileId}:agent:property:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data } = await supabase
      .from("properties")
      .select("id, name, description, property_type, status, address, house_rules, contact_phone, published_at, universities(name), cities(name), states(name)")
      .eq("id", propertyId)
      .maybeSingle();
    if (!data) return fail("not_found", "Resource not available");
    return ok(data);
  });
}
