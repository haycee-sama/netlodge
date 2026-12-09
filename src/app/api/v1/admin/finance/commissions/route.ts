/** GET /api/v1/admin/finance/commissions — list commission records. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClient } from "@/lib/api/service-client";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("finance.commissions.approve");
    const rl = await enforceRateLimit(`${profileId}:finance:commissions:list`, "read"); if (rl) return rl;
    const svc: any = serviceClient();
    const { data, count, error } = await svc
      .from("referral_attribution_snapshots")
      .select(`id, booking_id, referrer_user_id, commission_amount_kobo, status, created_at, bookings(reference, property_id)`, { count: "exact" })
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) return fail("internal_error", "Could not load commission records");
    return ok(data ?? [], { pagination: { page: 1, perPage: 50, total: count ?? 0 } });
  });
}
