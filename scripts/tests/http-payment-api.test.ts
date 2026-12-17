/**
 * Phase 7 — Payment integration HTTP tests.
 * ===========================================================================
 * Tests the payment initialization endpoint, webhook signature verification,
 * payment lifecycle, access control, and idempotency.
 *
 * Since the TEST environment uses a placeholder Paystack secret key, real
 * Paystack API calls will fail. The tests verify:
 *   - Payment attempt creation (RPC-level, doesn't call Paystack).
 *   - Failure handling when Paystack init fails.
 *   - Webhook signature verification (using a known test secret).
 *   - Webhook idempotency (duplicate delivery → single processing).
 *   - Amount verification (mismatch → reconciliation exception).
 *   - Access control (only owning student can init/get payment).
 *   - Anonymous access blocked.
 *   - Late payment handling (expired hold → payment recorded, booking NOT confirmed).
 *
 * For real Paystack TEST transaction tests, set PAYSTACK_SECRET_KEY to a
 * valid sk_test_* key in .env.local and re-run.
 */
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { createHmac } from "node:crypto";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const SVC = process.env.SUPABASE_SECRET_KEY!;
const BASE = "http://localhost:3001";
const PAYSTACK_SECRET = process.env.PAYSTACK_SECRET_KEY || "sk_test_placeholder";

const admin = createClient(URL, SVC, { auth: { persistSession: false } });

let P = 0, F = 0;
function check(label: string, cond: boolean, detail = "") {
  if (cond) { P++; console.log(`  PASS  ${label}`); }
  else { F++; console.log(`  FAIL  ${label}  ${detail}`); }
}

async function signIn(email: string, pw: string): Promise<string> {
  const jar = new Map<string, string>();
  const s = createServerClient(URL, ANON, {
    cookies: {
      getAll: () => Array.from(jar.entries()).map(([n, v]) => ({ name: n, value: v })),
      setAll: (ts) => ts.forEach(({ name, value }) => jar.set(name, value)),
    },
  });
  const { error } = await s.auth.signInWithPassword({ email, password: pw });
  if (error) throw new Error(`signin ${email}: ${error.message}`);
  return Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join("; ");
}

/** Send a raw-string webhook request (for signature verification tests). */
async function webhookReq(rawBody: string, signature: string) {
  const r = await fetch(`${BASE}/api/webhooks/paystack`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-paystack-signature": signature,
    },
    body: rawBody,
  });
  let j: unknown = null;
  try { j = JSON.parse(await r.text()); } catch {}
  return { status: r.status, json: j };
}

async function req(method: string, path: string, cookie: string | null, body?: unknown, headers?: Record<string, string>) {
  const h: Record<string, string> = {};
  if (cookie) h["cookie"] = cookie;
  if (body) h["content-type"] = "application/json";
  if (headers) Object.assign(h, headers);
  const r = await fetch(`${BASE}${path}`, {
    method, headers: h, body: body ? JSON.stringify(body) : undefined,
  });
  let j: unknown = null;
  try { j = JSON.parse(await r.text()); } catch {}
  return { status: r.status, json: j };
}

