import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireRole } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";
const bodySchema = z.object({
  area: z.string().trim().min(1).max(100),
  item: z.string().trim().min(1).max(200),
  condition: z.enum(["good","fair","poor","not_applicable","not_checked"]),
  notes: z.string().trim().max(2000).optional(),
}).strict();

export function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const inspectionId = uuidSchema.safeParse(id);
    if (!inspectionId.success) return fail("invalid_uuid", "Invalid inspection id");
    const { profileId } = await requireRole("landlord");
    const rl = await enforceRateLimit(profileId + ":landlord:inspection-checklist:list", "read");
    if (rl) return rl;
    const supabase = (await createTypedClient()) as unknown as SupabaseClient;
    const { data, error } = await supabase.from("inspection_checklist_items")
      .select("id,inspection_id,area,item,condition,notes,created_by_profile_id,created_at")
      .eq("inspection_id", inspectionId.data).order("created_at", { ascending: true });
    if (error) return fail("internal_error", "Could not load inspection checklist");
    return ok(data ?? []);
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const inspectionId = uuidSchema.safeParse(id);
    if (!inspectionId.success) return fail("invalid_uuid", "Invalid inspection id");
    const { profileId } = await requireRole("landlord");
    const rl = await enforceRateLimit(profileId + ":landlord:inspection-checklist:create", "mutation");
    if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    const supabase = (await createTypedClient()) as unknown as SupabaseClient;
    const { data, error } = await supabase.from("inspection_checklist_items").insert({
      inspection_id: inspectionId.data, created_by_profile_id: profileId,
      area: parsed.data.area, item: parsed.data.item, condition: parsed.data.condition,
      notes: parsed.data.notes ?? null,
    }).select("id,inspection_id,area,item,condition,notes,created_at").single();
    if (error) return fail(error.code === "42501" ? "unauthorized" : "internal_error", "Could not add checklist item");
    return ok(data);
  });
}
