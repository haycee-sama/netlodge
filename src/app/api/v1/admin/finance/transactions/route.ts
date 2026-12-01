/** GET /api/v1/admin/finance/transactions — search transactions by reference, booking, or payment. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { sanitizePostgrestIlike } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

// Allowlist from payment_attempts.status (route's existing inline allowlist).
const paymentStatusSchema = z.enum([
  "initialized", "pending", "processing", "success", "failed", "abandoned", "reversed",
]);

const querySchema = z.object({
  search: z.string().trim().max(100).optional(),
  status: paymentStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(100).default(20),
}).strict();

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("finance.transactions.read");
    const rl = await enforceRateLimit(`${profileId}:finance:transactions`, "read"); if (rl) return rl;
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail("validation_failed", "Invalid query parameters", { details: parsed.error.flatten().fieldErrors });
    const { search, status, page, per_page } = parsed.data;

    const supabase = await createTypedClient();

    // Search across payment_attempts and bookings by reference.
    if (search) {
      // Escape ILIKE wildcards so the search value is a literal substring
      // (audit H-V4). `.ilike()` takes the value as a SQL parameter, so this
      // is not a filter-injection vector — only a wildcard-matching concern.
      const s = sanitizePostgrestIlike(search);
      // Search payment_attempts by reference
      const paymentsQ = await supabase
        .from("payment_attempts")
        .select(`id, reference, booking_id, student_id, amount_kobo, currency, status, reconciliation_status, created_at,
          bookings(id, reference, status, property_id)`)
        .ilike("reference", `%${s}%`)
        .order("created_at", { ascending: false })
        .limit(per_page);
      // A genuine DB/query failure must NOT be reported as an empty `payments`
      // array with HTTP 200 (false "no matches"). Surface internal_error; the
      // underlying error is logged server-side with the search context.
      if (paymentsQ.error) {
        console.error("[admin/finance/transactions] search payments query failed", { code: paymentsQ.error.code, message: paymentsQ.error.message });
        return fail("internal_error", "Lookup failed");
      }
      // Search bookings by reference
      const bookingsQ = await supabase
        .from("bookings")
        .select(`id, reference, student_id, property_id, status, check_in_date, check_out_date, created_at`)
        .ilike("reference", `%${s}%`)
        .order("created_at", { ascending: false })
        .limit(per_page);
      if (bookingsQ.error) {
        console.error("[admin/finance/transactions] search bookings query failed", { code: bookingsQ.error.code, message: bookingsQ.error.message });
        return fail("internal_error", "Lookup failed");
      }
      return ok({
        payments: paymentsQ.data ?? [],
        bookings: bookingsQ.data ?? [],
      });
    }

    // No search — return paginated payment attempts with booking info
    const from = (page - 1) * per_page;
    let query = supabase
      .from("payment_attempts")
      .select(`id, reference, booking_id, student_id, amount_kobo, currency, status, reconciliation_status, created_at,
        bookings(id, reference, status)`,
        { count: "exact" })
      .order("created_at", { ascending: false })
      .range(from, from + per_page - 1);
    if (status) {
      query = query.eq("status", status);
    }
    const { data, count, error } = await query;
    // Carryover (Batch 6): a DB error must NOT be reported as an empty
    // success (false "no transactions"). Surface internal_error; the
    // server-side log is retained.
    if (error) {
      console.error("[admin/finance/transactions] list query failed", { code: error.code, message: error.message });
      return fail("internal_error", "Lookup failed");
    }
    return ok(data ?? [], { pagination: { page, perPage: per_page, total: count ?? 0 } });
  });
}
