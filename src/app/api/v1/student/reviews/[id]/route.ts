/** PATCH /api/v1/student/reviews/[id] — edit own review within allowed period.
 *  Calls the edit_review RPC (migration 0060) which enforces:
 *    - Review belongs to the caller
 *    - Review is still within the edit window (7 days from submission)
 *    - Only title/body/rating can be changed (not booking_id, property_id, etc.)
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const editSchema = z.object({
  rating: z.number().int().min(1).max(5).optional(),
  title: z.string().max(200).optional(),
  body: z.string().max(5000).optional(),
}).strict().refine((v) => Object.keys(v).length > 0, { message: "no updatable fields provided" });

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid review id");
    const { profileId } = await requirePermission("student.reviews.update_own");
    const rl = await enforceRateLimit(`${profileId}:student:review:edit`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsedBody = editSchema.safeParse(body);
    if (!parsedBody.success) return fail("validation_failed", "Validation failed", { details: parsedBody.error.issues });

    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("edit_review", {
      p_review_id: parsed.data,
      p_rating: parsedBody.data.rating ?? undefined,
      p_title: parsedBody.data.title ?? undefined,
      p_body: parsedBody.data.body ?? undefined,
    });

    if (error) {
      const msg = error.message || "";
      if (/not authenticated/i.test(msg)) return fail("unauthenticated", "Authentication required");
      if (/not your review/i.test(msg)) return fail("not_found", "Review not found");
      if (/edit window/i.test(msg)) return fail("conflict", "Review edit period has expired");
      if (/not published/i.test(msg)) return fail("conflict", "Only published reviews can be edited");
      return fail("internal_error", "Review edit failed");
    }

    return ok({ updated: true, review_id: data });
  });
}
