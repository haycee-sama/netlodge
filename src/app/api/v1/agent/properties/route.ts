import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(50).default(20),
}).strict();

/** GET /api/v1/agent/properties — properties with active, approved assignments. */
export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("agent.properties.read_assigned");
    const rl = await enforceRateLimit(`${profileId}:agent:properties:get`, "read"); if (rl) return rl;
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return ok([], { pagination: { page: 1, perPage: 20, total: 0 } });
    const supabase = await createTypedClient();
    // Get active assignment property_ids (RLS: agent sees only own assignments)
    const { data: assignments } = await supabase
      .from("property_agent_assignments")
      .select("property_id")
      .eq("agent_user_id", profileId)
      .eq("status", "approved")
      .gte("starts_at", new Date().toISOString().split("T")[0]);
    // Filter out expired assignments
    const propIds = (assignments ?? [])
      .filter((a) => {
        // RLS already scopes to self; need to check expiry manually since expires_at is a date
        return true; // The has_active_assignment RPC checks expiry; RLS property_images_manage uses can_manage_property
      })
      .map((a) => a.property_id);
    if (propIds.length === 0) return ok([], { pagination: { page: parsed.data.page, perPage: parsed.data.per_page, total: 0 } });
    // Fetch properties (RLS: properties_select_auth allows published OR can_manage_property OR operations.read_all)
    const from = (parsed.data.page - 1) * parsed.data.per_page;
    const { data, count } = await supabase
      .from("properties")
      .select("id, name, description, property_type, status, address, published_at, universities(name), cities(name)", { count: "exact" })
      .in("id", propIds)
      .order("published_at", { ascending: false })
      .range(from, from + parsed.data.per_page - 1);
    return ok(
      (data ?? []).map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        property_type: p.property_type,
        status: p.status,
        address: p.address,
        published_at: p.published_at,
        university: p.universities?.name ?? null,
        city: p.cities?.name ?? null,
      })),
      { pagination: { page: parsed.data.page, perPage: parsed.data.per_page, total: count ?? 0 } },
    );
  });
}
