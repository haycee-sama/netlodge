import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * GET /api/admin/announcements
 *
 * Lists all system_announcements (active + inactive), paginated, filterable
 * by audience / severity / active. super_admin only — RLS also enforces.
 */
export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "admin-announcements", { capacity: 30, refillPerSecond: 2 });
  if (sec) return sec;

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
  const userRoles = (roles ?? []).map((r: any) => r.role as string);
  if (!userRoles.includes("super_admin")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const sp = request.nextUrl.searchParams;
  const audience = sp.get("audience") ?? "all";
  const severity = sp.get("severity") ?? "all";
  const active = sp.get("active") ?? "all";
  const q = sp.get("q") ?? "";
  const page = sp.get("page") ? Number(sp.get("page")) : 1;
  const pageSize = Math.min(sp.get("pageSize") ? Number(sp.get("pageSize")) : 50, 200);
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = supabase.from("system_announcements").select("*", { count: "exact" });
  if (audience !== "all") query = query.eq("audience", audience);
  if (severity !== "all") query = query.eq("severity", severity);
  if (active === "true") query = query.eq("active", true);
  else if (active === "false") query = query.eq("active", false);
  if (q.trim()) query = query.or(`title.ilike.%${q}%,body.ilike.%${q}%`);

  query = query.order("created_at", { ascending: false }).range(from, to);

  const { data, error, count } = await query;
  if (error) return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 500 });

  return NextResponse.json({ items: data ?? [], total: count ?? 0 });
}

/**
 * POST /api/admin/announcements
 *
 * Create a new system_announcement. super_admin only.
 *
 * Body: { title, body, audience?, severity?, active?, startsAt?, endsAt? }
 */
export async function POST(request: NextRequest) {
  const sec = await securityCheck(request, "admin-announcement-create", { capacity: 10, refillPerSecond: 0.5 });
  if (sec) return sec;

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
  const userRoles = (roles ?? []).map((r: any) => r.role as string);
  if (!userRoles.includes("super_admin")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  let body: {
    title?: string; body?: string;
    audience?: string; severity?: string;
    active?: boolean; startsAt?: string; endsAt?: string | null;
  };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  if (!body.title?.trim() || !body.body?.trim()) return NextResponse.json({ error: "title and body are required" }, { status: 400 });
  if (body.title.length > 200) return NextResponse.json({ error: "Title must be 200 characters or less" }, { status: 400 });
  if (body.body.length > 10000) return NextResponse.json({ error: "Body must be 10000 characters or less" }, { status: 400 });

  const audience = body.audience ?? "all";
  if (!["all", "students", "landlords", "staff", "admins"].includes(audience)) {
    return NextResponse.json({ error: "audience must be all, students, landlords, staff, or admins" }, { status: 400 });
  }

  const severity = body.severity ?? "info";
  if (!["info", "warning", "critical"].includes(severity)) {
    return NextResponse.json({ error: "severity must be info, warning, or critical" }, { status: 400 });
  }

  const { data: row, error } = await supabase
    .from("system_announcements")
    .insert({
      title: body.title.trim(),
      body: body.body.trim(),
      audience,
      severity,
      active: body.active ?? true,
      starts_at: body.startsAt ?? new Date().toISOString(),
      ends_at: body.endsAt ?? null,
      created_by: user.id,
    })
    .select("id")
    .single();

  if (error) return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 500 });
  return NextResponse.json({ id: row.id }, { status: 201 });
}
