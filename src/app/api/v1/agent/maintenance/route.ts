/**
 * GET /api/v1/agent/maintenance — maintenance queue for properties where
 * the current Agent has the explicit maintenance read capability.
 * RLS performs the final per-property filtering.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireRole } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  property_id: uuidSchema.optional(),
  status: z.enum(["submitted", "triaged", "assigned", "in_progress", "blocked", "completed", "closed", "cancelled"]).optional(),
  per_page: z.coerce.number().int().min(1).max(50).default(25),
}).strict();

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireRole("agent");
    const rl = await enforceRateLimit(`${profileId}:agent:maintenance:list`, "read");
    if (rl) return rl;

    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams.entries()));
    if (!parsed.success) return fail("validation_failed", "Invalid query parameters", { details: parsed.error.issues });

    const supabase = (await createTypedClient()) as unknown as SupabaseClient;
    let query = supabase
      .from("maintenance_requests")
      .select("id, property_id, unit_id, booking_id, requester_profile_id, category, priority, title, description, status, requested_access_start, requested_access_end, created_at, updated_at, maintenance_work_updates(id, update_type, visibility, message, created_at)")
      .order("created_at", { ascending: true })
      .limit(parsed.data.per_page);

    if (parsed.data.property_id) query = query.eq("property_id", parsed.data.property_id);
    if (parsed.data.status) query = query.eq("status", parsed.data.status);

    const { data, error } = await query;
    if (error) return fail("internal_error", "Could not load maintenance queue");
    return ok(data ?? []);
  });
}
