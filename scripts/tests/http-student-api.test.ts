/**
 * Phase 5.1 — Student API HTTP integration tests.
 *
 * Creates test users via the Supabase Auth admin API, sets up DB fixtures via
 * the service-role client, signs each user in via the anon client, constructs
 * the @supabase/ssr session cookie (base64url), starts the Next.js dev server,
 * and exercises the Student API endpoints via real HTTP requests.
 *
 * Run: bun run scripts/tests/http-student-api.test.ts
 */
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { randomUUID } from "node:crypto";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const SERVICE_KEY = process.env.SUPABASE_SECRET_KEY!;
const API_BASE = "http://localhost:3001";

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

let PASS = 0, FAIL = 0;
function check(label: string, cond: boolean, detail = "") {
  if (cond) { PASS++; console.log(`  PASS  ${label}`); }
  else { FAIL++; console.log(`  FAIL  ${label}  ${detail}`); }
}

/** Sign in via @supabase/ssr createServerClient with an in-memory cookie jar,
 *  capturing the exact cookies the library sets (guarantees encoding match). */
async function signIn(email: string, password: string): Promise<string> {
  const jar = new Map<string, string>();
  const supabase = createServerClient(SUPABASE_URL, ANON_KEY, {
    cookies: {
      getAll: () => Array.from(jar.entries()).map(([name, value]) => ({ name, value })),
      setAll: (toSet) => toSet.forEach(({ name, value }) => jar.set(name, value)),
    },
  });
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`sign in failed for ${email}: ${error.message}`);
  return Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join("; ");
}

