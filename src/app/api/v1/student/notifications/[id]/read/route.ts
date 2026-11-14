/**
 * POST /api/v1/student/notifications/[id]/read — mark a single notification as read.
 *
 * RLS: notifications_update_self (user_id = self_profile_id()) ensures
 * a student can only mark their own notifications.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid notification id");
    const { profileId } = await requirePermission("student.notifications.read_own");
    const rl = await enforceRateLimit(`${profileId}:student:notifications:read`, "mutation"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { error } = await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("id", parsed.data)
      .eq("user_id", profileId)
      .is("read_at", null);
    if (error) return fail("internal_error", "Could not mark notification as read");
    return ok({ marked_read: true });
  });
}
