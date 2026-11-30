import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const agentProfileUpdateSchema = z.object({
  professional_title: z.string().max(200).optional(),
  agency_name: z.string().max(200).optional(),
  first_name: z.string().max(100).optional(),
  last_name: z.string().max(100).optional(),
  phone: z.string().max(30).optional(),
}).strict().refine((v) => Object.keys(v).length > 0, { message: "no updatable fields" });

/** GET /api/v1/agent/profile — own agent profile + personal info. */
export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:agent:profile:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();

    const { data: ap } = await supabase
      .from("agent_profiles")
      .select("user_id, professional_title, agency_name, verification_status, verified_at, created_at")
      .eq("user_id", profileId)
      .maybeSingle();

    const { data: prof } = await supabase
      .from("profiles")
      .select("first_name, last_name, email, phone, account_status")
      .eq("id", profileId)
      .maybeSingle();

    return ok({
      user_id: profileId,
      first_name: prof?.first_name ?? null,
      last_name: prof?.last_name ?? null,
      email: prof?.email ?? null,
      phone: prof?.phone ?? null,
      account_status: prof?.account_status ?? "active",
      professional_title: ap?.professional_title ?? null,
      agency_name: ap?.agency_name ?? null,
      verification_status: ap?.verification_status ?? "not_submitted",
      verified_at: ap?.verified_at ?? null,
    });
  });
}

/** PATCH /api/v1/agent/profile — update agent_profiles + profiles fields. */
export function PATCH(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:agent:profile:patch`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = agentProfileUpdateSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });

    const supabase = await createTypedClient();

    const profilePatch: { first_name?: string; last_name?: string; phone?: string } = {};
    if (parsed.data.first_name !== undefined) profilePatch.first_name = parsed.data.first_name;
    if (parsed.data.last_name !== undefined) profilePatch.last_name = parsed.data.last_name;
    if (parsed.data.phone !== undefined) profilePatch.phone = parsed.data.phone;

    const agentPatch: { professional_title?: string; agency_name?: string } = {};
    if (parsed.data.professional_title !== undefined) agentPatch.professional_title = parsed.data.professional_title;
    if (parsed.data.agency_name !== undefined) agentPatch.agency_name = parsed.data.agency_name;

    if (Object.keys(profilePatch).length > 0) {
      const { error: profErr } = await supabase.from("profiles").update(profilePatch).eq("id", profileId);
      if (profErr) { console.error("[agent/profile] update profiles failed", { code: profErr.code, message: profErr.message }); return fail("internal_error", "Profile update failed"); }
    }
    if (Object.keys(agentPatch).length > 0) {
      const { error: apErr } = await supabase.from("agent_profiles").update(agentPatch).eq("user_id", profileId);
      if (apErr) { console.error("[agent/profile] update agent_profiles failed", { code: apErr.code, message: apErr.message }); return fail("internal_error", "Agent profile update failed"); }
    }

    await supabase.rpc("log_audit_event", { p_action: "user.profile_update", p_resource_type: "agent_profile", p_resource_id: profileId, p_severity: "info" });
    return ok({ updated: true });
  });
}
