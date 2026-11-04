import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * GET /api/finance/payouts
 * Returns payout list with details for admin UI.
 * Query params: status (filter), limit, offset
 *
 * Requires finance_admin or super_admin role.
 */
export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "finance-payouts", { capacity: 30, refillPerSecond: 2 });
  if (sec) return sec;

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
  const isAuthorized = (roles ?? []).some((r: { role: string }) => ["finance_admin", "super_admin"].includes(r.role));
  if (!isAuthorized) return NextResponse.json({ error: "Not authorized" }, { status: 403 });

  const { searchParams } = new URL(request.url);
  const status = searchParams.get("status");
  const limit = parseInt(searchParams.get("limit") ?? "50");
  const offset = parseInt(searchParams.get("offset") ?? "0");

  const { data: payouts, error } = await supabase.rpc("get_all_payouts_summary", {
    p_limit: limit,
    p_offset: offset,
    p_status: status,
  });

  if (error) return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 500 });

  return NextResponse.json({ payouts: payouts ?? [] });
}

/**
 * POST /api/finance/payouts/[payoutId]/approve
 * Body: { payoutId }
 * Approves a payout (first or second approval depending on threshold).
 */
export async function POST(request: NextRequest) {
  const sec = await securityCheck(request, "finance-payouts", { capacity: 10, refillPerSecond: 1, failClosed: true });
  if (sec) return sec;

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
  const isAuthorized = (roles ?? []).some((r: { role: string }) => ["finance_admin", "super_admin"].includes(r.role));
  if (!isAuthorized) return NextResponse.json({ error: "Not authorized" }, { status: 403 });

  let body: { payoutId?: string };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  if (!body.payoutId) return NextResponse.json({ error: "payoutId is required" }, { status: 400 });

  const { data: result, error } = await supabase.rpc("approve_payout", {
    p_payout_id: body.payoutId,
    p_actor_email: user.email,
  });

  if (error) {
    if (error.message.includes("Not authenticated")) return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 401 });
    if (error.message.includes("Not authorized")) return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 403 });
    if (error.message.includes("Conflict of interest")) return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 403 });
    if (error.message.includes("already gave the first approval")) return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 403 });
    if (error.message.includes("not in an approval-eligible")) return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 400 });
    return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 500 });
  }

  const status = String(result ?? "");
  const needsTransfer = status === "approved";

  let transferResult: { initiated?: boolean; error?: string } | undefined;
  if (needsTransfer && process.env.PAYOUTS_ENABLED === "true") {
    // Load payout details for transfer initiation
    const { data: payoutDetails } = await supabase.rpc("get_payout_details", { p_payout_id: body.payoutId });
    const details = payoutDetails as any;

    if (details?.net_kobo > 0 && details?.bank_account_masked && details?.bank_account_masked !== "Not configured") {
      // Load landlord's verified bank account for recipient code
      const { data: bankAccount } = await supabase
        .from("landlord_bank_accounts")
        .select("paystack_recipient_code")
        .eq("landlord_id", details.landlord_id)
        .eq("is_active", true)
        .eq("is_verified", true)
        .single();

      if (bankAccount?.paystack_recipient_code) {
        try {
          const { initiateTransfer } = await import("@/lib/paystack/server");
          const transferRef = `NLG-TRF-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
          const transferRes = await initiateTransfer({
            amountKobo: details.net_kobo,
            recipientCode: bankAccount.paystack_recipient_code,
            reference: transferRef,
            reason: `NetLodge payout ${details.reference}`,
          });

          if (transferRes.error || !transferRes.data) {
            transferResult = { error: transferRes.error ?? "Transfer failed" };
            await supabase.from("payouts").update({
              status: "scheduled",
              transfer_failure_reason: transferResult.error,
            }).eq("id", body.payoutId);
          } else {
            transferResult = { initiated: true };
            const { createAdminClient } = await import("@/lib/supabase/admin");
            const admin = createAdminClient();
            await admin.from("payouts").update({
              status: "transfer_initiated",
              transfer_reference: transferRef,
              transfer_code: transferRes.data.transferCode,
              transfer_initiated_at: new Date().toISOString(),
            }).eq("id", body.payoutId);
          }
        } catch (e: any) {
          transferResult = { error: sanitizeMessage(e.message) };
        }
      } else {
        transferResult = { error: "No verified bank account with recipient code" };
      }
    }
  }

  return NextResponse.json({
    result: status,
    transferInitiated: transferResult?.initiated ?? false,
    transferError: transferResult?.error,
    payoutsEnabled: process.env.PAYOUTS_ENABLED === "true",
  });
}
