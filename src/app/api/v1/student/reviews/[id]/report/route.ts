/** POST /api/v1/student/reviews/[id]/report — student reports a published review. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const reportSchema = z.object({ reason: z.string().min(10).max(2000) }).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid review id");
    const { profileId } = await requirePermission("student.reviews.report");
    const rl = await enforceRateLimit(`${profileId}:student:reviews:report`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = reportSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });
    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("report_review", {
      p_review_id: parsed.data, p_reason: p.data.reason,
    });
    if (error) {
      const m = error.message || "";
      if (/not authorized/i.test(m)) return fail("unauthorized", "Not authorized to report reviews");
      if (/only published/i.test(m)) return fail("conflict", "Only published reviews can be reported");
      if (/cannot report your own/i.test(m)) return fail("conflict", "Cannot report your own review");
      if (/reason required/i.test(m)) return fail("validation_failed", "Reason required");
      if (/too long/i.test(m)) return fail("validation_failed", "Reason too long");
      if (/review not found/i.test(m)) return fail("not_found", "Review not available");
      // Duplicate pending report → unique constraint violation surfaces as code 23505
      if (/review_reports_pending_unique/i.test(m) || /duplicate key/i.test(m)) {
        return fail("duplicate", "You have already reported this review");
      }
      return fail("internal_error", "Could not submit report");
    }
    return ok({ report_id: data });
  });
}
