/**
 * GET  /api/v1/landlord/notification-preferences — fetch the landlord's notification preferences.
 * PATCH /api/v1/landlord/notification-preferences — update preferences.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const updateSchema = z.object({
  email_enabled: z.boolean().optional(),
  sms_enabled: z.boolean().optional(),
  push_enabled: z.boolean().optional(),
}).strict().refine(v => Object.keys(v).length > 0, { message: "no updatable fields" });

/** GET — fetch or create default preferences. */
export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:landlord:notif-prefs:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();

    const { data, error: readError } = await supabase
      .from("notification_preferences")
      .select("user_id,email_enabled,sms_enabled,sms_consent_at,push_enabled,prefs,updated_at")
      .eq("user_id", profileId)
      .maybeSingle();
    if (readError) return fail("internal_error", "Could not load notification preferences");

    if (!data) {
      const { error: insertError } = await supabase
        .from("notification_preferences")
        .insert({ user_id: profileId, email_enabled: true, sms_enabled: false, push_enabled: true });
      if (insertError && insertError.code !== "23505") {
        return fail("internal_error", "Could not initialize notification preferences");
      }

      // Another request may have created the row concurrently. Re-read it so
      // we never return defaults that disagree with a user's saved choices.
      const { data: latest, error: latestError } = await supabase
        .from("notification_preferences")
        .select("user_id,email_enabled,sms_enabled,sms_consent_at,push_enabled,prefs,updated_at")
        .eq("user_id", profileId)
        .maybeSingle();
      if (latestError) return fail("internal_error", "Could not load notification preferences");
      if (!latest) return fail("internal_error", "Notification preferences are unavailable");
      return ok({ ...latest, sms_enabled: latest.sms_enabled && Boolean(latest.sms_consent_at) });
    }

    return ok({ ...data, sms_enabled: data.sms_enabled && Boolean(data.sms_consent_at) });
  });
}

/** PATCH — update preferences. */
export function PATCH(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:landlord:notif-prefs:patch`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });

    const supabase = await createTypedClient();
    const { data: existing, error: readError } = await supabase.from("notification_preferences")
      .select("email_enabled,sms_enabled,sms_consent_at,push_enabled")
      .eq("user_id", profileId).maybeSingle();
    if (readError) return fail("internal_error", "Could not load current preferences");
    const now = new Date().toISOString();
    const smsConsentAt = parsed.data.sms_enabled === true ? now : parsed.data.sms_enabled === false ? null : existing?.sms_consent_at ?? null;
    const merged = {
      user_id: profileId,
      email_enabled: parsed.data.email_enabled ?? existing?.email_enabled ?? true,
      sms_enabled: (parsed.data.sms_enabled ?? existing?.sms_enabled ?? false) && Boolean(smsConsentAt),
      sms_consent_at: smsConsentAt,
      push_enabled: parsed.data.push_enabled ?? existing?.push_enabled ?? true,
      updated_at: now,
    };
    const { data: saved, error } = await supabase.from("notification_preferences")
      .upsert(merged, { onConflict: "user_id" })
      .select("user_id,email_enabled,sms_enabled,sms_consent_at,push_enabled,updated_at").single();
    if (error) return fail("internal_error", "Could not save notification preferences");
    return ok({ ...saved, sms_enabled: saved.sms_enabled && Boolean(saved.sms_consent_at) });
  });
}
