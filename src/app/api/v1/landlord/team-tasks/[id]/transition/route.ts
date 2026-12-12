import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireRole } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";
const bodySchema = z.object({ status: z.enum(["in_progress","blocked","completed","cancelled"]), message: z.string().trim().min(1).max(2000) }).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) return fail("invalid_uuid", "Invalid team task id");
    const { profileId } = await requireRole("landlord");
    const rl = await enforceRateLimit(profileId + ":landlord:team-tasks:transition", "mutation");
    if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    const supabase = (await createTypedClient()) as unknown as SupabaseClient;
    const { error } = await supabase.rpc("transition_property_team_task", {
      p_task_id: parsedId.data, p_to_status: parsed.data.status, p_message: parsed.data.message,
    });
    if (error) {
      if (error.code === "42501") return fail("unauthorized", "Team task operation is not authorized");
      if (error.code === "P0002") return fail("not_found", "Team task not found");
      if (error.code === "23514" || error.code === "22023") return fail("conflict", error.message);
      return fail("internal_error", "Could not update team task");
    }
    return ok({ id: parsedId.data, status: parsed.data.status });
  });
}
