/** GET /api/v1/admin/finance/transactions — search transactions by reference, booking, or payment. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("finance.transactions.read");
    const rl = await enforceRateLimit(`${profileId}:finance:transactions`, "read"); if (rl) return rl;
    const url = new URL(request.url);
    const search = url.searchParams.get("search")?.trim();
    const status = url.searchParams.get("status");
    const page = Math.max(1, Number(url.searchParams.get("page") ?? "1"));
    const perPage = Math.min(100, Math.max(1, Number(url.searchParams.get("per_page") ?? "20")));

    const supabase = await createTypedClient();

    // Search across payment_attempts and bookings by reference
    if (search) {
      // Search payment_attempts by reference
      const { data: payments } = await supabase
        .from("payment_attempts")
        .select(`id, reference, booking_id, student_id, amount_kobo, currency, status, reconciliation_status, created_at,
          bookings(id, reference, status, property_id)`)
        .ilike("reference", `%${search}%`)
        .order("created_at", { ascending: false })
        .limit(perPage);
      // Search bookings by reference
      const { data: bookings } = await supabase
        .from("bookings")
        .select(`id, reference, student_id, property_id, status, check_in_date, check_out_date, created_at`)
        .ilike("reference", `%${search}%`)
        .order("created_at", { ascending: false })
        .limit(perPage);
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
    if (status && ["initialized", "pending", "processing", "success", "failed", "abandoned", "reversed"].includes(status)) {
      query = query.eq("status", status as "initialized" | "pending" | "processing" | "success" | "failed" | "abandoned" | "reversed");
    }
    const { data, count, error } = await query;
    if (error) return ok([], { pagination: { page, perPage, total: 0 } });
    return ok(data ?? [], { pagination: { page, perPage, total: count ?? 0 } });
  });
}
