/** GET /api/v1/admin/finance/transactions — search transactions by reference, booking, or payment. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  search: z.string().trim().max(120).optional(),
  status: z.enum(["initialized", "pending", "processing", "success", "failed", "abandoned", "reversed"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(100).default(20),
}).strict();

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("finance.transactions.read");
    const rl = await enforceRateLimit(`${profileId}:finance:transactions`, "read"); if (rl) return rl;
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail("validation_failed", "Invalid transaction filters", { details: parsed.error.issues });
    const { search, status, page, per_page: perPage } = parsed.data;

    const supabase = await createTypedClient();

    // Search across payment_attempts and bookings by reference
    if (search) {
      // Search payment_attempts by reference
      const { data: payments, error: paymentsError } = await supabase
        .from("payment_attempts")
        .select(`id, reference, booking_id, student_id, amount_kobo, currency, status, reconciliation_status, created_at,
          bookings(id, reference, status, property_id)`)
        .ilike("reference", `%${search}%`)
        .order("created_at", { ascending: false })
        .limit(perPage);
      if (paymentsError) return fail("internal_error", "Could not search payment attempts");
      // Search bookings by reference
      const { data: bookings, error: bookingsError } = await supabase
        .from("bookings")
        .select(`id, reference, student_id, property_id, status, check_in_date, check_out_date, created_at`)
        .ilike("reference", `%${search}%`)
        .order("created_at", { ascending: false })
        .limit(perPage);
      if (bookingsError) return fail("internal_error", "Could not search bookings");
      return ok({
        payments: payments ?? [],
        bookings: bookings ?? [],
      });
    }

    // No search — return paginated payment attempts with booking info
    let query = supabase
      .from("payment_attempts")
      .select(`id, reference, booking_id, student_id, amount_kobo, currency, status, reconciliation_status, created_at,
        bookings(id, reference, status)`,
        { count: "exact" })
      .order("created_at", { ascending: false })
      .range((page - 1) * perPage, page * perPage - 1);
    if (status) query = query.eq("status", status);
    const { data, count, error } = await query;
    if (error) return fail("internal_error", "Could not load transaction records");
    return ok(data ?? [], { pagination: { page, perPage, total: count ?? 0 } });
  });
}
