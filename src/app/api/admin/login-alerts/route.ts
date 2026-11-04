import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * GET /api/admin/login-alerts
 *
 * Returns a paginated list of login_alerts (suspicious-login signals).
 *
 * Accessible to super_admin and support_staff. RLS also enforces read access
 * on the database side; super_admin and support_staff may UPDATE rows to mark
 * them resolved.
 *
 * Filters:
 *  - severity: "low" | "medium" | "high" | "critical" | "all"
 *  - resolved: "true" | "false" | "all"
 *  - rule: matches rule (ilike), e.g. "brute_force"
 *  - q: matches email (ilike)
 *  - from / to: ISO date range applied to created_at
 *  - sort: column:direction (default created_at:desc)
 *
 * Returns: { items, total, stats }
 */
const SORT_COLUMNS = new Set([
  "created_at",
  "email",
  "rule",
  "severity",
  "resolved_at",
  "country",
]);

interface LoginAlertStats {
  openAlerts: number;
  criticalUnresolved: number;
  resolvedThisWeek: number;
  totalThisWeek: number;
}

export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "admin-login-alerts", {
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
  const severity = sp.get("severity") ?? "all";
  const resolvedParam = sp.get("resolved") ?? "all";
  const rule = sp.get("rule") ?? "";
  const q = sp.get("q") ?? "";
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

  // Build the list query with resolver join.
  // `resolver:profiles!resolved_by` joins the profiles table on resolved_by,
  // giving us the email of the admin who marked the alert resolved.
  let query = supabase
    .from("login_alerts")
    .select(
      "*, resolver:profiles!resolved_by(email, first_name, last_name)",
      { count: "exact" },
    );

  if (severity !== "all" && ["low", "medium", "high", "critical"].includes(severity)) {
    query = query.eq("severity", severity);
  }
  if (resolvedParam === "true") {
    query = query.not("resolved_at", "is", null);
  } else if (resolvedParam === "false") {
    query = query.is("resolved_at", null);
  }
  if (rule.trim()) {
    query = query.ilike("rule", `%${rule.trim()}%`);
  }
  if (q.trim()) {
    query = query.ilike("email", `%${q.trim()}%`);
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

  // Compute global stats (independent of the active filters) for the header cards.
  const now = new Date();
  const weekStart = new Date(now);
  // ISO week: start on Monday.
  const dayOfWeek = (weekStart.getDay() + 6) % 7; // 0 = Monday
  weekStart.setDate(weekStart.getDate() - dayOfWeek);
  weekStart.setHours(0, 0, 0, 0);
  const weekStartIso = weekStart.toISOString();

  const stats: LoginAlertStats = {
    openAlerts: 0,
    criticalUnresolved: 0,
    resolvedThisWeek: 0,
    totalThisWeek: 0,
  };

  const [
    openRes,
    criticalUnresolvedRes,
    resolvedWeekRes,
    totalWeekRes,
  ] = await Promise.all([
    supabase
      .from("login_alerts")
      .select("id", { count: "exact", head: true })
      .is("resolved_at", null),
    supabase
      .from("login_alerts")
      .select("id", { count: "exact", head: true })
      .eq("severity", "critical")
      .is("resolved_at", null),
    supabase
      .from("login_alerts")
      .select("id", { count: "exact", head: true })
      .not("resolved_at", "is", null)
      .gte("resolved_at", weekStartIso),
    supabase
      .from("login_alerts")
      .select("id", { count: "exact", head: true })
      .gte("created_at", weekStartIso),
  ]);

  stats.openAlerts = openRes.count ?? 0;
  stats.criticalUnresolved = criticalUnresolvedRes.count ?? 0;
  stats.resolvedThisWeek = resolvedWeekRes.count ?? 0;
  stats.totalThisWeek = totalWeekRes.count ?? 0;

  return NextResponse.json({
    items: data ?? [],
    total: count ?? 0,
    stats,
  });
}
