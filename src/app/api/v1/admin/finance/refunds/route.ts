/** GET /api/v1/admin/finance/refunds — list refund requests. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClient } from "@/lib/api/service-client";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("finance.refunds.approve");
    const rl = await enforceRateLimit(`${profileId}:finance:refunds:list`, "read"); if (rl) return rl;
    const url = new URL(request.url);
    const status = url.searchParams.get("status") || "pending";
    const svc: any = serviceClient();
    let query = svc
      .from("refunds")
      .select(`id, booking_id, amount_kobo, status, reason, created_at, processed_at, bookings(reference, property_id)`, { count: "exact" })
      .order("created_at", { ascending: false })
      .limit(50);
    if (status !== "all" && ["pending", "approved", "rejected", "processed"].includes(status)) {
      query = query.eq("status", status);
    }
    const { data, count, error } = await query;
    if (error) return ok([], { pagination: { page: 1, perPage: 50, total: 0 } });
    return ok(data ?? [], { pagination: { page: 1, perPage: 50, total: count ?? 0 } });
  });
}
