import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAuth } from "@/lib/auth/authorization";
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** GET /api/v1/me — current authenticated user + profile. */
export function GET() {
  return withErrorHandling(async () => {
    const { user, profileId } = await requireAuth();
    const rateLimit = await enforceRateLimit(`${profileId}:me:read`, "read");
    if (rateLimit) return rateLimit;
    const supabase = await createClient();
    const { data: profile, error } = await supabase
      .from("profiles")
      .select("id, email, first_name, last_name, avatar_url, account_status, email_verified_at, phone_verified_at, created_at")
      .eq("id", profileId)
      .single();
    if (error || !profile) return fail("internal_error", "Could not load current profile");
    return ok({
      id: user.id,
      profile,
    });
  });
}
