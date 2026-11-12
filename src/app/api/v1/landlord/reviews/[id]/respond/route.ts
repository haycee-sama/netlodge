/** POST /api/v1/landlord/reviews/[id]/respond — landlord responds to a review. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const respondSchema = z.object({ body: z.string().min(1).max(5000) }).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid review id");
    const { profileId } = await requirePermission("landlord.reviews.respond");
    const rl = await enforceRateLimit(`${profileId}:landlord:reviews:respond`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = respondSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });
    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("respond_to_review", {
      p_review_id: parsed.data, p_body: p.data.body,
    });
    if (error) {
      const m = error.message || "";
      if (/not authorized/i.test(m)) return fail("unauthorized", "Not authorized to respond to this review");
      if (/review not found/i.test(m)) return fail("not_found", "Review not found");
      if (/already exists/i.test(m)) return fail("conflict", "Response already exists");
      return fail("internal_error", "Could not submit response");
    }
    return ok({ response_id: data });
  });
}
