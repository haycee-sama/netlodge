/** Shared notification preferences: user-scoped, independent of active dashboard role. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const schema = z.object({
  email_enabled: z.boolean().optional(),
  sms_enabled: z.boolean().optional(),
  push_enabled: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "At least one preference is required");

const defaults = { email_enabled: true, sms_enabled: false, push_enabled: true };

export async function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const limited = await enforceRateLimit(`${profileId}:notifications:preferences:get`, "read");
    if (limited) return limited;
    const db = await createTypedClient();
    const { data, error } = await db.from("notification_preferences")
      .select("email_enabled, sms_enabled, push_enabled, prefs")
      .eq("user_id", profileId).maybeSingle();
    if (error) return fail("internal_error", "Could not load notification preferences.");
    return ok(data ?? { user_id: profileId, ...defaults, prefs: {} });
  });
}

export async function PATCH(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const limited = await enforceRateLimit(`${profileId}:notifications:preferences:patch`, "mutation");
    if (limited) return limited;
    const body = await request.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Invalid notification preferences.", { details: parsed.error.issues });

    const db = await createTypedClient();
    const { data, error } = await db.from("notification_preferences").upsert({
      user_id: profileId,
      ...defaults,
      ...parsed.data,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" })
      .select("email_enabled, sms_enabled, push_enabled, prefs").single();
    if (error) return fail("internal_error", "Could not save notification preferences.");
    return ok(data);
  });
}
