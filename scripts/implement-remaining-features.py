import os

# 1. Push notification subscribe API already exists at /api/notifications/push/subscribe
# Just need to add a toggle in student settings

# 2. Create maintenance request API route
os.makedirs("src/app/api/maintenance", exist_ok=True)
with open("src/app/api/maintenance/route.ts", "w") as f:
    f.write('''import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";

export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "maintenance", { capacity: 30, refillPerSecond: 2 });
  if (sec) return sec;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const { data, error } = await supabase.from("maintenance_requests").select("*").or(\`student_id.eq.\${user.id},landlord_id.eq.\${user.id}\`).order("created_at", { ascending: false });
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
''')

# 3. Create ticket attachment API route
os.makedirs("src/app/api/support/ticket-attachment", exist_ok=True)
with open("src/app/api/support/ticket-attachment/route.ts", "w") as f:
    f.write('''import { NextRequest, NextResponse } from "next/server";
import { uploadFile } from "@/lib/supabase/storage-service";
import { securityCheck } from "@/lib/security/api-security";

export async function POST(request: NextRequest) {
  const sec = await securityCheck(request, "ticket-attachment", { capacity: 10, refillPerSecond: 1 });
  if (sec) return sec;
  const formData = await request.formData().catch(() => null);
  if (!formData) return NextResponse.json({ error: "Expected multipart/form-data" }, { status: 400 });
  const file = formData.get("file");
  if (!file || !(file instanceof File)) return NextResponse.json({ error: "file required" }, { status: 400 });
  const ticketId = (formData.get("ticketId") as string | null) || undefined;
  const buffer = await file.arrayBuffer();
  const result = await uploadFile("ticket-attachments", { name: file.name, size: file.size, type: file.type, buffer }, ticketId, request);
  if (result.error) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.data, { status: 201 });
}
''')

print("Created: maintenance API + ticket attachment API")