async function provisionUser(suffix: string, roleName: string) {
  const ts = Date.now();
  const email = `${suffix}_${ts}@test.netlodge`;
  const { data, error } = await admin.auth.admin.createUser({
    email, password: "Test1234!", email_confirm: true,
  });
  if (error) throw new Error(`createUser ${suffix}: ${error.message}`);
  const userId = data.user.id;
  let profileId: string | null = null;
  for (let i = 0; i < 20; i++) {
    const { data: p } = await admin.from("profiles").select("id").eq("auth_user_id", userId).maybeSingle();
    if (p) { profileId = p.id; break; }
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!profileId) throw new Error(`profile not provisioned for ${suffix}`);
  await admin.from("profiles").update({ account_status: "active" }).eq("id", profileId);
  const { data: r } = await admin.from("roles").select("id").eq("name", roleName).single();
  if (!r) throw new Error(`role ${roleName} not found`);
  await admin.from("user_roles").insert({
    user_id: profileId, role_id: r.id, status: "active", assigned_by: profileId,
  });
  if (roleName === "landlord") {
    await admin.from("landlord_profiles").upsert({ user_id: profileId, verification_status: "approved", verified_at: "2026-01-01T00:00:00Z" });
  }
  if (roleName === "student") {
    const { error: studentProfileError } = await admin.from("student_profiles").update({
      verification_status: "approved",
      verified_at: "2026-01-01T00:00:00Z",
    }).eq("user_id", profileId);
    if (studentProfileError) throw new Error(`student KYC fixture failed: ${studentProfileError.message}`);
    const { data: isStudentVerified, error: verificationCheckError } = await (admin as any).rpc("is_verified", {
      p_user: profileId,
      p_type: "student",
    });
    if (verificationCheckError || isStudentVerified !== true) {
      throw new Error(`student KYC fixture is not approved: ${verificationCheckError?.message ?? String(isStudentVerified)}`);
    }
  }
  return { email, password: "Test1234!", profileId, userId };
}

/** Sign a webhook payload with the test secret. */
function signPayload(rawBody: string, secret: string): string {
  return createHmac("sha512", secret).update(rawBody).digest("hex");
}

