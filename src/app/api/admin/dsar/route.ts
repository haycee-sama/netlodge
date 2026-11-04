import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * DSAR (Data Subject Access Request) admin list endpoint.
 *
 * Accessible to super_admin and support_staff. RLS also enforces read access
 * on the database side.
 *
 * Filters: status, type, q (description ilike), overdue (true/false),
 * sort (column:direction). Default sort: sla_deadline asc.
 */

type DsarStatus = "pending" | "processing" | "fulfilled" | "rejected" | "cancelled";
type DsarRequestType = "access" | "export" | "rectification" | "erasure" | "objection";

const SORT_COLUMNS = new Set([
  "submitted_at",
  "sla_deadline",
  "created_at",
  "updated_at",
  "status",
  "request_type",
]);

interface DsarStats {
  pending: number;
  processing: number;
  overdue: number;
  fulfilledThisMonth: number;
}

export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "admin-dsar", { capacity: 30, refillPerSecond: 2 });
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
  const status = sp.get("status") ?? "all";
  const type = sp.get("type") ?? "all";
  const q = sp.get("q") ?? "";
  const overdue = sp.get("overdue") === "true";
  const sortParam = sp.get("sort") ?? "sla_deadline:asc";
  const [sortColumnRaw, sortDirRaw] = sortParam.split(":");
  const sortColumn = SORT_COLUMNS.has(sortColumnRaw ?? "") ? (sortColumnRaw as string) : "sla_deadline";
  const sortDirection = sortDirRaw === "desc" ? "desc" : "asc";

  const page = sp.get("page") ? Number(sp.get("page")) : 1;
  const pageSize = Math.min(sp.get("pageSize") ? Number(sp.get("pageSize")) : 25, 100);
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  // Build the list query with requester join
  let query = supabase
    .from("dsar_requests")
    .select("*, requester:profiles!user_id(email, first_name, last_name)", { count: "exact" });

  if (status !== "all") {
    query = query.eq("status", status as DsarStatus);
  }
  if (type !== "all") {
    query = query.eq("request_type", type as DsarRequestType);
  }
  if (q.trim()) {
    query = query.ilike("description", `%${q.trim()}%`);
  }
  if (overdue) {
    query = query
      .lt("sla_deadline", new Date().toISOString())
      .in("status", ["pending", "processing"]);
  }

  query = query.order(sortColumn, { ascending: sortDirection === "asc" }).range(from, to);

  const { data, error, count } = await query;
  if (error) {
    return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 500 });
  }

  // Compute global stats (independent of the active filters) for the header cards.
  const nowIso = new Date().toISOString();
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const monthStartIso = monthStart.toISOString();

  const stats: DsarStats = { pending: 0, processing: 0, overdue: 0, fulfilledThisMonth: 0 };

  const [pendingRes, processingRes, overdueRes, fulfilledMonthRes] = await Promise.all([
    supabase.from("dsar_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("dsar_requests").select("id", { count: "exact", head: true }).eq("status", "processing"),
    supabase
      .from("dsar_requests")
      .select("id", { count: "exact", head: true })
      .lt("sla_deadline", nowIso)
      .in("status", ["pending", "processing"]),
    supabase
      .from("dsar_requests")
      .select("id", { count: "exact", head: true })
      .eq("status", "fulfilled")
      .gte("fulfilled_at", monthStartIso),
  ]);

  stats.pending = pendingRes.count ?? 0;
  stats.processing = processingRes.count ?? 0;
  stats.overdue = overdueRes.count ?? 0;
  stats.fulfilledThisMonth = fulfilledMonthRes.count ?? 0;

  return NextResponse.json({ items: data ?? [], total: count ?? 0, stats });
}
