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
import { serviceClientUntyped } from "@/lib/api/service-client";
import { initializeTransaction } from "@/lib/paystack/server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

const CALLBACK_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

/** POST /api/v1/student/bookings/[id]/payment */
export async function POST(
  _request: Request,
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

    // M-A5 (Batch 3.1): application-owned idempotency safeguard.
    // ---------------------------------------------------------------------------
    // create_payment_attempt is idempotent: on retry it returns the SAME
    // attempt_id + reference (it does not create a new attempt). But the RPC
    // does NOT return the authorization_url, so without this check the route
    // would re-call Paystack initializeTransaction on every retry — relying
    // solely on Paystack's reference-idempotency to avoid a duplicate provider
    // transaction.
    //
    // That is unsafe in two cases this guard closes:
    //   (a) A prior call's post-init stamp SUCCEEDED but the client never
    //       received the response (network drop). The attempt already has a
    //       valid paystack_authorization_url; re-calling Paystack is wasteful
    //       and could, if Paystack's idempotency ever lapsed, create a second
    //       transaction for the same reference.
    //   (b) A prior call's stamp FAILED (Batch 3 returns 500). The attempt is
    //       still status='initialized' with NO authorization_url — so the
    //       guard falls through and we re-initialize Paystack with the same
    //       reference (safe: Paystack treats the reference as idempotent and
    //       returns the original transaction). We then stamp + audit.
    //
    // This is a scoped RLS read (payment_attempts_select_own:
    // student_id = self_profile_id()) via the typed client carrying the
    // student's session — no service-role bypass, no broad read. If the
    // attempt already has a valid authorization_url we return it directly
    // without contacting Paystack, preserving the exact response contract.
    // (The RPC does not return status, so we read it here alongside the URL.)
    const { data: existingAttempt, error: readErr } = await supabase
      .from("payment_attempts")
      .select("paystack_authorization_url, status")
      .eq("id", attemptId)
      .maybeSingle();
    if (readErr) {
      console.error("[student/bookings/[id]/payment] existing-attempt read failed", { code: readErr.code, message: readErr.message, attemptId, profileId });
      return fail("internal_error", "Lookup failed");
    }
    if (existingAttempt?.paystack_authorization_url) {
      // The attempt was already initialized + stamped in a prior call.
      // Return the existing authorization URL without re-calling Paystack.
      return ok({
        authorization_url: existingAttempt.paystack_authorization_url,
        reference,
        amount_kobo: amountKobo,
        currency: "NGN",
        payment_attempt_id: attemptId,
      });
    }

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

    // 2. Initialize the Paystack transaction.
    const initResult = await initializeTransaction({
      email: studentEmail,
      amountKobo,
      reference,
      callbackUrl: `${CALLBACK_URL}/bookings/${parsed.data}/payment/callback`,
      metadata: {
        booking_id: parsed.data,
        payment_attempt_id: attemptId,
        student_id: profileId,
      },
    });

    if (!initResult.success) {
      // Record the failure via service-role.
      // M-A5: check the record_payment_failure RPC result so a failed
      // failure-recording write is observable. The Paystack init already
      // failed, so there is no live transaction to reconcile; we log
      // server-side and still return the failure to the caller (the student
      // cannot proceed regardless). No raw RPC message is leaked.
      const svc = serviceClientUntyped();
      const { error: rfErr } = await svc.rpc("record_payment_failure", {
        p_attempt_id: attemptId,
        p_failure_reason: initResult.error || "Paystack initialization failed",
      });
      if (rfErr) {
        console.error("[student/bookings/[id]/payment] record_payment_failure RPC failed", { code: rfErr.code, message: rfErr.message, attemptId, profileId });
      }
      return fail("internal_error", initResult.error || "Paystack initialization failed");
    }

    // 3. Update the attempt with the authorization URL + status='pending'.
    // M-A5: this stamp is required bookkeeping — without it the GET status
    // endpoint returns stale data and the authorization_url is not persisted.
    // The Paystack transaction is already live (the URL was issued), so we do
    // NOT repeat the (non-idempotent) Paystack init. If the stamp fails we
    // surface it loudly with a stable code; the student should retry payment
    // init, which re-uses the existing pending attempt + reference.
    const svc = serviceClientUntyped();
    const { error: stampErr } = await svc.from("payment_attempts")
      .update({
        status: "pending",
        paystack_authorization_url: initResult.authorizationUrl,
        paystack_access_code: undefined,
        updated_at: new Date().toISOString(),
      })
      .eq("id", attemptId);
    if (stampErr) {
      console.error("[student/bookings/[id]/payment] attempt stamp failed", { code: stampErr.code, message: stampErr.message, attemptId, profileId });
      return fail("internal_error", "Payment initialized but the attempt could not be updated; please retry payment");
    }

    // 4. Audit the initialization.
    // M-A5: the audit trail is a required outcome (GAP-F3 principle). The
    // attempt IS now stamped; we do NOT repeat the stamp. Surface an audit
    // failure loudly so the missing trail is observable. No raw message leaked.
    const { error: auditErr } = await svc.from("audit_logs").insert({
      action: "payment.initialized",
      actor_user_id: profileId,
      resource_type: "payment_attempt",
      resource_id: attemptId,
      severity: "info",
      new_value: { reference, amount_kobo: amountKobo, booking_id: parsed.data },
    });
    if (auditErr) {
      console.error("[student/bookings/[id]/payment] audit insert failed", { code: auditErr.code, message: auditErr.message, attemptId, profileId });
      return fail("internal_error", "Payment initialized and attempt updated but the audit event could not be recorded; the initialization has not been reported as audited");
    }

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
    // RLS: student sees only own payment_attempts.
    const { data, error } = await supabase
      .from("payment_attempts")
      .select("id, reference, status, amount_kobo, currency, reconciliation_status, created_at, updated_at")
      .eq("booking_id", parsed.data)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) return fail("internal_error", "Lookup failed");
    if (!data) return fail("not_found", "No payment attempt found");

    // Return only safe fields — no provider_response, no authorization_url
    // (the authorization_url is only valid for a short window after init).
    return ok({
      payment_attempt_id: data.id,
      reference: data.reference,
      status: data.status,
      amount_kobo: data.amount_kobo,
      currency: data.currency,
      reconciliation_status: data.reconciliation_status,
      created_at: data.created_at,
      updated_at: data.updated_at,
    });
  });
}
