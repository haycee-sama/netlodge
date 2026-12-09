import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireRole } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";
const bodySchema = z.object({
  property_id: uuidSchema, title: z.string().trim().min(3).max(160),
  description: z.string().trim().max(4000).optional(),
  priority: z.enum(["low","normal","high","urgent"]).default("normal"),
  due_at: z.string().datetime().nullable().optional(),
  assigned_agent_profile_id: uuidSchema.nullable().optional(),
}).strict();

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireRole("landlord");
    const rl = await enforceRateLimit(profileId + ":landlord:team-tasks:list", "read");
    if (rl) return rl;
    const params = new URL(request.url).searchParams;
    const perPage = Math.min(50, Math.max(1, Number(params.get("per_page") ?? 25) || 25));
    const supabase = (await createTypedClient()) as unknown as SupabaseClient;
    const { data, error } = await supabase.from("property_team_tasks")
      .select("id,property_id,title,description,status,priority,due_at,assigned_agent_profile_id,created_by_profile_id,completed_at,created_at,updated_at,property_team_task_updates(id,actor_profile_id,from_status,to_status,message,created_at)")
      .order("due_at", { ascending: true, nullsFirst: false }).limit(perPage);
    if (error) return fail("internal_error", "Could not load team tasks");
    return ok(data ?? []);
  });
}

export async function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireRole("landlord");
    const rl = await enforceRateLimit(profileId + ":landlord:team-tasks:create", "mutation");
    if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    const supabase = (await createTypedClient()) as unknown as SupabaseClient;
    const { data, error } = await supabase.from("property_team_tasks").insert({
      ...parsed.data, created_by_profile_id: profileId,
      description: parsed.data.description ?? null, due_at: parsed.data.due_at ?? null,
      assigned_agent_profile_id: parsed.data.assigned_agent_profile_id ?? null,
    }).select("id,property_id,title,status,priority,due_at,assigned_agent_profile_id,created_at").single();
    if (error) return fail(error.code === "42501" ? "unauthorized" : "internal_error", "Could not create team task");
    return ok(data);
  });
}
