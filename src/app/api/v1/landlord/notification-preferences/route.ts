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

    const { data } = await supabase
      .from("notification_preferences")
      .select("*")
      .eq("user_id", profileId)
      .maybeSingle();

    if (!data) {
      const { data: created } = await supabase
        .from("notification_preferences")
        .insert({ user_id: profileId, email_enabled: true, sms_enabled: false, push_enabled: true })
        .select("*")
        .single();
      return ok(created ?? { user_id: profileId, email_enabled: true, sms_enabled: false, push_enabled: true });
    }

    return ok(data);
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

    const { data: updated, error } = await supabase
      .from("notification_preferences")
      .update({ ...parsed.data, updated_at: new Date().toISOString() })
      .eq("user_id", profileId)
      .select("*")
      .maybeSingle();

    if (error || !updated) {
      const { data: created, error: createErr } = await supabase
        .from("notification_preferences")
        .insert({ user_id: profileId, email_enabled: parsed.data.email_enabled ?? true, sms_enabled: parsed.data.sms_enabled ?? false, push_enabled: parsed.data.push_enabled ?? true })
        .select("*")
        .single();
      if (createErr) return fail("internal_error", `Save failed: ${createErr.message}`);
      return ok(created);
    }

    return ok(updated);
  });
}
