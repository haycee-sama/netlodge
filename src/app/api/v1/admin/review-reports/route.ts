/** GET /api/v1/admin/review-reports — list pending/all review reports. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

export const querySchema = z.object({
  status: z.enum(["pending", "reviewed", "dismissed", "actioned", "all"]).default("pending"),
}).strict();

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("admin.reviews.moderate");
    const rl = await enforceRateLimit(`${profileId}:admin:review-reports:list`, "read"); if (rl) return rl;
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail("validation_failed", "Invalid report status filter");
    const { status } = parsed.data;

    const supabase = await createTypedClient();
    let query = supabase
      .from("review_reports")
      .select(`id, review_id, reporter_id, reason, status, reviewed_by, reviewed_at, resolution_note, created_at,
        reviews!inner(id, rating, title, body, status, property_id, student_id,
          properties(id, name, slug))`,
        { count: "exact" })
      .order("created_at", { ascending: false })
      .limit(50);
    if (status !== "all" && ["pending", "reviewed", "dismissed", "actioned"].includes(status)) {
      query = query.eq("status", status as "pending" | "reviewed" | "dismissed" | "actioned");
    }
    const { data, count, error } = await query;
    if (error) return ok([], { pagination: { page: 1, perPage: 50, total: 0 } });
    return ok(data ?? [], { pagination: { page: 1, perPage: 50, total: count ?? 0 } });
  });
}