async function main() {
  console.log("=== Phase 7 Payment Integration HTTP Tests ===\n");

  // Seed reference data (idempotent).
  if (process.env.NETLODGE_SKIP_TEST_SEED !== "true") {
    const { execSync } = await import("node:child_process");
    execSync("python3 scripts/db/seed_public_discovery.py", { stdio: "inherit", env: { ...process.env } });
  }

  // Get seed landlord + property + unit.
  const { data: seedLandlord } = await admin.from("profiles")
    .select("id, email").eq("email", "seed_landlord_phase57@test.netlodge").maybeSingle();
  const { data: seedProps } = await admin.from("properties")
    .select("id, slug").eq("status", "published");
  let property: any = null;
  let unit: any = null;
  for (const candidate of seedProps ?? []) {
    const { data: availableUnits } = await admin.from("units")
      .select("id, property_id, rent_kobo, caution_fee_kobo, legal_fee_kobo, status")
      .eq("property_id", candidate.id).eq("status", "available").limit(1);
    if (availableUnits?.[0]) {
      property = candidate;
      unit = availableUnits[0];
      break;
    }
  }
  if (!property || !unit) throw new Error("No published property with an available unit exists in TEST.");

  // Provision a fresh student.
  const student = await provisionUser("stu_pay_p7", "student");
  const cStu = await signIn(student.email, student.password);

  // Create a booking for the student (via the booking API, not direct insert,
  // to exercise the full create_booking RPC).
  const rBooking = await req("POST", "/api/v1/student/bookings", cStu, {
    unit_id: unit.id, property_id: property.id,
    check_in: "2027-06-01", check_out: "2028-05-31", rental_period: "annual",
  });
  check("student creates booking for payment test → 200", rBooking.status === 200, `got ${rBooking.status}`);
  const bookingId = (rBooking.json as { data?: { booking_id: string } }).data?.booking_id;
  if (!bookingId) { console.log("FATAL: no booking_id"); process.exit(1); }

  // =========================================================================
  console.log("\n=== A. Payment initialization ===");
  // Unauthenticated
  const rUnauth = await req("POST", `/api/v1/student/bookings/${bookingId}/payment`, null);
  check("unauthenticated POST payment → 401", rUnauth.status === 401, `got ${rUnauth.status}`);

  // Wrong student
  const student2 = await provisionUser("stu_pay_p7_b", "student");
  const cStu2 = await signIn(student2.email, student2.password);
  const rWrongStu = await req("POST", `/api/v1/student/bookings/${bookingId}/payment`, cStu2);
  check("other student POST payment → 404 (not your booking)", rWrongStu.status === 404, `got ${rWrongStu.status}`);

  // Invalid booking ID
  const rBadId = await req("POST", "/api/v1/student/bookings/00000000-0000-1000-8000-000000000000/payment", cStu);
  check("invalid booking ID POST payment → 404", rBadId.status === 404, `got ${rBadId.status}`);

  // Valid initialization — the Paystack init will fail (placeholder key),
  // but the payment_attempt row is created first by the RPC. The route
  // should return an internal_error (Paystack init failed) but the attempt
  // should exist in the DB.
  const rInit = await req("POST", `/api/v1/student/bookings/${bookingId}/payment`, cStu);
  check("valid POST payment → 200 or 500 (Paystack init fails with placeholder key)", rInit.status === 200 || rInit.status === 500, `got ${rInit.status}`);

  // Verify the payment_attempt was created with the correct amount from the cost snapshot.
  const { data: attempt } = await admin.from("payment_attempts")
    .select("id, reference, amount_kobo, status, booking_id")
    .eq("booking_id", bookingId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  check("payment_attempt row exists", !!attempt, "no attempt row");
  if (attempt) {
    // Verify amount matches cost snapshot
    const { data: cost } = await admin.from("booking_cost_breakdowns")
      .select("total_kobo").eq("booking_id", bookingId).maybeSingle();
    check("payment_attempt.amount_kobo = cost.total_kobo (immutable snapshot)", Number(attempt.amount_kobo) === Number(cost?.total_kobo), `got ${attempt.amount_kobo} vs ${cost?.total_kobo}`);
    check("payment_attempt.reference starts with NL-PAY-", attempt.reference.startsWith("NL-PAY-"), `got ${attempt.reference}`);
  }

  // Idempotency: re-calling POST payment on a FAILED attempt creates a NEW
  // attempt (correct behavior — failed attempts allow retries). The RPC only
  // returns the existing attempt if it's still 'initialized'/'pending'/'processing'.
  // Since the first init failed (Paystack placeholder key → record_payment_failure
  // → status='failed'), the second call correctly creates a new attempt.
  const rInit2 = await req("POST", `/api/v1/student/bookings/${bookingId}/payment`, cStu);
  const { data: attempt2 } = await admin.from("payment_attempts")
    .select("id, status").eq("booking_id", bookingId).order("created_at", { ascending: false }).limit(1).maybeSingle();
  check("re-init after failed attempt creates new attempt (correct retry behavior)", !!attempt2, `attempt2=${attempt2?.id}`);
  // Verify no duplicate SUCCESSFUL payments exist.
  const { count: successCount } = await admin.from("payment_attempts")
    .select("id", { count: "exact", head: true })
    .eq("booking_id", bookingId).eq("status", "success");
  check("no duplicate successful payments", (successCount ?? 0) === 0, `got ${successCount} successes`);

  // =========================================================================
  console.log("\n=== B. Payment status retrieval ===");
  const rStatus = await req("GET", `/api/v1/student/bookings/${bookingId}/payment`, cStu);
  check("student GET payment status → 200", rStatus.status === 200, `got ${rStatus.status}`);
  const statusData = (rStatus.json as { data?: { reference: string; status: string; amount_kobo: number } }).data;
  check("payment status has reference", !!statusData?.reference);
  check("payment status has amount_kobo", typeof statusData?.amount_kobo === "number");
  check("payment status does NOT expose provider_response", !JSON.stringify(statusData).includes("provider_response"));

  // Other student cannot GET payment status
  const rOtherStatus = await req("GET", `/api/v1/student/bookings/${bookingId}/payment`, cStu2);
  check("other student GET payment status → 404", rOtherStatus.status === 404, `got ${rOtherStatus.status}`);

  // =========================================================================
  console.log("\n=== C. Webhook signature verification ===");
  // Valid signature — send the raw string body directly.
  const validPayloadObj = {
    event: "charge.success",
    data: { reference: attempt?.reference || "test-ref", amount: attempt?.amount_kobo || 0, currency: "NGN", status: "success" },
  };
  const validPayload = JSON.stringify(validPayloadObj);
  const validSig = signPayload(validPayload, PAYSTACK_SECRET);
  const rValidWh = await webhookReq(validPayload, validSig);
  check("valid signature with placeholder provider credentials remains retryable → 500", rValidWh.status === 500, `got ${rValidWh.status}`);

  // Invalid signature
  const rInvalidSig = await webhookReq(validPayload, "deadbeef".repeat(16));
  check("invalid signature webhook is rejected → 401", rInvalidSig.status === 401, `got ${rInvalidSig.status}`);

  // Missing signature — use fetch directly (no x-paystack-signature header)
  const rNoSig = await fetch(`${BASE}/api/webhooks/paystack`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: validPayload,
  });
  check("missing signature webhook is rejected → 401", rNoSig.status === 401, `got ${rNoSig.status}`);

  // Tampered payload (signature doesn't match the tampered body)
  const tamperedPayload = JSON.stringify({
    event: "charge.success",
    data: { reference: attempt?.reference, amount: 1, currency: "NGN", status: "success" },
  });
  const rTampered = await webhookReq(tamperedPayload, validSig);
  check("tampered payload is rejected → 401", rTampered.status === 401, `got ${rTampered.status}`);

  // =========================================================================
  console.log("\n=== D. Webhook idempotency ===");
  // Send the same valid webhook twice.
  const rDup1 = await webhookReq(validPayload, validSig);
  const rDup2 = await webhookReq(validPayload, validSig);
  check("retry while provider verification is unresolved → 503", rDup1.status === 503, `got ${rDup1.status}`);
  check("second retry remains safely unprocessed → 503", rDup2.status === 503, `got ${rDup2.status}`);
  // Verify only ONE webhook_events row exists for this (event_type, reference).
  const { data: whRows } = await admin.from("webhook_events")
    .select("id, processing_result, reference").eq("event_type", "charge.success").eq("reference", attempt?.reference);
  check("exactly one webhook_event row for (event_type, reference)", (whRows ?? []).length === 1, `got ${(whRows ?? []).length} rows for ref=${attempt?.reference}`);

  // =========================================================================
  console.log("\n=== E. Anonymous access blocked (preflight verification) ===");
  // anon cannot read payment_attempts — the Supabase JS client returns
  // { data: null, error: ... } on API errors rather than throwing.
  const anonClient = createClient(URL, ANON);
  const { error: anonPayErr } = await anonClient.from("payment_attempts").select("*").limit(1);
  check("anon CANNOT read payment_attempts", !!anonPayErr, `error=${anonPayErr?.message ?? "none (BAD)"}`);
  const { error: anonBookErr } = await anonClient.from("bookings").select("*").limit(1);
  check("anon CANNOT read bookings", !!anonBookErr, `error=${anonBookErr?.message ?? "none (BAD)"}`);

  // =========================================================================
  console.log("\n=== F. Already-paid booking rejection ===");
  // Simulate a successful payment by directly updating the attempt via service-role,
  // then try to init another payment.
  if (attempt) {
    await admin.from("payment_attempts").update({ status: "success" }).eq("id", attempt.id);
    const rInitAfterSuccess = await req("POST", `/api/v1/student/bookings/${bookingId}/payment`, cStu);
    check("POST payment on already-paid booking → 409", rInitAfterSuccess.status === 409, `got ${rInitAfterSuccess.status}`);
  }

  // Refresh the test session after provider/webhook calls so later lifecycle
  // requests do not depend on a cookie jar that cannot absorb server refreshes.
  const cStuLifecycle = await signIn(student.email, student.password);

  // =========================================================================
  console.log("\n=== G. Expired hold rejection ===");
  // Create a new booking, then expire its hold, then try to init payment.
  const rBooking2 = await req("POST", "/api/v1/student/bookings", cStuLifecycle, {
    unit_id: unit.id, property_id: property.id,
    check_in: "2028-06-01", check_out: "2029-05-31", rental_period: "annual",
  });
  const booking2Id = (rBooking2.json as { data?: { booking_id: string } }).data?.booking_id;
  if (booking2Id) {
    // Backdate both fields while preserving the database invariant
    // hold_expires_at > created_at. Setting only hold_expires_at to 2020
    // violates bookings_hold_expires_after_created_check, so the fixture
    // update would fail and the endpoint would reach the placeholder provider.
    const { error: expireFixtureError } = await admin.from("bookings").update({
      created_at: "2019-01-01T00:00:00Z",
      hold_expires_at: "2020-01-01T00:00:00Z",
    }).eq("id", booking2Id);
    check("expired-hold fixture persists with creation before expiry", !expireFixtureError,
      expireFixtureError?.message ?? "");
    if (!expireFixtureError) {
      const rExpiredInit = await req("POST", `/api/v1/student/bookings/${booking2Id}/payment`, cStuLifecycle);
      check("POST payment on expired-hold booking → 409", rExpiredInit.status === 409, `got ${rExpiredInit.status}`);
    }
  }

  // =========================================================================
  console.log("\n=== H. Concurrent payment retry idempotency ===");
  const rRetryBooking = await req("POST", "/api/v1/student/bookings", cStuLifecycle, {
    unit_id: unit.id, property_id: property.id,
    check_in: "2031-06-01", check_out: "2032-05-31", rental_period: "annual",
  });
  const retryBookingId = (rRetryBooking.json as { data?: { booking_id?: string } }).data?.booking_id;
  if (retryBookingId) {
    const { data: retryCost } = await admin.from("booking_cost_breakdowns")
      .select("total_kobo").eq("booking_id", retryBookingId).single();
    const { data: failedAttempt, error: failedAttemptError } = await admin.from("payment_attempts").insert({
      booking_id: retryBookingId, student_id: student.profileId,
      reference: `NL-PAY-FAILED-${Date.now()}`,
      amount_kobo: Number(retryCost?.total_kobo ?? 0), currency: "NGN",
      status: "failed", reconciliation_status: "ok", failure_reason: "Regression fixture",
    }).select("id").single();
    check("failed retry fixture inserted", !!failedAttempt && !failedAttemptError, failedAttemptError?.message ?? "");
    if (failedAttempt) {
      const retryPreflight = await req("POST", `/api/v1/student/payments/${failedAttempt.id}/retry`, cStuLifecycle, {});
      check("failed payment retry preflight is permitted", retryPreflight.status === 200, `got ${retryPreflight.status}`);

      const rpcClient = createClient(URL, ANON, { auth: { persistSession: false } });
      const { error: rpcSignInError } = await rpcClient.auth.signInWithPassword({ email: student.email, password: student.password });
      const [retryRpcA, retryRpcB] = await Promise.all([
        rpcClient.rpc("create_payment_attempt", { p_booking_id: retryBookingId }),
        rpcClient.rpc("create_payment_attempt", { p_booking_id: retryBookingId }),
      ]);
      const retryRows = [retryRpcA, retryRpcB].map(result => {
        const rows = Array.isArray(result.data) ? result.data : result.data ? [result.data] : [];
        return rows[0]?.attempt_id;
      });
      const { count: activeRetryCount } = await admin.from("payment_attempts")
        .select("id", { count: "exact", head: true })
        .eq("booking_id", retryBookingId).in("status", ["initialized", "pending", "processing"]);
      check("concurrent payment retry RPCs both succeed", !rpcSignInError && !retryRpcA.error && !retryRpcB.error,
        JSON.stringify({ signIn: rpcSignInError?.message, a: retryRpcA.error?.message, b: retryRpcB.error?.message }));
      check("concurrent payment retries return the same attempt", !!retryRows[0] && retryRows[0] === retryRows[1], JSON.stringify(retryRows));
      check("concurrent payment retries leave one active attempt", activeRetryCount === 1, `got ${activeRetryCount}`);
      await rpcClient.auth.signOut();
    }
  } else {
    check("retry fixture booking created", false, `status=${rRetryBooking.status}`);
  }

  // =========================================================================
  console.log("\n=== H. Cancellation/payment settlement race ===");
  const cStuRace = await signIn(student.email, student.password);
  const rRaceBooking = await req("POST", "/api/v1/student/bookings", cStuRace, {
    unit_id: unit.id, property_id: property.id,
    check_in: "2029-06-01", check_out: "2030-05-31", rental_period: "annual",
  });
  const raceBookingId = (rRaceBooking.json as { data?: { booking_id?: string } }).data?.booking_id;
  check("race fixture booking created", rRaceBooking.status === 200 && !!raceBookingId, `status=${rRaceBooking.status}, body=${JSON.stringify(rRaceBooking.json)}`);
  if (raceBookingId) {
    const { data: raceCost } = await admin.from("booking_cost_breakdowns")
      .select("total_kobo").eq("booking_id", raceBookingId).single();
    const raceReference = `NL-PAY-RACE-${Date.now()}`;
    const { data: raceAttempt, error: raceAttemptError } = await admin.from("payment_attempts").insert({
      booking_id: raceBookingId,
      student_id: student.profileId,
      reference: raceReference,
      amount_kobo: Number(raceCost?.total_kobo ?? 0),
      currency: "NGN",
      status: "initialized",
      reconciliation_status: "ok",
    }).select("id").single();
    check("race payment attempt inserted", !!raceAttempt && !raceAttemptError, raceAttemptError?.message ?? "");
    if (raceAttempt && raceCost) {
      const webhookSettlement = async () => {
        const claim = await admin.rpc("claim_paystack_webhook", {
          p_event_type: "charge.success",
          p_reference: raceReference,
          p_raw_payload: {
            event: "charge.success",
            data: { reference: raceReference, amount: Number(raceCost.total_kobo), currency: "NGN", status: "success" },
          },
        });
        const claimRow = Array.isArray(claim.data) ? claim.data[0] : claim.data;
        if (claim.error || !claimRow?.claimed) {
          return { error: claim.error ?? new Error("webhook claim was not acquired"), claimed: false, settlement: null };
        }
        const settlement = await admin.rpc("process_verified_payment", {
          p_attempt_id: raceAttempt.id,
          p_provider_data: {
            reference: raceReference,
            amount: Number(raceCost.total_kobo),
            requested_amount: Number(raceCost.total_kobo),
            currency: "NGN",
            status: "success",
          },
        });
        if (!settlement.error) {
          await admin.from("webhook_events").update({
            processing_result: "processed",
            processed_at: new Date().toISOString(),
            last_processing_error: null,
          }).eq("id", claimRow.event_id);
        }
        return { error: settlement.error, claimed: true, settlement: settlement.data };
      };
      const [raceCancel, raceWebhook] = await Promise.all([
        req("POST", `/api/v1/student/bookings/${raceBookingId}/cancel`, cStuLifecycle, { reason: "Concurrent webhook/cancellation regression" }),
        webhookSettlement(),
      ]);
      const [{ data: raceBookingAfter }, { data: raceAttemptAfter }] = await Promise.all([
        admin.from("bookings").select("status").eq("id", raceBookingId).single(),
        admin.from("payment_attempts").select("status,reconciliation_status").eq("id", raceAttempt.id).single(),
      ]);
      const raceConsistent =
        (raceBookingAfter?.status === "cancelled" &&
          raceAttemptAfter?.status === "success" &&
          raceAttemptAfter?.reconciliation_status === "late_payment") ||
        (raceBookingAfter?.status === "confirmed" &&
          raceAttemptAfter?.status === "success" &&
          raceAttemptAfter?.reconciliation_status === "ok" &&
          raceCancel.status !== 200);
      check("webhook claim wins exactly once during cancellation race", raceWebhook.claimed, JSON.stringify(raceWebhook));
      check("webhook/cancellation race has one consistent winner", !raceWebhook.error && raceConsistent,
        `cancel=${raceCancel.status}, webhookError=${raceWebhook.error?.message}, booking=${raceBookingAfter?.status}, payment=${JSON.stringify(raceAttemptAfter)}`);
      await admin.from("webhook_events").delete().eq("reference", raceReference);
    }
  }

  // Deterministic late-success case: cancellation commits first, then the
  // provider-verified settlement RPC records money for reconciliation only.
  const cStuLate = await signIn(student.email, student.password);
  const rLateBooking = await req("POST", "/api/v1/student/bookings", cStuLate, {
    unit_id: unit.id, property_id: property.id,
    check_in: "2030-06-01", check_out: "2031-05-31", rental_period: "annual",
  });
  const lateBookingId = (rLateBooking.json as { data?: { booking_id?: string } }).data?.booking_id;
  if (lateBookingId) {
    const { data: lateCost } = await admin.from("booking_cost_breakdowns")
      .select("total_kobo").eq("booking_id", lateBookingId).single();
    const lateReference = `NL-PAY-LATE-${Date.now()}`;
    const { data: lateAttempt, error: lateAttemptError } = await admin.from("payment_attempts").insert({
      booking_id: lateBookingId, student_id: student.profileId, reference: lateReference,
      amount_kobo: Number(lateCost?.total_kobo ?? 0), currency: "NGN",
      status: "initialized", reconciliation_status: "ok",
    }).select("id").single();
    const lateCancel = await req("POST", `/api/v1/student/bookings/${lateBookingId}/cancel`, cStuLate, { reason: "Cancelled before late payment" });
    const lateSettlement = lateAttempt && lateCost ? await admin.rpc("process_verified_payment", {
      p_attempt_id: lateAttempt.id,
      p_provider_data: {
        reference: lateReference, amount: Number(lateCost.total_kobo),
        requested_amount: Number(lateCost.total_kobo), currency: "NGN", status: "success",
      },
    }) : { error: lateAttemptError ?? new Error("late payment fixture missing") };
    const [{ data: lateBookingAfter }, { data: lateAttemptAfter }] = await Promise.all([
      admin.from("bookings").select("status").eq("id", lateBookingId).single(),
      admin.from("payment_attempts").select("status,reconciliation_status").eq("id", lateAttempt?.id ?? "").maybeSingle(),
    ]);
    check("late verified payment never resurrects cancelled booking",
      lateCancel.status === 200 && !lateSettlement.error &&
      lateBookingAfter?.status === "cancelled" &&
      lateAttemptAfter?.status === "success" &&
      lateAttemptAfter?.reconciliation_status === "late_payment",
      `cancel=${lateCancel.status}, settlementError=${lateSettlement.error?.message}, booking=${lateBookingAfter?.status}, attempt=${JSON.stringify(lateAttemptAfter)}`);
  } else {
    check("late payment fixture booking created", false, `status=${rLateBooking.status}, body=${JSON.stringify(rLateBooking.json)}`);
  }

  // A provider-verified capture with an amount mismatch must not enter the
  // normal student refund flow; Finance must reconcile it first.
  if (booking2Id) {
    const { data: mismatchCost } = await admin.from("booking_cost_breakdowns")
      .select("total_kobo").eq("booking_id", booking2Id).single();
    const mismatchReference = `NL-PAY-MISMATCH-${Date.now()}`;
    const { data: mismatchAttempt, error: mismatchInsertError } = await admin.from("payment_attempts").insert({
      booking_id: booking2Id,
      student_id: student.profileId,
      reference: mismatchReference,
      amount_kobo: Number(mismatchCost?.total_kobo ?? 0),
      currency: "NGN",
      status: "initialized",
      reconciliation_status: "ok",
    }).select("id").single();
    const mismatchSettlement = mismatchAttempt && mismatchCost ? await admin.rpc("process_verified_payment", {
      p_attempt_id: mismatchAttempt.id,
      p_provider_data: {
        reference: mismatchReference,
        amount: Number(mismatchCost.total_kobo) + 1,
        requested_amount: Number(mismatchCost.total_kobo),
        currency: "NGN",
        status: "success",
        fees: 0,
      },
    }) : { error: mismatchInsertError ?? new Error("mismatch payment fixture missing") };
    const { data: mismatchAfter } = await admin.from("payment_attempts")
      .select("status,reconciliation_status,provider_verified_at")
      .eq("id", mismatchAttempt?.id ?? "").maybeSingle();
    const refundRpcClient = createClient(URL, ANON, { auth: { persistSession: false } });
    const { error: refundRpcSignInError } = await refundRpcClient.auth.signInWithPassword({
      email: student.email, password: student.password,
    });
    const { data: rejectedRefund, error: rejectedRefundError } = await refundRpcClient.rpc("request_student_refund", {
      p_booking_id: booking2Id,
      p_payment_attempt_id: mismatchAttempt?.id,
      p_reason: "Payment amount mismatch",
      p_details: "The verified provider amount differs from the booking amount and requires finance reconciliation.",
    });
    const { count: mismatchRefundCount } = await admin.from("refunds")
      .select("id", { count: "exact", head: true })
      .eq("payment_attempt_id", mismatchAttempt?.id ?? "");
    check("unreconciled amount-mismatch capture is recorded for Finance",
      !mismatchInsertError && !mismatchSettlement.error &&
      mismatchAfter?.status === "success" && mismatchAfter.reconciliation_status === "amount_mismatch" &&
      !!mismatchAfter.provider_verified_at,
      mismatchInsertError?.message ?? mismatchSettlement.error?.message ?? JSON.stringify(mismatchAfter));
    check("student self-service refund rejects unreconciled amount-mismatch capture",
      !refundRpcSignInError && !!rejectedRefundError &&
      /reconciled provider-verified successful payment/i.test(rejectedRefundError.message) &&
      !rejectedRefund && mismatchRefundCount === 0,
      refundRpcSignInError?.message ?? rejectedRefundError?.message ?? JSON.stringify({ rejectedRefund, mismatchRefundCount }));
    await refundRpcClient.auth.signOut();
  } else {
    check("refund mismatch fixture booking created", false, "expired-hold booking was unavailable");
  }

  // Concurrent webhook claims must produce exactly one owner for a new
  // event/reference pair. The losing delivery remains retryable.
  const claimReference = `NL-WH-RACE-${Date.now()}`;
  const claimResults = await Promise.all([
    admin.rpc("claim_paystack_webhook", {
      p_event_type: "charge.success", p_reference: claimReference,
      p_raw_payload: { event: "charge.success", data: { reference: claimReference } },
    }),
    admin.rpc("claim_paystack_webhook", {
      p_event_type: "charge.success", p_reference: claimReference,
      p_raw_payload: { event: "charge.success", data: { reference: claimReference } },
    }),
  ]);
  const claimRows = claimResults.map(result => {
    const rows = Array.isArray(result.data) ? result.data : result.data ? [result.data] : [];
    return rows[0];
  });
  check("concurrent webhook deliveries produce exactly one processing claim",
    claimResults.every(result => !result.error) && claimRows.filter(row => row?.claimed === true).length === 1,
    JSON.stringify({ errors: claimResults.map(result => result.error?.message), claims: claimRows }));

  // Cleanup only records owned by these test profiles. Remove webhook links
  // and payment attempts before bookings because the payment FK is restrictive.
  const { data: ownedAttempts } = await admin.from("payment_attempts")
    .select("id").in("student_id", [student.profileId, student2.profileId]);
  const ownedAttemptIds = (ownedAttempts ?? []).map(row => row.id);
  if (ownedAttemptIds.length) {
    await admin.from("webhook_events").delete().in("payment_attempt_id", ownedAttemptIds);
    await admin.from("payment_attempts").delete().in("id", ownedAttemptIds);
  }
  await admin.from("webhook_events").delete().eq("reference", claimReference);
  await admin.from("bookings").delete().in("student_id", [student.profileId, student2.profileId]);
  for (const u of [student, student2]) {
    await admin.from("user_roles").delete().eq("user_id", u.profileId);
    await admin.from("audit_logs").delete().eq("actor_user_id", u.profileId);
    await admin.from("profiles").delete().eq("id", u.profileId);
    await admin.auth.admin.deleteUser(u.userId);
  }

  console.log(`\n==== PHASE 7 PAYMENT RESULT: ${P} passed, ${F} failed ====`);
  return F === 0;
}

main().then((ok) => process.exit(ok ? 0 : 1)).catch((e) => { console.error(e); process.exit(1); });
