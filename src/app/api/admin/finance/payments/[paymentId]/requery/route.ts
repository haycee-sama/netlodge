import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyTransaction } from "@/lib/paystack/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * POST /api/admin/finance/payments/[paymentId]/requery
 *
 * Allows finance admins and super admins to investigate a payment's status:
 * 1. Fetches the payment record from the DB
 * 2. If it has a reference, queries Paystack's verify endpoint
 * 3. If Paystack says successful, calls confirm_payment RPC
 * 4. If Paystack says failed/abandoned, marks the payment as failed
 * 5. Returns full investigation results
 *
 * This is the tool finance admins use to resolve stuck payments.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ paymentId: string }> },
) {
  const sec = await securityCheck(request, "payment-requery", { capacity: 10, refillPerSecond: 0.5 });
  if (sec) return sec;

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  // Verify the user is a finance_admin or super_admin
  const { data: roles } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id);
  const userRoles = (roles ?? []).map((r: any) => r.role as string);
  if (!userRoles.includes("finance_admin") && !userRoles.includes("super_admin")) {
    return NextResponse.json({ error: "Not authorized — finance_admin or super_admin role required" }, { status: 403 });
  }

  const { paymentId } = await params;
  if (!paymentId) {
    return NextResponse.json({ error: "paymentId is required" }, { status: 400 });
  }

  const adminClient = createAdminClient();

  // 1. Fetch the payment record
  const { data: payment, error: payError } = await adminClient
    .from("payments")
    .select(`
      id, reference, status, confirmed_by_backend, amount_kobo, fee_kobo, net_kobo,
      channel, gateway_reference, provider_transaction_id, failure_reason,
      initiated_at, confirmed_at, booking_id,
      bookings ( reference, status, student_id, property_id,
        rentable_units ( identifier ),
        properties ( name, landlord_id )
      )
    `)
    .eq("id", paymentId)
    .single();

  if (payError || !payment) {
    return NextResponse.json({ error: "Payment not found" }, { status: 404 });
  }

  const result: {
    payment: any;
    paystackStatus?: string;
    paystackData?: any;
    action?: string;
    rpcResult?: string;
  } = {
    payment: {
      id: payment.id,
      reference: payment.reference,
      status: payment.status,
      confirmed_by_backend: payment.confirmed_by_backend,
      amount_kobo: payment.amount_kobo,
      gateway_reference: payment.gateway_reference,
      failure_reason: payment.failure_reason,
      initiated_at: payment.initiated_at,
      confirmed_at: payment.confirmed_at,
      booking: payment.bookings,
    },
  };

  // 2. If already confirmed, no need to requery
  if (payment.status === "successful" && payment.confirmed_by_backend) {
    result.action = "already_confirmed";
    return NextResponse.json(result);
  }

  // 3. Query Paystack
  const verifyResult = await verifyTransaction(payment.reference);

  if (!verifyResult.success || !verifyResult.data) {
    result.action = "paystack_query_failed";
    result.paystackStatus = verifyResult.error ?? "unknown";
    return NextResponse.json(result);
  }

  const txn = verifyResult.data;
  result.paystackStatus = txn.status;
  result.paystackData = {
    id: txn.id,
    status: txn.status,
    amount: txn.amount,
    currency: txn.currency,
    gateway_response: txn.gateway_response,
    channel: txn.channel,
    fees: txn.fees,
    reference: txn.reference,
    created_at: txn.created_at,
    paid_at: txn.paid_at,
  };

  // 4. If Paystack says successful, confirm the payment
  if (txn.status === "success") {
    const { data: rpcResult, error: rpcError } = await adminClient.rpc("confirm_payment", {
      p_payment_id: payment.id,
      p_gateway_reference: txn.reference,
      p_actor_email: user.email ?? "finance_admin@netlodge.test",
    });

    result.rpcResult = rpcError ? sanitizeMessage(rpcError.message) : String(rpcResult);
    result.action = rpcError ? "confirm_failed" : "confirmed_via_requery";

    // Update payment with actual fee details from Paystack
    if (!rpcError) {
      await adminClient.from("payments").update({
        fee_kobo: Number(txn.fees ?? 0),
        net_kobo: Number(payment.amount_kobo) - Number(txn.fees ?? 0),
        payment_method: txn.channel ?? "card",
        provider_transaction_id: txn.id ?? null,
        gateway_reference: txn.reference,
      }).eq("id", payment.id);
    }
  } else if (txn.status === "failed" || txn.status === "abandoned" || txn.status === "cancelled") {
    // 5. Mark as failed
    await adminClient.from("payments").update({
      status: "failed",
      failure_reason: `Paystack status: ${txn.status}. ${txn.gateway_response ?? ""}`,
    }).eq("id", payment.id);
    result.action = "marked_as_failed";
  } else {
    result.action = `paystack_status_${txn.status}`;
  }

  return NextResponse.json(result);
}
