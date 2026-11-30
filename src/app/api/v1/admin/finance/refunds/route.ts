/** GET /api/v1/admin/finance/refunds — list refund requests. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClientUntyped } from "@/lib/api/service-client";
import { z } from "zod";

export const dynamic = "force-dynamic";

// Allowlist derived from refunds.status CHECK (migration 0071); "all" disables filtering.
const querySchema = z.object({
  status: z.enum(["all", "pending", "approved", "rejected", "processed"]).default("pending"),
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(100).default(50),
}).strict();

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("finance.refunds.approve");
    const rl = await enforceRateLimit(`${profileId}:finance:refunds:list`, "read"); if (rl) return rl;
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail("validation_failed", "Invalid query parameters", { details: parsed.error.flatten().fieldErrors });
    const { status, page, per_page } = parsed.data;
    // `refunds` is absent from database.types.ts (pre-existing stale types);
    // use the untyped service client. Tracked for regen (API-1 deferred).
    const svc = serviceClientUntyped();
    const from = (page - 1) * per_page;
    let query = svc
      .from("refunds")
      .select(`id, booking_id, amount_kobo, status, reason, created_at, processed_at, bookings(reference, property_id)`, { count: "exact" })
      .order("created_at", { ascending: false })
      .range(from, from + per_page - 1);
    if (status !== "all") {
      query = query.eq("status", status);
    }
    const { data, count, error } = await query;
    if (error) { console.error("[admin/finance/refunds] list query failed", { code: error.code, message: error.message }); return ok([], { pagination: { page, perPage: per_page, total: 0 } }); }
    return ok(data ?? [], { pagination: { page, perPage: per_page, total: count ?? 0 } });
  });
}
