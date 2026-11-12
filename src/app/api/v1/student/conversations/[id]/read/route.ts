/** POST /api/v1/student/conversations/[id]/read — mark conversation as read. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid conversation id");
    const { profileId } = await requirePermission("student.messaging.read");
    const rl = await enforceRateLimit(`${profileId}:student:conversations:read`, "mutation"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { error } = await supabase.rpc("mark_conversation_read", { p_conversation_id: parsed.data });
    if (error) return fail("internal_error", "Could not mark as read");
    return ok({ marked: true });
  });
}
