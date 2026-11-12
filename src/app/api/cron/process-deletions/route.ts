/** GET /api/cron/process-deletions — process account deletion requests. */
import { serviceClient } from "@/lib/api/service-client";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function authenticate(request: Request): boolean {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false;
  const header = request.headers.get("x-vercel-cron-auth") || request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : header;
  if (!token || token.length !== expected.length) return false;
  return token === expected;
}

export async function GET(request: Request) {
  if (!authenticate(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const svc: any = serviceClient();
  // Check for accounts with account_status = 'deactivated' that have no active bookings
  // This is a safe, conservative approach — only processes accounts that are already deactivated
  // and have no financial obligations.
  const { data: candidates } = await svc
    .from("profiles").select("id, email")
    .eq("account_status", "deactivated")
    .not("id","in","(select student_id from bookings where status in ('confirmed','checked_in','occupied','pending_payment','payment_processing'))");

  // For now, just report — actual deletion requires careful data retention handling
  return NextResponse.json({
    status: "scanned",
    deletion_candidates: candidates?.length ?? 0,
    message: "Deletion candidates identified. Manual review required before actual deletion."
  });
}
