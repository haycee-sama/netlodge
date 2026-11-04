import { NextRequest, NextResponse } from "next/server";
import { addInternalNote } from "@/lib/supabase/admin-service";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * POST /api/admin/verification/[caseId]/notes
 *
 * Add an internal note to a verification case. Visible only to officers +
 * super admins (RLS enforces on internal_notes).
 *
 * Body: { message: string }
 *
 * GA-SEC-001 FIX: Added securityCheck (CSRF validateOrigin + rate limit).
 * Previously this route had no CSRF protection — authorization was
 * enforced inside addInternalNote() via requireRole(), but a cross-origin
 * request with valid cookies could theoretically submit a note.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ caseId: string }> }) {
  // CSRF + rate limit (capacity 30, refill 2/s)
  const sec = await securityCheck(request, "admin-verification-notes", { capacity: 30, refillPerSecond: 2 });
  if (sec) return sec;

  const { caseId } = await params;
  if (!caseId) return NextResponse.json({ error: "caseId is required" }, { status: 400 });

  let body: { message?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body.message || !body.message.trim()) {
    return NextResponse.json({ error: "message is required" }, { status: 400 });
  }

  const result = await addInternalNote(caseId, body.message, request);
  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json(result.data);
}
