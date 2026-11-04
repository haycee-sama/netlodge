import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * GET /api/admin/sms-log
 *
 * Returns a paginated, filterable list of SMS log rows for the super admin
 * SMS audit view. RLS on the `sms_log` table already restricts read access to
 * super_admin, support_staff, and finance_admin — this endpoint additionally
 * requires the caller to be super_admin (the most privileged role).
 *
 * Query params:
 *  - page, pageSize (pagination)
 *  - category (sms_category enum value, optional)
 *  - status (sms_status enum value, optional)
 *  - q (case-insensitive substring match on phone or message)
 *  - from, to (ISO date range applied to queued_at)
 *  - sort (format "column:asc" or "column:desc"; default "queued_at:desc")
 *
 * Response: { items: SmsLogRow[], total: number }
 */

const ALLOWED_SORT_COLUMNS = new Set([
  "queued_at",
  "sent_at",
  "delivered_at",
  "created_at",
  "phone",
  "status",
  "category",
  "retry_count",
]);

const ALLOWED_CATEGORIES = new Set([
  "booking_confirmation",
  "payment_failure",
  "booking_cancellation",
  "verification_decision",
  "payout_settlement",
  "dispute_update",
  "account_deletion_warning",
  "critical_alert",
]);

const ALLOWED_STATUSES = new Set(["queued", "sent", "delivered", "failed"]);

interface SmsLogRow {
  id: string;
  user_id: string | null;
  phone: string;
  message: string;
  category: string;
  status: string;
  provider: string;
  provider_message_id: string | null;
  queued_at: string;
  sent_at: string | null;
  delivered_at: string | null;
  failure_reason: string | null;
  retry_count: number;
  created_at: string;
}

export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "admin-sms-log", {
    capacity: 30,
    refillPerSecond: 2,
  });
  if (sec) return sec;

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  // Verify super_admin role
  const { data: roles } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id);
  const userRoles = (roles ?? []).map((r: { role: string }) => r.role);
  if (!userRoles.includes("super_admin")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const sp = request.nextUrl.searchParams;
  const page = Math.max(1, Number(sp.get("page") ?? 1));
  const pageSize = Math.min(Number(sp.get("pageSize") ?? 50), 200);
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const category = sp.get("category");
  const status = sp.get("status");
  const q = sp.get("q")?.trim();
  const dateFrom = sp.get("from");
  const dateTo = sp.get("to");

  const sortParam = sp.get("sort") ?? "queued_at:desc";
  const [sortColumnRaw, sortDirRaw] = sortParam.split(":");
  const sortColumn = ALLOWED_SORT_COLUMNS.has(sortColumnRaw ?? "")
    ? (sortColumnRaw as string)
    : "queued_at";
  const sortDirection: "asc" | "desc" =
    sortDirRaw === "asc" ? "asc" : "desc";

  let query = supabase
    .from("sms_log")
    .select("*", { count: "exact" });

  if (category && ALLOWED_CATEGORIES.has(category)) {
    query = query.eq("category", category);
  }
  if (status && ALLOWED_STATUSES.has(status)) {
    query = query.eq("status", status);
  }
  if (q) {
    // ilike on phone OR message, OR-joined via the `or` filter
    const esc = q.replace(/,/g, "\\,");
    query = query.or(
      `phone.ilike.%${esc}%,message.ilike.%${esc}%`,
    );
  }
  if (dateFrom) {
    query = query.gte("queued_at", dateFrom);
  }
  if (dateTo) {
    // Include the entire "to" day by adding one day
    query = query.lte("queued_at", dateTo);
  }

  query = query
    .order(sortColumn, { ascending: sortDirection === "asc" })
    .range(from, to);

  const { data, error, count } = await query as {
    data: SmsLogRow[] | null;
    error: { message: string } | null;
    count: number | null;
  };

  if (error) {
    return NextResponse.json(
      { error: sanitizeMessage(error.message) },
      { status: 500 },
    );
  }

  return NextResponse.json({
    items: data ?? [],
    total: count ?? 0,
  });
}
