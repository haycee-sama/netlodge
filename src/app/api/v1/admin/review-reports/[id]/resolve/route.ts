/** POST /api/v1/admin/review-reports/[id]/resolve — mark a report reviewed/dismissed/actioned. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const resolveSchema = z.object({
  status: z.enum(["reviewed", "dismissed", "actioned"]),
  resolution_note: z.string().max(2000).optional(),
}).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid report id");
    const { profileId } = await requirePermission("admin.reviews.moderate");
    const rl = await enforceRateLimit(`${profileId}:admin:review-reports:resolve`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = resolveSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });

    const supabase = await createTypedClient();
    const { error } = await supabase.rpc("resolve_review_report", {
      p_report_id: parsed.data,
      p_status: p.data.status,
      p_resolution_note: p.data.resolution_note ?? undefined,
    });
    if (error) {
      const m = error.message || "";
      if (/not authorized/i.test(m)) return fail("unauthorized", "Not authorized to resolve reports");
      if (/invalid report resolution/i.test(m)) return fail("validation_failed", "Invalid resolution status");
      if (/already resolved/i.test(m)) return fail("conflict", "Report already resolved");
      if (/too long/i.test(m)) return fail("validation_failed", "Resolution note too long");
      if (/report not found/i.test(m)) return fail("not_found", "Report not available");
      return fail("internal_error", "Could not resolve report");
    }
    return ok({ resolved: true });
  });
}
