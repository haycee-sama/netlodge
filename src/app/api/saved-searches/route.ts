import { NextRequest, NextResponse } from "next/server";
import { securityCheck } from "@/lib/security/api-security";
import { createClient } from "@/lib/supabase/server";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/** GET /api/saved-searches — list current user's saved searches */
/** POST /api/saved-searches — save a new search */
export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "saved-search-read", { capacity: 30, refillPerSecond: 2 });
  if (sec) return sec;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("saved_searches")
    .select("*")
    .eq("is_active", true)
    .order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 400 });
  return NextResponse.json({ items: data ?? [] });
}

export async function POST(request: NextRequest) {
  const sec = await securityCheck(request, "saved-search-create", { capacity: 10, refillPerSecond: 1 });
  if (sec) return sec;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  let body: { name?: string; filters?: Record<string, unknown> };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  if (!body.name || body.name.trim().length < 3) return NextResponse.json({ error: "name required (min 3 chars)" }, { status: 400 });
  if (!body.filters) return NextResponse.json({ error: "filters required" }, { status: 400 });

  const { data, error } = await supabase
    .from("saved_searches")
    .insert({ user_id: user.id, name: body.name.trim(), filters: body.filters })
    .select("id")
    .single();

  if (error) return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 400 });
  return NextResponse.json({ success: true, id: data.id }, { status: 201 });
}
