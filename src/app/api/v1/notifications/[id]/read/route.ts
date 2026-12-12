/** Mark one of the authenticated user's notifications as read. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid notification id.");
    const limited = await enforceRateLimit(`${profileId}:notifications:read`, "mutation");
    if (limited) return limited;

    const db = await createTypedClient();
    const { data, error } = await db.from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("id", parsed.data).eq("user_id", profileId).is("read_at", null)
      .select("id").maybeSingle();
    if (error) return fail("internal_error", "Could not update notification.");
    return ok({ marked_read: Boolean(data) });
  });
}
