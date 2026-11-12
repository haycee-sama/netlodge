import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const agentProfileUpdateSchema = z.object({
  professional_title: z.string().max(200).optional(),
  agency_name: z.string().max(200).optional(),
}).strict().refine((v) => Object.keys(v).length > 0, { message: "no updatable fields" });

/** GET /api/v1/agent/profile — own agent profile. */
export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:agent:profile:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data } = await supabase
      .from("agent_profiles")
      .select("user_id, professional_title, agency_name, verification_status, verified_at, created_at")
      .eq("user_id", profileId)
      .maybeSingle();
    return ok(data);
  });
}

/** PATCH /api/v1/agent/profile — update allowlisted fields only. */
export function PATCH(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:agent:profile:patch`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = agentProfileUpdateSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    const supabase = await createTypedClient();
    const { error } = await supabase.from("agent_profiles").update(parsed.data).eq("user_id", profileId);
    if (error) return fail("internal_error", "Update failed");
    await supabase.rpc("log_audit_event", { p_action: "user.profile_update", p_resource_type: "agent_profile", p_resource_id: profileId, p_severity: "info" });
    return ok({ updated: true });
  });
}
