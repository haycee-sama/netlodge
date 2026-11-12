/** POST /api/v1/admin/reviews/[id]/moderate — publish/hide/remove a review with a mandatory reason. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const moderateSchema = z.object({
  new_status: z.enum(["published", "hidden", "removed"]),
  reason: z.string().min(10).max(2000),
}).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid review id");
    const { profileId } = await requirePermission("admin.reviews.moderate");
    const rl = await enforceRateLimit(`${profileId}:admin:reviews:moderate`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = moderateSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });

    const supabase = await createTypedClient();
    const { error } = await supabase.rpc("moderate_review", {
      p_review_id: parsed.data,
      p_new_status: p.data.new_status,
      p_reason: p.data.reason,
    });
    if (error) {
      const m = error.message || "";
      if (/not authorized/i.test(m)) return fail("unauthorized", "Not authorized to moderate reviews");
      if (/already in requested status/i.test(m)) return fail("conflict", "Review already in requested status");
      if (/cannot moderate into or out of draft/i.test(m)) return fail("conflict", "Cannot moderate draft reviews");
      if (/cannot moderate your own review/i.test(m)) return fail("conflict", "Cannot moderate your own review");
      if (/invalid target status/i.test(m)) return fail("validation_failed", "Invalid target status");
      if (/reason required/i.test(m)) return fail("validation_failed", "Reason required");
      if (/too long/i.test(m)) return fail("validation_failed", "Reason too long");
      if (/review not found/i.test(m)) return fail("not_found", "Review not available");
      return fail("internal_error", "Could not moderate review");
    }
    return ok({ moderated: true });
  });
}