async function req(method: string, path: string, cookie: string | null, body?: unknown) {
  const headers: Record<string, string> = {};
  if (cookie) headers["cookie"] = cookie;
  if (body) { headers["content-type"] = "application/json"; }
  const r = await fetch(`${API_BASE}${path}`, {
    method, headers, body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json: unknown = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
}

async function main() {
  console.log("=== Phase 5.1 Student API HTTP integration tests ===\n");

  // 1. Create test users via admin API
  const ts = Date.now();
  const users = [
    { email: `studA_${ts}@test.netlodge`, password: "Test1234!", role: "student", name: "StudentA" },
    { email: `studB_${ts}@test.netlodge`, password: "Test1234!", role: "student", name: "StudentB" },
    { email: `multi_${ts}@test.netlodge`, password: "Test1234!", role: "student+landlord", name: "MultiRole" },
    { email: `susp_${ts}@test.netlodge`, password: "Test1234!", role: "student(suspended)", name: "Suspended" },
  ];
  const created: { name: string; email: string; id: string; password: string }[] = [];
  for (const u of users) {
    const { data, error } = await admin.auth.admin.createUser({
      email: u.email, password: u.password, email_confirm: true,
    });
    if (error) { console.log(`  create ${u.name} failed: ${error.message}`); continue; }
    created.push({ name: u.name, email: u.email, id: data.user.id, password: u.password });
  }
  if (created.length < 4) { console.log("FAIL: could not create all test users"); process.exit(1); }

  const [studA, studB, multi, susp] = created;

  // 2. Set up DB fixtures via service-role client (bypasses RLS)
  // Assign roles
  const { data: roles } = await admin.from("roles").select("id, name").in("name", ["student", "landlord"]);
  const studentRoleId = roles?.find((r) => r.name === "student")?.id;
  const landlordRoleId = roles?.find((r) => r.name === "landlord")?.id;

  // Get profile IDs
  const profiles: Record<string, string> = {};
  for (const u of created) {
    const { data } = await admin.from("profiles").select("id").eq("auth_user_id", u.id).single();
    if (data) profiles[u.name] = data.id;
  }

  // Assign student role to all; landlord to multi
  for (const [name, pid] of Object.entries(profiles)) {
    await admin.from("user_roles").insert({ user_id: pid, role_id: studentRoleId, status: "active" });
  }
  await admin.from("user_roles").insert({ user_id: profiles["MultiRole"], role_id: landlordRoleId, status: "active" });

  // Activate accounts
  for (const pid of Object.values(profiles)) {
    await admin.from("profiles").update({ account_status: "active" }).eq("id", pid);
  }
  // Suspend the suspended user
  await admin.from("profiles").update({ account_status: "suspended" }).eq("id", profiles["Suspended"]);

  // Create student_profiles
  for (const [name, pid] of Object.entries(profiles)) {
    if (name !== "StudentA") await admin.from("student_profiles").upsert({ user_id: pid, department: "CS", faculty: "Engineering" });
  }

  // Create a genuinely verified public property fixture. A bare status=published
  // row must remain hidden by the public-verification RLS gate.
  const { data: prop, error: publicPropertyError } = await admin.from("properties").insert({
    name: "Student Favourite Verified Fixture", property_type: "hostel_block",
    slug: `student-favourite-verified-${ts}`,
    status: "published", verification_status: "approved",
  }).select("id").single();
  if (publicPropertyError || !prop?.id) throw new Error(`Property fixture failed: ${publicPropertyError?.message}`);
  const { data: verifiedLandlord, error: landlordLookupError } = await admin.from("profiles")
    .select("id").eq("email", "seed_landlord_phase57@test.netlodge").single();
  if (landlordLookupError || !verifiedLandlord?.id) throw new Error(`Verified seed landlord missing: ${landlordLookupError?.message}`);
  const { error: ownerError } = await admin.from("property_ownerships").insert({
    property_id: prop.id, landlord_user_id: verifiedLandlord.id,
  });
  if (ownerError) throw new Error(`Property ownership fixture failed: ${ownerError.message}`);
  const { data: propertyCase, error: caseError } = await admin.from("verification_cases").insert({
    entity_type: "property", entity_property_id: prop.id, status: "approved",
  }).select("id").single();
  if (caseError || !propertyCase?.id) throw new Error(`Property verification fixture failed: ${caseError?.message}`);

  const { data: publicPricingUnit, error: publicPricingUnitError } = await admin.from("units").insert({
    property_id: prop.id, name: "Public Pricing Unit", unit_type: "single_room", rent_kobo: 12000000,
  }).select("id").single();
  if (publicPricingUnitError || !publicPricingUnit?.id) throw new Error(`Public pricing unit fixture failed: ${publicPricingUnitError?.message}`);

  const { data: hiddenPricingProperty, error: hiddenPricingPropertyError } = await admin.from("properties").insert({
    name: "Unverified Pricing Fixture", property_type: "hostel_block",
    slug: `unverified-pricing-${ts}`, status: "published", verification_status: "pending",
  }).select("id").single();
  if (hiddenPricingPropertyError || !hiddenPricingProperty?.id) throw new Error(`Hidden pricing property fixture failed: ${hiddenPricingPropertyError?.message}`);
  const { data: hiddenPricingUnit, error: hiddenPricingUnitError } = await admin.from("units").insert({
    property_id: hiddenPricingProperty.id, name: "Hidden Pricing Unit", unit_type: "single_room", rent_kobo: 12000000,
  }).select("id").single();
  if (hiddenPricingUnitError || !hiddenPricingUnit?.id) throw new Error(`Hidden pricing unit fixture failed: ${hiddenPricingUnitError?.message}`);
  const evidencePaths: string[] = [];
  for (const evidenceType of ["address", "ownership"] as const) {
    const storagePath = `${propertyCase.id}/${randomUUID()}`;
    const { error: uploadError } = await admin.storage.from("verification-evidence").upload(
      storagePath, Buffer.from(`Verified TEST fixture: ${evidenceType}`),
      { contentType: "application/pdf", upsert: false },
    );
    if (uploadError) throw new Error(`Property evidence upload failed: ${uploadError.message}`);
    evidencePaths.push(storagePath);
    const { error: documentError } = await admin.from("verification_documents").insert({
      verification_case_id: propertyCase.id, evidence_type: evidenceType,
      storage_path: storagePath, uploaded_by: verifiedLandlord.id, review_status: "approved",
    });
    if (documentError) throw new Error(`Property evidence metadata failed: ${documentError.message}`);
  }
  const { data: publicCheck, error: publicCheckError } = await admin.from("properties")
    .select("id").eq("id", prop.id).maybeSingle();
  if (publicCheckError || !publicCheck) throw new Error(`Verified property fixture is not public: ${publicCheckError?.message ?? "hidden by RLS"}`);

  const publicPricing = await req("GET", `/api/v1/student/bookings/pricing?unit_id=${publicPricingUnit.id}`, null);
  check("public pricing returns quote for published approved property → 200", publicPricing.status === 200, `got ${publicPricing.status}`);
  const hiddenPricing = await req("GET", `/api/v1/student/bookings/pricing?unit_id=${hiddenPricingUnit.id}`, null);
  check("public pricing hides unverified property by direct unit ID → 404", hiddenPricing.status === 404, `got ${hiddenPricing.status}`);

  // 3. Sign in each user
  const cookieA = await signIn(studA.email, studA.password);
  const cookieB = await signIn(studB.email, studB.password);
  const cookieMulti = await signIn(multi.email, multi.password);
  const cookieSusp = await signIn(susp.email, susp.password);

  // 4. Run HTTP tests
  console.log("=== Unauthenticated ===");
  const r0 = await req("GET", "/api/v1/student/profile", null);
  check("unauthenticated GET profile → 401", r0.status === 401, `got ${r0.status}`);

  console.log("\n=== Authenticated student ===");
  const r1 = await req("GET", "/api/v1/student/profile", cookieA);
  check("student GET profile → 200", r1.status === 200, `got ${r1.status} ${JSON.stringify(r1.json).slice(0,200)}`);
  check("profile contains student's email", (r1.json as { data?: { profile?: { email?: string } } })?.data?.profile?.email?.toLowerCase() === studA.email.toLowerCase(), `expected ${studA.email}, got ${(r1.json as { data?: { profile?: { email?: string } } })?.data?.profile?.email}`);
  const studentProfile = (r1.json as { data?: { student_profile?: { verification_status?: string } | null } })?.data?.student_profile;
  check("active Student role auto-provisions an unverified student profile", !!studentProfile && studentProfile.verification_status === "not_submitted", `got ${JSON.stringify(studentProfile)}`);

  const r2 = await req("GET", "/api/v1/student/overview", cookieA);
  check("student GET overview → 200", r2.status === 200, `got ${r2.status}`);

  const r3 = await req("GET", "/api/v1/student/account", cookieA);
  check("student GET account → 200", r3.status === 200, `got ${r3.status}`);

  console.log("\n=== Student records ===");
  const bookingsResponse = await req("GET", "/api/v1/student/bookings", cookieA);
  check("student GET bookings → 200", bookingsResponse.status === 200, `got ${bookingsResponse.status} ${bookingsResponse.text.slice(0,180)}`);
  const paymentsResponse = await req("GET", "/api/v1/student/payments", cookieA);
  check("student GET payment history → 200 (including empty history)", paymentsResponse.status === 200, `got ${paymentsResponse.status} ${paymentsResponse.text.slice(0,180)}`);
  const refundsResponse = await req("GET", "/api/v1/student/refunds", cookieA);
  check("student GET refund requests → 200 (read-own permission)", refundsResponse.status === 200, `got ${refundsResponse.status} ${refundsResponse.text.slice(0,180)}`);

  console.log("\\n=== Student referrals ===");
  const referralProfileA = await req("GET", "/api/v1/referrer/profile", cookieA);
  const referralAData = (referralProfileA.json as { data?: { referralCode?: string; referralLink?: string; referralCodeId?: string; stats?: { total_referrals?: number; first_booked?: number }; referrals?: Array<{ referred_user_short?: string }> } })?.data;
  let referralRowId: string | null = null;
  const referralBookingIds: string[] = [];
  const referralCodeAId: string | null = referralAData?.referralCodeId ?? null;
  check("student receives referral code and absolute referral URL", referralProfileA.status === 200 && !!referralAData?.referralCode && !!referralAData?.referralLink && (() => { try { const u = new URL(referralAData.referralLink!); return u.pathname === "/register" && u.searchParams.get("ref") === referralAData.referralCode; } catch { return false; } })(), `got ${referralProfileA.status} ${JSON.stringify(referralProfileA.json).slice(0,220)}`);
  const referralProfileARepeat = await req("GET", "/api/v1/referrer/profile", cookieA);
  check("referral profile reuses the same code on repeat reads", referralProfileARepeat.status === 200 && (referralProfileARepeat.json as { data?: { referralCode?: string } })?.data?.referralCode === referralAData?.referralCode);
  const referralProfileB = await req("GET", "/api/v1/referrer/profile", cookieB);
  const referralBData = (referralProfileB.json as { data?: { referralCode?: string; referrals?: unknown[] } })?.data;
  check("each student receives a distinct referral code", referralProfileB.status === 200 && !!referralBData?.referralCode && referralBData.referralCode !== referralAData?.referralCode);
  if (referralCodeAId) {
    const referralInsert = await admin.from("referrals").insert({
      referrer_user_id: profiles["StudentA"],
      referred_user_id: profiles["StudentB"],
      referral_code_id: referralCodeAId,
    }).select("id").single();
    referralRowId = referralInsert.data?.id ?? null;
    check("referral attribution fixture created", !!referralRowId && !referralInsert.error, referralInsert.error?.message ?? "");
    if (referralRowId) {
      const { data: priorKyc, error: priorKycError } = await admin.from("student_profiles")
        .select("verification_status,verified_at").eq("user_id", profiles["StudentB"]).maybeSingle();
      if (priorKycError) throw new Error(`Referral KYC lookup failed: ${priorKycError.message}`);
      const { error: referralKycError } = await admin.from("student_profiles").upsert({
        user_id: profiles["StudentB"],
        verification_status: "approved",
        verified_at: new Date().toISOString(),
      }, { onConflict: "user_id" });
      if (referralKycError) throw new Error(`Referral KYC fixture failed: ${referralKycError.message}`);
      const { data: referralUnit, error: referralUnitError } = await admin.from("units")
        .select("id,property_id").limit(1).maybeSingle();
      if (referralUnitError || !referralUnit) throw new Error(`Referral booking unit missing: ${referralUnitError?.message ?? "no seeded unit"}`);
      const createSuccessfulReferralBooking = async (sequence: number, checkIn: string, checkOut: string) => {
        const reference = `NL-REFERRAL-BOOK-${sequence}-${ts}`;
        const { data: booking, error: bookingError } = await admin.from("bookings").insert({
          reference,
          student_id: profiles["StudentB"],
          property_id: referralUnit.property_id,
          status: "pending_payment",
          check_in_date: checkIn,
          check_out_date: checkOut,
          rental_period: "annual",
          hold_expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        }).select("id").single();
        if (bookingError || !booking) throw new Error(`Referral booking fixture failed: ${bookingError?.message}`);
        referralBookingIds.push(booking.id);
        const { error: paymentError } = await admin.from("payment_attempts").insert({
          booking_id: booking.id,
          student_id: profiles["StudentB"],
          reference: `NL-REFERRAL-PAY-${sequence}-${ts}`,
          amount_kobo: 1000000,
          currency: "NGN",
          status: "success",
          provider_verified_at: new Date().toISOString(),
          reconciliation_status: "ok",
        });
        if (paymentError) throw new Error(`Referral payment fixture failed: ${paymentError.message}`);
        const { error: confirmError } = await admin.from("bookings")
          .update({ status: "confirmed", hold_expires_at: null }).eq("id", booking.id);
        if (confirmError) throw new Error(`Referral booking confirmation failed: ${confirmError.message}`);
        return booking.id;
      };
      const firstReferralBookingId = await createSuccessfulReferralBooking(1, "2042-12-01", "2043-11-30");
      await createSuccessfulReferralBooking(2, "2044-12-01", "2045-11-30");
      const { data: firstEvents, error: firstEventError } = await admin.from("referral_first_booking_events")
        .select("booking_id").eq("referral_id", referralRowId);
      check("only the referred student's first successful booking is recorded", !firstEventError && firstEvents?.length === 1 && firstEvents[0].booking_id === firstReferralBookingId, `events=${JSON.stringify(firstEvents)} error=${firstEventError?.message ?? ""}`);
      const { data: lockedReferral } = await admin.from("referrals").select("status").eq("id", referralRowId).single();
      check("first successful booking locks referral attribution", lockedReferral?.status === "locked");
      if (priorKyc) {
        const { error: restoreKycError } = await admin.from("student_profiles").update({
          verification_status: priorKyc.verification_status,
          verified_at: priorKyc.verified_at,
        }).eq("user_id", profiles["StudentB"]);
        if (restoreKycError) throw new Error(`Referral KYC restore failed: ${restoreKycError.message}`);
      }
    }
    const referralProfileAfter = await req("GET", "/api/v1/referrer/profile", cookieA);
    const referralAfterData = (referralProfileAfter.json as { data?: { stats?: { total_referrals?: number; first_booked?: number }; referrals?: Array<{ referred_user_short?: string; status?: string; first_booking_at?: string | null }> } })?.data;
    check("referrer sees masked referral and first-booking timestamp", referralProfileAfter.status === 200 && referralAfterData?.stats?.total_referrals === 1 && referralAfterData.stats.first_booked === 1 && referralAfterData.referrals?.[0]?.referred_user_short === profiles["StudentB"].slice(0, 8) && referralAfterData.referrals[0].referred_user_short !== profiles["StudentB"] && referralAfterData.referrals[0].status === "locked" && !!referralAfterData.referrals[0].first_booking_at, `got ${JSON.stringify(referralProfileAfter.json).slice(0,260)}`);
    const referredUserProfile = await req("GET", "/api/v1/referrer/profile", cookieB);
    const referredUserData = (referredUserProfile.json as { data?: { referrals?: unknown[]; stats?: { total_referrals?: number } } })?.data;
    check("referred student cannot see another student's referral list", referredUserProfile.status === 200 && (referredUserData?.referrals ?? []).length === 0 && referredUserData?.stats?.total_referrals === 0);
  }
  const referralLedger = await req("GET", "/api/v1/referrer/finance/ledger", cookieA);
  const referralPayouts = await req("GET", "/api/v1/referrer/finance/payouts", cookieA);
  check("student referral commission ledger loads", referralLedger.status === 200, `got ${referralLedger.status} ${referralLedger.text.slice(0,180)}`);
  check("student referral payout history loads", referralPayouts.status === 200, `got ${referralPayouts.status} ${referralPayouts.text.slice(0,180)}`);

  console.log("\\n=== Student refund request lifecycle ===");
  // The earlier student journey asserts the default unverified state. For the
  // paid-booking refund fixture only, mark this disposable test student approved
  // so the booking guard is satisfied without bypassing the production rule.
  const { error: refundKycFixtureError } = await admin.from("student_profiles")
    .update({ verification_status: "approved", verified_at: new Date().toISOString() })
    .eq("user_id", profiles["StudentA"]);
  if (refundKycFixtureError) throw new Error(`Refund KYC fixture failed: ${refundKycFixtureError.message}`);
  const { data: refundUnit, error: refundUnitError } = await admin.from("units")
    .select("id, property_id, rent_kobo, caution_fee_kobo, legal_fee_kobo").limit(1).maybeSingle();
  if (refundUnitError || !refundUnit) throw new Error(`Refund fixture unit missing: ${refundUnitError?.message ?? "no seeded unit"}`);
  const refundBookingReference = `NL-REFUND-TEST-${ts}`;
  const { data: refundBooking, error: refundBookingError } = await admin.from("bookings").insert({
    reference: refundBookingReference,
    student_id: profiles["StudentA"],
    property_id: refundUnit.property_id,
    status: "pending_payment",
    check_in_date: "2040-12-01",
    check_out_date: "2041-11-30",
    rental_period: "annual",
    hold_expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  }).select("id").single();
  if (refundBookingError || !refundBooking) throw new Error(`Refund booking fixture failed: ${refundBookingError?.message}`);
  const refundRent = Number(refundUnit.rent_kobo);
  const refundServiceFee = Math.round(refundRent * 0.055);
  const refundFindingFee = Math.round(refundRent * 0.10);
  const refundLegalFee = Number(refundUnit.legal_fee_kobo ?? 0);
  const refundCautionFee = Number(refundUnit.caution_fee_kobo ?? 0);
  const refundTotal = refundRent + refundServiceFee + refundFindingFee + refundLegalFee + refundCautionFee;
  const { error: refundItemError } = await admin.from("booking_items").insert({
    booking_id: refundBooking.id,
    property_id: refundUnit.property_id,
    unit_id: refundUnit.id,
    unit_name_snapshot: "Refund test unit",
    unit_type_snapshot: "single_room",
    rent_kobo_snapshot: refundRent,
  });
  if (refundItemError) throw new Error(`Refund booking item fixture failed: ${refundItemError.message}`);
  const { error: refundCostError } = await admin.from("booking_cost_breakdowns").insert({
    booking_id: refundBooking.id,
    rent_kobo: refundRent,
    service_fee_kobo: refundServiceFee,
    finding_fee_kobo: refundFindingFee,
    legal_fee_kobo: refundLegalFee,
    caution_fee_kobo: refundCautionFee,
    total_kobo: refundTotal,
    rental_period: "annual",
    service_fee_rate_pct: 0.055,
    finding_fee_rate_pct: 0.10,
    fee_rule_version: "2026.01",
  });
  if (refundCostError) throw new Error(`Refund cost fixture failed: ${refundCostError.message}`);
  const { data: refundPayment, error: refundPaymentError } = await admin.from("payment_attempts").insert({
    booking_id: refundBooking.id,
    student_id: profiles["StudentA"],
    reference: `NL-REFUND-PAY-${ts}`,
    amount_kobo: refundTotal,
    currency: "NGN",
    status: "success",
    provider_verified_at: new Date().toISOString(),
    reconciliation_status: "ok",
  }).select("id").single();
  if (refundPaymentError || !refundPayment) throw new Error(`Refund payment fixture failed: ${refundPaymentError?.message}`);
  const { error: confirmRefundBookingError } = await admin.from("bookings")
    .update({ status: "confirmed", hold_expires_at: null }).eq("id", refundBooking.id);
  if (confirmRefundBookingError) throw new Error(`Refund booking confirmation fixture failed: ${confirmRefundBookingError.message}`);
  const refundCreate = await req("POST", "/api/v1/student/refunds", cookieA, {
    booking_id: refundBooking.id,
    payment_attempt_id: refundPayment.id,
    reason: "duplicate_payment",
    details: "A duplicate successful payment was recorded for this booking.",
  });
  const refundCreateData = (refundCreate.json as { data?: { refund_id?: string; ticket_id?: string; amount_kobo?: number } })?.data;
  const refundId = refundCreateData?.refund_id;
  const refundTicketId = refundCreateData?.ticket_id;
  check("student creates refund request for own provider-verified payment", refundCreate.status === 200 && !!refundId && !!refundTicketId && refundCreateData?.amount_kobo === refundTotal, `got ${refundCreate.status} ${JSON.stringify(refundCreate.json).slice(0,240)}`);
  const duplicateRefund = await req("POST", "/api/v1/student/refunds", cookieA, {
    booking_id: refundBooking.id, payment_attempt_id: refundPayment.id,
    reason: "duplicate_payment", details: "A duplicate successful payment was recorded for this booking.",
  });
  check("duplicate refund request for the same payment is rejected", duplicateRefund.status === 409, `got ${duplicateRefund.status}`);
  const otherStudentRefund = await req("POST", "/api/v1/student/refunds", cookieB, {
    booking_id: refundBooking.id, payment_attempt_id: refundPayment.id,
    reason: "duplicate_payment", details: "This student does not own the booking or payment.",
  });
  check("another student cannot request a refund for this booking", otherStudentRefund.status === 409 || otherStudentRefund.status === 404, `got ${otherStudentRefund.status}`);
  const ownRefundList = await req("GET", "/api/v1/student/refunds", cookieA);
  const ownRefundRows = (ownRefundList.json as { data?: Array<{ id?: string; refund_id?: string }> })?.data ?? [];
  check("student refund history includes the new request", ownRefundList.status === 200 && ownRefundRows.some(row => row.id === refundId || row.refund_id === refundId));
  const otherRefundList = await req("GET", "/api/v1/student/refunds", cookieB);
  const otherRefundRows = (otherRefundList.json as { data?: Array<{ id?: string; refund_id?: string }> })?.data ?? [];
  check("another student cannot see this refund request", otherRefundList.status === 200 && !otherRefundRows.some(row => row.id === refundId || row.refund_id === refundId));
  if (refundTicketId) {
    const ownDestination = await req("GET", `/api/v1/student/refunds/${refundTicketId}/destination`, cookieA);
    check("student can read own refund destination state without exposing account data", ownDestination.status === 200 && (ownDestination.json as { data?: unknown })?.data === null, `got ${ownDestination.status} ${JSON.stringify(ownDestination.json).slice(0,160)}`);
    const otherDestination = await req("GET", `/api/v1/student/refunds/${refundTicketId}/destination`, cookieB);
    check("another student cannot read refund destination", otherDestination.status === 404, `got ${otherDestination.status}`);
    const invalidDestination = await req("POST", `/api/v1/student/refunds/${refundTicketId}/destination`, cookieA, { account_number: "123", bank_code: "1" });
    check("refund destination rejects malformed bank details before provider lookup", invalidDestination.status === 400 || invalidDestination.status === 422, `got ${invalidDestination.status}`);
  }
  const invalidResolve = await req("POST", "/api/v1/student/refunds/resolve-account", cookieA, { account_number: "12", bank_code: "x" });
  check("bank-account resolution rejects malformed input before provider lookup", invalidResolve.status === 400 || invalidResolve.status === 422, `got ${invalidResolve.status}`);

  console.log("\n=== Favourites ===");
  const propId = prop?.id;
  // POST favourite
  const r4 = await req("POST", "/api/v1/student/favourites", cookieA, { property_id: propId });
  check("student POST favourite → 201", r4.status === 201, `got ${r4.status} ${JSON.stringify(r4.json).slice(0,100)}`);
  // Duplicate → 409
  const r5 = await req("POST", "/api/v1/student/favourites", cookieA, { property_id: propId });
  check("duplicate favourite → 409", r5.status === 409, `got ${r5.status}`);
  // GET favourites
  const r6 = await req("GET", "/api/v1/student/favourites", cookieA);
  check("student GET favourites → 200", r6.status === 200, `got ${r6.status}`);
  const favId = (r6.json as { data?: { id: string }[] })?.data?.[0]?.id;
  check("favourite list includes the newly saved property", typeof favId === "string" && favId.length > 0);
  // DELETE own favourite
  if (favId) {
    const r7 = await req("DELETE", `/api/v1/student/favourites/${favId}`, cookieA);
    check("student DELETE own favourite → 204", r7.status === 204, `got ${r7.status}`);
  }
  // DELETE non-existent → 404
  const r8 = await req("DELETE", `/api/v1/student/favourites/00000000-0000-0000-0000-000000000000`, cookieA);
  check("DELETE non-existent favourite → 404", r8.status === 404, `got ${r8.status}`);

  console.log("\n=== Cross-user access (IDOR) ===");
  // StudentB creates a favourite
  const r9 = await req("POST", "/api/v1/student/favourites", cookieB, { property_id: propId });
  check("studentB POST favourite → 201", r9.status === 201, `got ${r9.status} ${JSON.stringify(r9.json).slice(0,200)}`);
  const favBId = (r9.json as { data?: { id?: string } })?.data?.id;
  check("studentB favourite response contains its own ID", typeof favBId === "string" && favBId.length > 0);
  // Do not silently skip the IDOR assertion if the response shape changes.
  if (favBId) {
    const r10 = await req("DELETE", `/api/v1/student/favourites/${favBId}`, cookieA);
    check("studentA DELETE studentB favourite → 404", r10.status === 404, `got ${r10.status}`);
    const r10b = await req("GET", "/api/v1/student/favourites", cookieB);
    const studentBFavourites = (r10b.json as { data?: { id?: string }[] })?.data ?? [];
    check("studentB favourite remains after denied delete", r10b.status === 200 && studentBFavourites.some((f) => f.id === favBId), `status=${r10b.status}`);
  }

  console.log("\n=== Suspended user ===");
  const r11 = await req("GET", "/api/v1/student/profile", cookieSusp);
  check("suspended GET profile → 403", r11.status === 403, `got ${r11.status}`);

  console.log("\n=== Multi-role user ===");
  const r12 = await req("GET", "/api/v1/student/profile", cookieMulti);
  check("multi-role GET student profile → 200", r12.status === 200, `got ${r12.status}`);

  console.log("\n=== Profile update (mass-assignment protection) ===");
  const r13 = await req("PATCH", "/api/v1/student/profile", cookieA, { first_name: "UpdatedName" });
  check("PATCH allowed field → 200", r13.status === 200, `got ${r13.status}`);
  const r13b = await req("PATCH", "/api/v1/student/profile", cookieA, { department: "Mechanical Engineering", faculty: "Engineering", level: "500" });
  const { data: provisionedStudentProfile } = await admin.from("student_profiles")
    .select("department, faculty, level").eq("user_id", profiles["StudentA"]).maybeSingle();
  check("onboarding PATCH provisions a missing student_profiles row", r13b.status === 200 && provisionedStudentProfile?.department === "Mechanical Engineering" && provisionedStudentProfile?.faculty === "Engineering" && provisionedStudentProfile?.level === "500", `status=${r13b.status} profile=${JSON.stringify(provisionedStudentProfile)}`);
  // Try to update privileged field (account_status) — must be rejected
  const r14 = await req("PATCH", "/api/v1/student/profile", cookieA, { account_status: "active" } as unknown as Record<string, unknown>);
  check("PATCH privileged field (account_status) → validation_failed", r14.status === 400 || r14.status === 422, `got ${r14.status}`);

  console.log("\n=== Discover ===");
  const r15 = await req("GET", "/api/v1/student/discover", cookieA);
  check("student GET discover → 200", r15.status === 200, `got ${r15.status}`);

  console.log("\n=== Invalid input ===");
  const r16 = await req("POST", "/api/v1/student/favourites", cookieA, { property_id: "not-a-uuid" });
  check("invalid UUID → 400/422", r16.status === 400 || r16.status === 422, `got ${r16.status}`);
  const r17 = await req("POST", "/api/v1/student/favourites", cookieA, { property_id: "00000000-0000-0000-0000-000000000000" });
  check("non-existent property → 404", r17.status === 404, `got ${r17.status}`);

  // 5. Cleanup synthetic referral/refund fixtures before deleting the test users.
  if (referralRowId) await admin.from("referral_first_booking_events").delete().eq("referral_id", referralRowId);
  if (referralBookingIds.length) {
    await admin.from("payment_attempts").delete().in("booking_id", referralBookingIds);
    await admin.from("bookings").delete().in("id", referralBookingIds);
  }
  if (referralRowId) await admin.from("referrals").delete().eq("id", referralRowId);
  if (referralCodeAId) await admin.from("referral_codes").delete().eq("id", referralCodeAId);
  if (refundId) await admin.from("refunds").delete().eq("id", refundId);
  if (refundTicketId) await admin.from("support_tickets").delete().eq("id", refundTicketId);
  await admin.from("payment_attempts").delete().eq("reference", `NL-REFUND-PAY-${ts}`);
  await admin.from("booking_cost_breakdowns").delete().eq("booking_id", refundBooking.id);
  await admin.from("booking_items").delete().eq("booking_id", refundBooking.id);
  await admin.from("bookings").delete().eq("reference", refundBookingReference);
  await admin.from("verification_cases").delete().eq("id", propertyCase.id);
  await admin.storage.from("verification-evidence").remove(evidencePaths);
  await admin.from("units").delete().in("id", [publicPricingUnit.id, hiddenPricingUnit.id]);
  await admin.from("properties").delete().eq("id", hiddenPricingProperty.id);
  if (propId) await admin.from("properties").delete().eq("id", propId);
  for (const u of created) {
    await admin.auth.admin.deleteUser(u.id);
  }

  console.log(`\n==== HTTP INTEGRATION RESULT: ${PASS} passed, ${FAIL} failed ====`);
  return FAIL === 0;
}

main().then((ok) => process.exit(ok ? 0 : 1)).catch((e) => { console.error(e); process.exit(1); });
