import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

/** GET /api/v1/student/account — safe account information for the student.
 *  Does not duplicate /me; returns student-specific account view. */
export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:student:account:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data: profile } = await supabase
      .from("profiles")
      .select("id, email, phone, account_status, email_verified_at, phone_verified_at, created_at")
      .eq("id", profileId)
      .maybeSingle();
    const { data: roles } = await supabase
      .from("user_roles")
      .select("status, assigned_at, expires_at, roles(name, display_name)")
      .eq("user_id", profileId)
      .eq("status", "active");
    return ok({
      account: {
        id: profile?.id,
        email: profile?.email,
        phone: profile?.phone ?? null,
        account_status: profile?.account_status,
        email_verified: Boolean(profile?.email_verified_at),
        phone_verified: Boolean(profile?.phone_verified_at),
        member_since: profile?.created_at,
      },
      roles: (roles ?? []).map((r) => ({
        name: r.roles?.name,
        display_name: r.roles?.display_name,
        status: r.status,
        expires_at: r.expires_at,
      })),
      // No internal security metadata, no other users' data.
    });
  });
}
