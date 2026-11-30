import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

/**
 * Fields the landlord can update. Personal fields (first_name, last_name,
 * phone) live on `profiles`; business field (company_name) lives on
 * `landlord_profiles`. Both are updated in one PATCH.
 */
const landlordProfileUpdateSchema = z.object({
  first_name: z.string().max(100).optional(),
  last_name: z.string().max(100).optional(),
  phone: z.string().max(30).optional(),
  company_name: z.string().max(200).optional(),
}).strict().refine((v) => Object.keys(v).length > 0, { message: "no updatable fields" });

/** GET /api/v1/landlord/profile — own landlord profile + personal info. */
export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:landlord:profile:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();

    // Fetch landlord_profiles row
    const { data: lp } = await supabase
      .from("landlord_profiles")
      .select("user_id, company_name, verification_status, verified_at, payouts_enabled, created_at")
      .eq("user_id", profileId)
      .maybeSingle();

    // Fetch profiles row (personal fields)
    const { data: prof } = await supabase
      .from("profiles")
      .select("first_name, last_name, email, phone, account_status")
      .eq("id", profileId)
      .maybeSingle();

    // Merge — profile fields take precedence for personal info
    return ok({
      user_id: profileId,
      first_name: prof?.first_name ?? null,
      last_name: prof?.last_name ?? null,
      email: prof?.email ?? null,
      phone: prof?.phone ?? null,
      account_status: prof?.account_status ?? "active",
      company_name: lp?.company_name ?? null,
      verification_status: lp?.verification_status ?? "not_submitted",
      verified_at: lp?.verified_at ?? null,
      payouts_enabled: lp?.payouts_enabled ?? false,
      created_at: lp?.created_at ?? null,
    });
  });
}

/** PATCH /api/v1/landlord/profile — update allowlisted fields.
 *  Personal fields (first_name, last_name, phone) → profiles table.
 *  Business field (company_name) → landlord_profiles table. */
export function PATCH(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:landlord:profile:patch`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = landlordProfileUpdateSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });

    const supabase = await createTypedClient();

    // Split the patch into profile fields and landlord_profile fields
    const profilePatch: { first_name?: string; last_name?: string; phone?: string } = {};
    if (parsed.data.first_name !== undefined) profilePatch.first_name = parsed.data.first_name;
    if (parsed.data.last_name !== undefined) profilePatch.last_name = parsed.data.last_name;
    if (parsed.data.phone !== undefined) profilePatch.phone = parsed.data.phone;

    const landlordPatch: { company_name?: string } = {};
    if (parsed.data.company_name !== undefined) landlordPatch.company_name = parsed.data.company_name;

    // Update profiles table if there are personal fields
    if (Object.keys(profilePatch).length > 0) {
      const { error: profErr } = await supabase.from("profiles").update(profilePatch).eq("id", profileId);
      if (profErr) { console.error("[landlord/profile] update profiles failed", { code: profErr.code, message: profErr.message }); return fail("internal_error", "Profile update failed"); }
    }

    // Update landlord_profiles table if there are business fields
    if (Object.keys(landlordPatch).length > 0) {
      const { error: lpErr } = await supabase.from("landlord_profiles").update(landlordPatch).eq("user_id", profileId);
      if (lpErr) { console.error("[landlord/profile] update landlord_profiles failed", { code: lpErr.code, message: lpErr.message }); return fail("internal_error", "Landlord profile update failed"); }
    }

    await supabase.rpc("log_audit_event", {
      p_action: "user.profile_update",
      p_resource_type: "landlord_profile",
      p_resource_id: profileId,
      p_severity: "info",
    });
    return ok({ updated: true });
  });
}
