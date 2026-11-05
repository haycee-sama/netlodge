import { NextRequest, NextResponse } from "next/server";
import { replyToTicket } from "@/lib/supabase/student-support-service";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

export async function POST(request: NextRequest, { params }: { params: Promise<{ ticketId: string }> }) {
  const { ticketId } = await params;
  if (!ticketId) return NextResponse.json({ error: "ticketId is required" }, { status: 400 });

  const sec = await securityCheck(request, "student-ticket-reply", { capacity: 5, refillPerSecond: 0.2 });
  if (sec) return sec;

  let body: { message?: string };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  if (!body.message?.trim()) return NextResponse.json({ error: "message is required" }, { status: 400 });
  if (body.message.length > 5000) return NextResponse.json({ error: "Message must be 5000 characters or less" }, { status: 400 });

  const result = await replyToTicket(ticketId, body.message, request);
  if (result.error) return NextResponse.json({ error: result.error }, { status: result.status });

  // ─── Notification: ticket reply ───
  try {
    const { notify, notifySupportStaff } = await import("@/lib/notifications/notify");
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const admin = createAdminClient();
    const { data: ticket } = await admin.from("support_tickets")
      .select("student_id, subject").eq("id", ticketId).single();
    if (ticket) {
      notify({
        recipientIds: [ticket.student_id], type: "support_update",
        title: "Support ticket updated", body: `Your ticket "${ticket.subject}" has a new reply.`,
        href: `/student/support`, category: "informational",
        entityType: "support_ticket", entityId: ticketId });
    }
  } catch { /* Non-fatal */ }

  return NextResponse.json(result.data, { status: 201 });
}
