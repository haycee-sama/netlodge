import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";

export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "maintenance", { capacity: 30, refillPerSecond: 2 });
  if (sec) return sec;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const { data, error } = await supabase
    .from("maintenance_requests")
    .select("*")
    .or(`requested_by.eq.${user.id}`)
    .order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ items: data ?? [] });
}

export async function POST(request: NextRequest) {
  const sec = await securityCheck(request, "maintenance", { capacity: 10, refillPerSecond: 1 });
  if (sec) return sec;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  let body: { title?: string; description?: string; property_id?: string; priority?: string };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  if (!body.title?.trim()) return NextResponse.json({ error: "title required" }, { status: 400 });
  const { data, error } = await supabase.from("maintenance_requests").insert({
    title: body.title.trim(),
    description: body.description?.trim() ?? "",
    property_id: body.property_id ?? null,
    priority: body.priority ?? "medium",
    status: "open",
    requested_by: user.id,
  }).select("id").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ id: data.id }, { status: 201 });
}
