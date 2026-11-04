import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

async function requireSuperAdmin() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { error: NextResponse.json({ error: "Not authenticated" }, { status: 401 }), supabase: null, user: null };
  const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
  const userRoles = (roles ?? []).map((r: any) => r.role as string);
  if (!userRoles.includes("super_admin")) return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }), supabase: null, user: null };
  return { error: null, supabase, user };
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const sec = await securityCheck(request, "admin-announcements", { capacity: 30, refillPerSecond: 2 });
  if (sec) return sec;
  const { error, supabase } = await requireSuperAdmin();
  if (error || !supabase) return error;
  const { id } = await params;

  const { data, error: dbError } = await supabase.from("system_announcements").select("*").eq("id", id).single();
  if (dbError) return NextResponse.json({ error: sanitizeMessage(dbError.message) }, { status: 404 });
  return NextResponse.json(data);
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const sec = await securityCheck(request, "admin-announcement-update", { capacity: 10, refillPerSecond: 0.5 });
  if (sec) return sec;
  const { error, supabase } = await requireSuperAdmin();
  if (error || !supabase) return error;
  const { id } = await params;

  let body: {
    title?: string; body?: string;
    audience?: string; severity?: string;
    active?: boolean; startsAt?: string; endsAt?: string | null;
  };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  const update: Record<string, unknown> = {};
  if (body.title !== undefined) update.title = body.title.trim();
  if (body.body !== undefined) update.body = body.body.trim();
  if (body.audience !== undefined) {
    if (!["all", "students", "landlords", "staff", "admins"].includes(body.audience)) {
      return NextResponse.json({ error: "Invalid audience" }, { status: 400 });
    }
    update.audience = body.audience;
  }
  if (body.severity !== undefined) {
    if (!["info", "warning", "critical"].includes(body.severity)) {
      return NextResponse.json({ error: "Invalid severity" }, { status: 400 });
    }
    update.severity = body.severity;
  }
  if (body.active !== undefined) update.active = body.active;
  if (body.startsAt !== undefined) update.starts_at = body.startsAt;
  if (body.endsAt !== undefined) update.ends_at = body.endsAt;

  const { data, error: dbError } = await supabase.from("system_announcements").update(update).eq("id", id).select("id").single();
  if (dbError) return NextResponse.json({ error: sanitizeMessage(dbError.message) }, { status: 500 });
  return NextResponse.json({ id: data.id });
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const sec = await securityCheck(request, "admin-announcement-delete", { capacity: 10, refillPerSecond: 0.5 });
  if (sec) return sec;
  const { error, supabase } = await requireSuperAdmin();
  if (error || !supabase) return error;
  const { id } = await params;

  const { error: dbError } = await supabase.from("system_announcements").delete().eq("id", id);
  if (dbError) return NextResponse.json({ error: sanitizeMessage(dbError.message) }, { status: 500 });
  return NextResponse.json({ success: true });
}
