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


const createSchema = z.object({
  property_id: uuidSchema,
  unit_id: uuidSchema.nullable().optional(),
  category: z.enum(["plumbing","electrical","appliance","structural","cleaning","pest_control","security","internet","other"]),
  priority: z.enum(["low","normal","high","urgent"]).default("normal"),
  title: z.string().trim().min(5).max(160),
  description: z.string().trim().min(10).max(8000),
  requested_access_start: z.string().datetime().nullable().optional(),
  requested_access_end: z.string().datetime().nullable().optional(),
}).strict();

export async function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireRole("agent");
    const rl = await enforceRateLimit(`${profileId}:agent:maintenance:create`, "mutation");
    if (rl) return rl;

    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return fail("validation_failed", "Invalid maintenance request", { details: parsed.error.issues });
    }
    if (
      parsed.data.requested_access_start &&
      parsed.data.requested_access_end &&
      new Date(parsed.data.requested_access_end) <= new Date(parsed.data.requested_access_start)
    ) {
      return fail("validation_failed", "Requested access end must be after its start");
    }

    const supabase = (await createTypedClient()) as unknown as SupabaseClient;
    const { data, error } = await supabase.from("maintenance_requests").insert({
      property_id: parsed.data.property_id,
      unit_id: parsed.data.unit_id ?? null,
      booking_id: null,
      requester_profile_id: profileId,
      created_by: profileId,
      category: parsed.data.category,
      priority: parsed.data.priority,
      title: parsed.data.title,
      description: parsed.data.description,
      requested_access_start: parsed.data.requested_access_start ?? null,
      requested_access_end: parsed.data.requested_access_end ?? null,
    }).select("id,property_id,unit_id,category,priority,title,description,status,created_at").single();

    if (error) {
      if (error.code === "42501") return fail("unauthorized", "You do not have maintenance-create access for this property");
      if (error.code === "23503" || error.code === "23514") return fail("validation_failed", "Property or unit is invalid");
      return fail("internal_error", "Could not create maintenance request");
    }
    return ok(data);
  });
}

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
