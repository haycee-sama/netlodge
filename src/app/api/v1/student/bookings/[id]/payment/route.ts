/**
 * POST /api/v1/student/bookings/[id]/payment — initialize a Paystack payment.
 * GET /api/v1/student/bookings/[id]/payment — retrieve payment status.
 * ===========================================================================
 * Phase 7 §7 + §12.
 *
 * POST flow:
 *   1. Authenticate student + verify account active.
 *   2. Call create_payment_attempt RPC (verifies ownership, booking state,
 *      hold not expired, no existing success; reads immutable cost snapshot;
 *      returns attempt_id + reference + amount + student_email).
 *   3. Call Paystack initializeTransaction with the authoritative amount.
 *   4. Update the payment_attempt with the authorization_url (service-role).
 *   5. Return only the authorization_url + reference to the frontend.
 *
 * The amount sent to Paystack is EXACTLY booking_cost_breakdowns.total_kobo.
 * No client-supplied amount is accepted.
 *
 * Idempotency: if a pending attempt already exists for this booking, the
 * RPC returns it (and we re-initialize Paystack with the same reference).
 *
 * GET flow:
 *   - Returns the payment status + reference (no provider metadata).
 *   - Only the owning student can access this.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { initializeTransaction } from "@/lib/paystack/server";
import { getPaymentCallbackUrl } from "@/lib/paystack/callback-url";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

/** POST /api/v1/student/bookings/[id]/payment */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid booking id");

    const { profileId } = await requirePermission("student.bookings.create");
    const rl = await enforceRateLimit(`${profileId}:student:payment:init`, "mutation");
    if (rl) return rl;

    const supabase = await createTypedClient();

    // 1. Create the payment attempt (RPC verifies ownership + booking state +
    //    reads the immutable cost snapshot).
    const { data: attemptData, error: attemptErr } = await supabase.rpc("create_payment_attempt", {
      p_booking_id: parsed.data,
    });

    if (attemptErr) {
      const msg = attemptErr.message || "";
      if (/not authenticated/i.test(msg)) return fail("unauthenticated", "Authentication required");
      if (/account not active/i.test(msg)) return fail("account_suspended", "Account not active");
      if (/missing permission/i.test(msg)) return fail("missing_permission", msg);
      if (/booking not found/i.test(msg)) return fail("not_found", "Booking not found");
      if (/not your booking/i.test(msg)) return fail("not_found", "Resource not available");
      if (/not in a payable state/i.test(msg)) return fail("conflict", "Booking is not in a payable state");
      if (/hold has expired/i.test(msg)) return fail("conflict", "Booking hold has expired");
      if (/already been paid/i.test(msg)) return fail("conflict", "Booking has already been paid");
      if (/cost snapshot not found/i.test(msg)) return fail("conflict", "Cost snapshot missing");
      return fail("internal_error", "Payment attempt creation failed");
    }

    // The RPC returns an array of rows (PostgREST convention).
    const row = Array.isArray(attemptData) ? attemptData[0] : attemptData;
    if (!row) return fail("internal_error", "Payment attempt returned no data");

    const attemptId: string = row.attempt_id;
    const reference: string = row.reference;
    const amountKobo: number = Number(row.amount_kobo);
    let studentEmail: string = row.student_email;

    // Fallback: if the RPC didn't return an email, fetch it directly.
    if (!studentEmail) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("email")
        .eq("id", profileId)
        .maybeSingle();
      studentEmail = profile?.email ?? "";
    }
    if (!studentEmail) {
      return fail("internal_error", "Student email not found — cannot initialize Paystack payment");
    }

    const svc = serviceClient();
    const { data: existingAttempt, error: existingAttemptError } = await svc
      .from("payment_attempts")
      .select("status, paystack_authorization_url")
      .eq("id", attemptId)
      .maybeSingle();
    if (existingAttemptError || !existingAttempt) {
      return fail("internal_error", "Could not inspect the existing payment attempt");
    }

    const checkBookingPayable = async () => {
      const { data: currentBooking, error: bookingError } = await svc
        .from("bookings")
        .select("status, hold_expires_at")
        .eq("id", parsed.data)
        .maybeSingle();
      if (bookingError || !currentBooking) return { ok: false, reason: "booking_unavailable" as const };
      const holdExpiry = currentBooking.hold_expires_at
        ? Date.parse(currentBooking.hold_expires_at)
        : Number.NaN;
      const holdExpired = !Number.isFinite(holdExpiry) || holdExpiry <= Date.now();
      const payable = ["pending_payment", "payment_processing"].includes(currentBooking.status);
      return { ok: payable && !holdExpired, reason: "not_payable" as const };
    };

    const initialBookingCheck = await checkBookingPayable();
    if (!initialBookingCheck.ok) {
      await svc.rpc("record_payment_failure", {
        p_attempt_id: attemptId,
        p_failure_reason: "Booking was no longer payable before checkout was returned",
      });
      return fail("conflict", "This booking is cancelled, expired or no longer payable. No checkout link was returned.");
    }

    // A repeated click after a successful initialization must reuse the
    // saved checkout URL, not create another provider transaction.
    if (existingAttempt.status === "pending" && existingAttempt.paystack_authorization_url) {
      return ok({
        authorization_url: existingAttempt.paystack_authorization_url,
        reference,
        amount_kobo: amountKobo,
        currency: "NGN",
        payment_attempt_id: attemptId,
      });
    }
    if (existingAttempt.status === "processing") {
      return fail("conflict", "This payment is already processing. Do not start another checkout.");
    }

    // 2. Initialize the Paystack transaction.
    const initResult = await initializeTransaction({
      email: studentEmail,
      amountKobo,
      reference,
      callbackUrl: getPaymentCallbackUrl(request.url, parsed.data),
      metadata: {
        booking_id: parsed.data,
        payment_attempt_id: attemptId,
        student_id: profileId,
      },
    });

    if (initResult.success) {
      // Cancellation/expiry may have won while the external provider request
      // was in flight. Re-check immediately before exposing the checkout URL.
      const finalBookingCheck = await checkBookingPayable();
      if (!finalBookingCheck.ok) {
        await svc.rpc("record_payment_failure", {
          p_attempt_id: attemptId,
          p_failure_reason: "Booking stopped being payable during checkout initialization",
        });
        return fail("conflict", "The booking changed while checkout was starting. No checkout link was returned.");
      }
    }

    if (!initResult.success) {
      // A transport timeout or malformed success response is ambiguous: the
      // provider may have created the transaction even though this server did
      // not receive a usable authorization URL. Keep the attempt initialized
      // so the next request reuses the same reference instead of creating a
      // second potentially chargeable transaction.
      if (initResult.outcomeUnknown) {
        console.error("[payment] Paystack initialization outcome is unknown", {
          attemptId,
          reference,
        });
        return fail(
          "internal_error",
          "We could not confirm whether checkout started. Retry this same payment; do not create another booking.",
          { status: 503, details: { payment_attempt_id: attemptId, reference, retryable: true } },
        );
      }

      // Only a definitive provider rejection is safe to mark failed.
      const { error: recordFailureError } = await svc.rpc("record_payment_failure", {
        p_attempt_id: attemptId,
        p_failure_reason: initResult.error || "Paystack initialization failed",
      });
      if (recordFailureError) {
        console.error("[payment] Failed to persist Paystack initialization failure", {
          code: recordFailureError.code,
          attemptId,
        });
        return fail("internal_error", "Payment initialization failed and its status could not be saved");
      }
      return fail("internal_error", "Paystack payment initialization failed");
    }

    // 3. Update the attempt with the authorization URL + status='pending'.
    const { data: updatedAttempt, error: attemptUpdateError } = await svc
      .from("payment_attempts")
      .update({
        status: "pending",
        paystack_authorization_url: initResult.authorizationUrl,
        paystack_access_code: undefined,
        updated_at: new Date().toISOString(),
      })
      .eq("id", attemptId)
      .select("id")
      .maybeSingle();

    if (attemptUpdateError || !updatedAttempt) {
      // The provider may have initialized the transaction, but the local
      // attempt must be persisted before the client is sent to checkout.
      // A retry reuses the same idempotent attempt/reference.
      return fail("internal_error", "Could not persist payment initialization; please retry");
    }

    // 4. Audit the initialization.
    await svc.from("audit_logs").insert({
      action: "payment.initialized",
      actor_user_id: profileId,
      resource_type: "payment_attempt",
      resource_id: attemptId,
      severity: "info",
      new_value: { reference, amount_kobo: amountKobo, booking_id: parsed.data },
    });

    // 5. Return only what the frontend needs.
    return ok({
      authorization_url: initResult.authorizationUrl,
      reference,
      amount_kobo: amountKobo,
      currency: "NGN",
      payment_attempt_id: attemptId,
    });
  });
}

/** GET /api/v1/student/bookings/[id]/payment — retrieve payment status */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid booking id");

    const { profileId } = await requirePermission("student.bookings.read_own");
    const rl = await enforceRateLimit(`${profileId}:student:payment:status`, "read");
    if (rl) return rl;

    const supabase = await createTypedClient();
    // RLS and the explicit student filter both scope this history to the caller.
    const { data, error } = await supabase
      .from("payment_attempts")
      .select("id, reference, status, amount_kobo, currency, reconciliation_status, created_at, updated_at")
      .eq("booking_id", parsed.data)
      .eq("student_id", profileId)
      .order("created_at", { ascending: false });

    if (error) return fail("internal_error", "Lookup failed");

    // Return every attempt. A booking may have several failed/abandoned
    // attempts before one succeeds; the UI needs the full, safe history.
    return ok({
      attempts: (data ?? []).map((row) => ({
        payment_attempt_id: row.id,
        reference: row.reference,
        status: row.status,
        amount_kobo: row.amount_kobo,
        currency: row.currency,
        reconciliation_status: row.reconciliation_status,
        created_at: row.created_at,
        updated_at: row.updated_at,
      })),
    });
  });
}
