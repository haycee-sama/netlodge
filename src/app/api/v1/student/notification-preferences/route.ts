/** Student-owned notification delivery preferences. */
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
}).strict().refine(value => Object.keys(value).length > 0, { message: "At least one preference is required" });

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const limited = await enforceRateLimit(profileId + ":student:notification-preferences:read", "read");
    if (limited) return limited;
    const supabase = await createTypedClient();
    const { data, error } = await supabase.from("notification_preferences")
      .select("user_id, email_enabled, sms_enabled, sms_consent_at, push_enabled, updated_at")
      .eq("user_id", profileId).maybeSingle();
    if (error) return fail("internal_error", "Could not load notification preferences");
    if (data) return ok({ ...data, sms_enabled: data.sms_enabled && Boolean(data.sms_consent_at) });
    const defaults = { user_id: profileId, email_enabled: true, sms_enabled: false, sms_consent_at: null, push_enabled: true };
    const { data: created, error: createError } = await supabase.from("notification_preferences")
      .insert(defaults).select("user_id, email_enabled, sms_enabled, sms_consent_at, push_enabled, updated_at").single();
    if (createError) return fail("internal_error", "Could not initialize notification preferences");
    return ok(created ? { ...created, sms_enabled: created.sms_enabled && Boolean(created.sms_consent_at) } : created);
  });
}

export function PATCH(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const limited = await enforceRateLimit(profileId + ":student:notification-preferences:update", "mutation");
    if (limited) return limited;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Invalid notification preferences", { details: parsed.error.issues });
    const supabase = await createTypedClient();
    const { data: existing, error: readError } = await supabase.from("notification_preferences")
      .select("email_enabled,sms_enabled,sms_consent_at,push_enabled")
      .eq("user_id", profileId).maybeSingle();
    if (readError) return fail("internal_error", "Could not load current notification preferences");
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
