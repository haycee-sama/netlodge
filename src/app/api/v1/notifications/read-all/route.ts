/** Mark all unread notifications belonging to the authenticated user as read. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export async function POST() {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const limited = await enforceRateLimit(`${profileId}:notifications:read-all`, "mutation");
    if (limited) return limited;

    const db = await createTypedClient();
    const { data, error } = await db.from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("user_id", profileId).is("read_at", null).select("id");
    if (error) return fail("internal_error", "Could not mark notifications as read.");
    return ok({ marked_read: data?.length ?? 0 });
  });
}
