/**
 * POST /api/v1/student/notifications/read-all — mark all own notifications as read.
 *
 * RLS: notifications_update_self (user_id = self_profile_id()).
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export async function POST() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("student.notifications.read_own");
    const rl = await enforceRateLimit(`${profileId}:student:notifications:read-all`, "mutation"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data, error } = await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("user_id", profileId)
      .is("read_at", null)
      .select("id");
    if (error) return fail("internal_error", "Could not mark notifications as read");
    return ok({ marked_read: data?.length ?? 0 });
  });
}
