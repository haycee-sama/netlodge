import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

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
  if (error) return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 400 });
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
  if (body.title.length > 200) return NextResponse.json({ error: "Title must be 200 characters or less" }, { status: 400 });
  if (body.description && body.description.length > 5000) return NextResponse.json({ error: "Description must be 5000 characters or less" }, { status: 400 });
  const { data, error } = await supabase.from("maintenance_requests").insert({
    title: body.title.trim(),
    description: body.description?.trim() ?? "",
    property_id: body.property_id ?? null,
    priority: body.priority ?? "medium",
    status: "open",
    requested_by: user.id,
  }).select("id").single();
  if (error) return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 400 });

  // ─── Notification: maintenance request created ───
  try {
    const { notify } = await import("@/lib/notifications/notify");
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const admin = createAdminClient();
    if (body.property_id) {
      const { data: prop } = await admin.from("properties")
        .select("landlord_id, name").eq("id", body.property_id).single();
      if (prop) {
        notify({
          recipientIds: [prop.landlord_id], type: "maintenance_update",
          title: "New maintenance request",
          body: `A maintenance request was filed for "${prop.name}": ${body.title}`,
          href: `/landlord/maintenance`, category: "action_required",
          entityType: "maintenance", entityId: data.id,
        });
      }
    }
  } catch { /* Non-fatal */ }

  return NextResponse.json({ id: data.id }, { status: 201 });
}
