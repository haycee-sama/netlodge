import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, noContent, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

/** DELETE /api/v1/student/favourites/[id] — delete own favourite.
 *  RLS ensures only the user's own favourites are visible/deletable; another
 *  user's favourite id returns 404 (concealed, not 403). */
export function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:student:favourites:delete`, "mutation"); if (rl) return rl;
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid favourite id");
    const supabase = await createTypedClient();
    const { error, count } = await supabase
      .from("favourites")
      .delete({ count: "exact" })
      .eq("id", parsed.data)
      .eq("user_id", profileId); // belt-and-braces: RLS already scopes to self
    if (error) return fail("internal_error", "Delete failed");
    if (count === 0) return fail("not_found", "Resource not available");
    return noContent();
  });
}
