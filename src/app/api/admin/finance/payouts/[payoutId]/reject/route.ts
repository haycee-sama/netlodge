import { NextRequest, NextResponse } from "next/server";
import { rejectPayout } from "@/lib/supabase/finance-service";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

export async function POST(request: NextRequest, { params }: { params: Promise<{ payoutId: string }> }) {
  const { payoutId } = await params;
  if (!payoutId) return NextResponse.json({ error: "payoutId is required" }, { status: 400 });

  const sec = await securityCheck(request, "finance-payout-reject", { capacity: 5, refillPerSecond: 0.2, failClosed: true });
  if (sec) return sec;

  let body: { reason?: string };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  if (!body.reason?.trim()) return NextResponse.json({ error: "reason is required" }, { status: 400 });

  const result = await rejectPayout(payoutId, body.reason, request);
  if (result.error) return NextResponse.json({ error: result.error }, { status: result.status });

  // ─── Notification: payout rejected ───
  try {
    const { notify } = await import("@/lib/notifications/notify");
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const admin = createAdminClient();
    const { data: payout } = await admin.from("payouts")
      .select("landlord_id, net_kobo, reference").eq("id", payoutId).single();
    if (payout) {
      const amountNgn = (Number(payout.net_kobo) / 100).toLocaleString("en-NG", { style: "currency", currency: "NGN" });
      notify({ recipientIds: [payout.landlord_id], type: "payout_update",
        title: "Payout rejected", body: `Your payout of ${amountNgn} (ref: ${payout.reference}) was rejected. Reason: ${body.reason}`,
        href: "/landlord/payouts", category: "critical",
        entityType: "payout", entityId: payoutId });
    }
  } catch { /* Non-fatal */ }

  return NextResponse.json(result.data);
}
