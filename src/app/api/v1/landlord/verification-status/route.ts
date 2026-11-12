import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

/** GET /api/v1/landlord/verification-status — read-only verification status. */
export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:landlord:verification:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data } = await supabase
      .from("landlord_profiles")
      .select("verification_status, verified_at")
      .eq("user_id", profileId)
      .maybeSingle();
    return ok(data ?? { verification_status: "not_submitted", verified_at: null });
  });
}
