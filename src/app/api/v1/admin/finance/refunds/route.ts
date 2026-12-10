/** GET /api/v1/admin/finance/refunds — list refund requests. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClient } from "@/lib/api/service-client";

export const dynamic = "force-dynamic";

const querySchema = z.object({ status: z.enum(["all", "pending", "approved", "rejected", "processed"]).default("pending") }).strict();

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("finance.refunds.read");
    const rl = await enforceRateLimit(`${profileId}:finance:refunds:list`, "read"); if (rl) return rl;
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail("validation_failed", "Invalid refund filters", { details: parsed.error.issues });
    const status = parsed.data.status;
    const svc: any = serviceClient();
    let query = svc
      .from("refunds")
      .select(`id, booking_id, payment_attempt_id, support_ticket_id, amount_kobo, status, reason, created_at, processed_at, provider_status, provider_refund_id, provider_refund_reference, provider_updated_at, bookings(reference, property_id)`, { count: "exact" })
      .order("created_at", { ascending: false })
      .limit(50);
    if (status !== "all" && ["pending", "approved", "rejected", "processed"].includes(status)) {
      query = query.eq("status", status);
    }
    const { data, count, error } = await query;
    if (error) return fail("internal_error", "Could not load refund requests");
    return ok(data ?? [], { pagination: { page: 1, perPage: 50, total: count ?? 0 } });
  });
}
