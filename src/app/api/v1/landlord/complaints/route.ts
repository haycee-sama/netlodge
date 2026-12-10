import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireRole } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";\nimport { serviceClient } from "@/lib/api/service-client";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";
export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireRole("landlord");
    const rl = await enforceRateLimit(profileId + ":landlord:complaints:list", "read");
    if (rl) return rl;
    const params = new URL(request.url).searchParams;
    const perPage = Math.min(50, Math.max(1, Number(params.get("per_page") ?? 25) || 25));
    const supabase = (await createTypedClient()) as unknown as SupabaseClient;
    const { data, error } = await supabase.from("tenant_complaints")
      .select("id,property_id,unit_id,booking_id,requester_profile_id,category,priority,subject,description,status,created_at,updated_at,tenant_complaint_updates(id,actor_profile_id,visibility,update_type,message,created_at)")
      .order("created_at", { ascending: false }).limit(perPage);
    if (error) return fail("internal_error", "Could not load complaint queue");
    return ok(data ?? []);
  });
}
