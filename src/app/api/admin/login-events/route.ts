import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * GET /api/admin/login-events
 *
 * Returns a paginated list of login_events for the security team.
 *
 * Accessible to super_admin and support_staff. RLS also enforces read access
 * on the database side.
 *
 * Filters:
 *  - success: "true" | "false" | "all"
 *  - q: matches email (ilike)
 *  - country: exact country match
 *  - from / to: ISO date range applied to created_at
 *  - sort: column:direction (default created_at:desc)
 *
 * Returns: { items, total, stats }
 */
const SORT_COLUMNS = new Set([
  "created_at",
  "email",
  "ip_address",
  "country",
  "city",
  "success",
]);

interface LoginEventStats {
  totalToday: number;
  successfulToday: number;
  failedToday: number;
  uniqueIpsToday: number;
}

export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "admin-login-events", {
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

  // Verify super_admin OR support_staff role
  const { data: roles } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id);
  const userRoles = (roles ?? []).map((r: { role: string }) => r.role);
  if (!userRoles.includes("super_admin") && !userRoles.includes("support_staff")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const sp = request.nextUrl.searchParams;
  const successParam = sp.get("success") ?? "all";
  const successFilter =
    successParam === "true" ? true : successParam === "false" ? false : null;
  const q = sp.get("q") ?? "";
  const country = sp.get("country") ?? "";
  const from = sp.get("from") ?? "";
  const to = sp.get("to") ?? "";
  const sortParam = sp.get("sort") ?? "created_at:desc";
  const [sortColumnRaw, sortDirRaw] = sortParam.split(":");
  const sortColumn = SORT_COLUMNS.has(sortColumnRaw ?? "")
    ? (sortColumnRaw as string)
    : "created_at";
  const sortDirection = sortDirRaw === "asc" ? "asc" : "desc";

  const page = sp.get("page") ? Number(sp.get("page")) : 1;
  const pageSize = Math.min(
    sp.get("pageSize") ? Number(sp.get("pageSize")) : 25,
    100,
  );
  const fromRow = (page - 1) * pageSize;
  const toRow = fromRow + pageSize - 1;

  let query = supabase
    .from("login_events")
    .select("*", { count: "exact" });

  if (successFilter !== null) {
    query = query.eq("success", successFilter);
  }
  if (q.trim()) {
    query = query.ilike("email", `%${q.trim()}%`);
  }
  if (country.trim()) {
    query = query.ilike("country", `%${country.trim()}%`);
  }
  if (from) {
    query = query.gte("created_at", from);
  }
  if (to) {
    query = query.lte("created_at", to);
  }

  query = query
    .order(sortColumn, { ascending: sortDirection === "asc" })
    .range(fromRow, toRow);

  const { data, error, count } = await query;
  if (error) {
    return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 500 });
  }

  // Compute "today" stats (independent of the active filters).
  const now = new Date();
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const dayStartIso = dayStart.toISOString();

  const stats: LoginEventStats = {
    totalToday: 0,
    successfulToday: 0,
    failedToday: 0,
    uniqueIpsToday: 0,
  };

  const [totalTodayRes, successTodayRes, failedTodayRes, uniqueIpsRes] = await Promise.all([
    supabase
      .from("login_events")
      .select("id", { count: "exact", head: true })
      .gte("created_at", dayStartIso),
    supabase
      .from("login_events")
      .select("id", { count: "exact", head: true })
      .eq("success", true)
      .gte("created_at", dayStartIso),
    supabase
      .from("login_events")
      .select("id", { count: "exact", head: true })
      .eq("success", false)
      .gte("created_at", dayStartIso),
    // Head requests don't return rows, so we fetch distinct IP addresses
    // with a small bounded range and count client-side. RLS allows admins to
    // read this column. The bound keeps the response small even on busy days.
    supabase
      .from("login_events")
      .select("ip_address")
      .not("ip_address", "is", null)
      .gte("created_at", dayStartIso)
      .limit(1000),
  ]);

  stats.totalToday = totalTodayRes.count ?? 0;
  stats.successfulToday = successTodayRes.count ?? 0;
  stats.failedToday = failedTodayRes.count ?? 0;
  const ips = (uniqueIpsRes.data ?? [])
    .map((row: { ip_address: string | null }) => row.ip_address)
    .filter((ip): ip is string => Boolean(ip));
  stats.uniqueIpsToday = new Set(ips).size;

  return NextResponse.json({
    items: data ?? [],
    total: count ?? 0,
    stats,
  });
}
