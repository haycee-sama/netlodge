import { NextRequest, NextResponse } from "next/server";
import { securityCheck } from "@/lib/security/api-security";
import { createClient } from "@/lib/supabase/server";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/** DELETE /api/saved-searches/[searchId] — delete a saved search */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ searchId: string }> }) {
  const sec = await securityCheck(request, "saved-search-delete", { capacity: 10, refillPerSecond: 1 });
  if (sec) return sec;
  const { searchId } = await params;
  const supabase = await createClient();
  const { error } = await supabase.from("saved_searches").delete().eq("id", searchId);
  if (error) return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 400 });
  return NextResponse.json({ success: true });
}
