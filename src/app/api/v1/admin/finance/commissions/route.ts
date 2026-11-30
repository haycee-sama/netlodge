/** GET /api/v1/admin/finance/commissions — list commission records. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClientUntyped } from "@/lib/api/service-client";
import { z } from "zod";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(100).default(50),
}).strict();

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("finance.commissions.approve");
    const rl = await enforceRateLimit(`${profileId}:finance:commissions:list`, "read"); if (rl) return rl;
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail("validation_failed", "Invalid query parameters", { details: parsed.error.flatten().fieldErrors });
    const { page, per_page } = parsed.data;
    // `referral_attribution_snapshots` is absent from database.types.ts
    // (pre-existing stale types); use the untyped service client.
    const svc = serviceClientUntyped();
    const from = (page - 1) * per_page;
    const { data, count, error } = await svc
      .from("referral_attribution_snapshots")
      .select(`id, booking_id, referrer_user_id, commission_amount_kobo, status, created_at, bookings(reference, property_id)`, { count: "exact" })
      .order("created_at", { ascending: false })
      .range(from, from + per_page - 1);
    if (error) { console.error("[admin/finance/commissions] list query failed", { code: error.code, message: error.message }); return ok([], { pagination: { page, perPage: per_page, total: 0 } }); }
    return ok(data ?? [], { pagination: { page, perPage: per_page, total: count ?? 0 } });
  });
}
