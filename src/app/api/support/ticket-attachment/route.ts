import { NextRequest, NextResponse } from "next/server";
import { uploadFile } from "@/lib/supabase/storage-service";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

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
