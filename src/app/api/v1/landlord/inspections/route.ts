import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireRole } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";
const bodySchema = z.object({
  property_id: uuidSchema, unit_id: uuidSchema.nullable().optional(),
  inspection_type: z.enum(["routine","move_in","move_out","maintenance","safety","other"]),
  scheduled_at: z.string().datetime(), title: z.string().trim().min(3).max(160),
  instructions: z.string().trim().max(4000).optional(),
  assigned_agent_profile_id: uuidSchema.nullable().optional(),
}).strict();

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireRole("landlord");
    const rl = await enforceRateLimit(profileId + ":landlord:inspections:list", "read");
    if (rl) return rl;
    const params = new URL(request.url).searchParams;
    const perPage = Math.min(50, Math.max(1, Number(params.get("per_page") ?? 25) || 25));
    const supabase = (await createTypedClient()) as unknown as SupabaseClient;
    const { data, error } = await supabase.from("property_inspections")
      .select("id,property_id,unit_id,inspection_type,status,scheduled_at,title,instructions,outcome,created_by_profile_id,assigned_agent_profile_id,completed_at,created_at,updated_at,inspection_checklist_items(id,area,item,condition,notes,created_at)")
      .order("scheduled_at", { ascending: true }).limit(perPage);
    if (error) return fail("internal_error", "Could not load inspections");
    return ok(data ?? []);
  });
}

export async function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireRole("landlord");
    const rl = await enforceRateLimit(profileId + ":landlord:inspections:create", "mutation");
    if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    const supabase = (await createTypedClient()) as unknown as SupabaseClient;
    const { data, error } = await supabase.from("property_inspections").insert({
      ...parsed.data, created_by_profile_id: profileId,
      unit_id: parsed.data.unit_id ?? null,
      assigned_agent_profile_id: parsed.data.assigned_agent_profile_id ?? null,
      instructions: parsed.data.instructions ?? null,
    }).select("id,property_id,unit_id,inspection_type,status,scheduled_at,title,assigned_agent_profile_id,created_at").single();
    if (error) return fail(error.code === "42501" ? "unauthorized" : "internal_error", "Could not schedule inspection");
    return ok(data);
  });
}
