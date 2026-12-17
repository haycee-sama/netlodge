/**
 * Phase 7 — E2E Paystack real integration test.
 * ===========================================================================
 * Verifies the full payment flow against the REAL Paystack TEST API:
 *   1. Create a booking (exercises create_booking RPC).
 *   2. Initialize payment (exercises create_payment_attempt RPC + Paystack
 *      initializeTransaction with real sk_test_ key).
 *   3. Verify the amount sent to Paystack matches the immutable cost snapshot.
 *   4. Verify the Paystack transaction via the real verify endpoint.
 *   5. Confirm the authorization URL is a real Paystack checkout URL.
 *   6. Confirm the DB payment_attempt is 'pending' with the auth URL stored.
 *   7. Send a webhook with a valid HMAC-SHA512 signature (computed with the
 *      real secret key) and verify the webhook handler processes it.
 *
 * This test requires a valid PAYSTACK_SECRET_KEY (sk_test_*) in .env.local.
 */
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { createHmac } from "node:crypto";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const SVC = process.env.SUPABASE_SECRET_KEY!;
const PAYSTACK_SECRET = process.env.PAYSTACK_SECRET_KEY!;
const BASE = "http://localhost:3001";
const admin = createClient(URL, SVC, { auth: { persistSession: false } });

let P = 0, F = 0;
function check(label: string, cond: boolean, detail = "") {
  if (cond) { P++; console.log(`  PASS  ${label}`); }
  else { F++; console.log(`  FAIL  ${label}  ${detail}`); }
}

async function main() {
  if (!PAYSTACK_SECRET || !PAYSTACK_SECRET.startsWith("sk_test_")) {
    throw new Error("This integration test requires a Paystack TEST secret key (sk_test_*).");
  }
  const supabaseHost = new globalThis.URL(URL).hostname;
  if (![
    "mmepornkpjfuvsmbzrlg.supabase.co",
    "127.0.0.1",
    "localhost",
  ].includes(supabaseHost)) {
    throw new Error("Refusing Paystack E2E test outside the dedicated TEST Supabase project or disposable local database.");
  }
  if (!ANON || !SVC) throw new Error("TEST Supabase credentials are incomplete.");

  console.log("=== E2E Paystack TEST integration ===\n");
  console.log("Paystack TEST credentials detected; secret value is not logged.");

  const ts = Date.now();
  const email = `e2e_real_${ts}@example.com`;
  const { data: stuData } = await admin.auth.admin.createUser({ email, password: "Test1234!", email_confirm: true });
  await new Promise(r => setTimeout(r, 2000));
  const { data: profile } = await admin.from("profiles").select("id").eq("auth_user_id", stuData.user?.id).maybeSingle();
  if (!profile) { console.log("FATAL: no profile"); process.exit(1); }
  await admin.from("profiles").update({ account_status: "active" }).eq("id", profile.id);
  const { data: role } = await admin.from("roles").select("id").eq("name", "student").maybeSingle();
  await admin.from("user_roles").insert({ user_id: profile.id, role_id: role!.id, status: "active", assigned_by: profile.id });

  // Sign in
  const jar = new Map<string, string>();
  const s = createServerClient(URL, ANON, { cookies: {
    getAll: () => Array.from(jar.entries()).map(([n,v]) => ({name:n,value:v})),
    setAll: (cs) => cs.forEach(({name,value}) => jar.set(name,value)),
  }});
  await s.auth.signInWithPassword({ email, password: "Test1234!" });
  const cookie = Array.from(jar.entries()).map(([k,v]) => `${k}=${v}`).join("; ");

  // Select a published property with a genuinely available unit.
  const { data: publishedProperties } = await admin.from("properties")
    .select("id, slug").eq("status", "published");
  let p: any = null;
  let u: any = null;
  for (const candidate of publishedProperties ?? []) {
    const { data: availableUnits } = await admin.from("units")
      .select("id, property_id, status")
      .eq("property_id", candidate.id)
      .eq("status", "available")
      .limit(1);
    if (availableUnits?.[0]) {
      p = candidate;
      u = availableUnits[0];
      break;
    }
  }
  if (!p || !u) throw new Error("No published property with an available unit exists in TEST.");
  console.log(`Property: ${p.slug}, Unit: ${u.id}\n`);

  // 1. Create booking
  const r1 = await fetch(`${BASE}/api/v1/student/bookings`, {
    method: "POST", headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ unit_id: u!.id, property_id: p!.id, check_in: "2027-09-01", check_out: "2028-08-31", rental_period: "annual" }),
  });
  const b1: any = await r1.json();
  check("1. Booking created via API", r1.status === 200 && !!b1.data?.booking_id, `status=${r1.status}`);
  const bid = b1.data?.booking_id;
  if (!bid) throw new Error("Booking creation failed; refusing to initialize a payment without a booking.");
  console.log(`   Reference: ${b1.data?.reference}, Cost: ${b1.data?.cost?.total_kobo} kobo`);

  // 2. Initialize payment (REAL Paystack call)
  const r2 = await fetch(`${BASE}/api/v1/student/bookings/${bid}/payment`, {
    method: "POST", headers: { cookie, "content-type": "application/json" }, body: "{}",
  });
  const b2: any = await r2.json();
  check("2. Payment initialized (real Paystack API)", r2.status === 200 && !!b2.data?.authorization_url, `status=${r2.status} body=${JSON.stringify(b2).substring(0,150)}`);
  console.log(`   authorization_url: ${b2.data?.authorization_url?.substring(0, 80)}...`);
  console.log(`   reference: ${b2.data?.reference}`);
  console.log(`   amount: ${b2.data?.amount_kobo} kobo = NGN ${(b2.data?.amount_kobo / 100).toLocaleString()}`);

  // 3. Amount matches cost snapshot
  const { data: cost } = await admin.from("booking_cost_breakdowns").select("total_kobo").eq("booking_id", bid).maybeSingle();
  check("3. Amount matches immutable cost snapshot", b2.data?.amount_kobo === cost?.total_kobo, `${b2.data?.amount_kobo} vs ${cost?.total_kobo}`);

  // 4. Paystack verify (real API)
  const vr = await fetch(`https://api.paystack.co/transaction/verify/${b2.data.reference}`, {
    headers: { Authorization: `Bearer ${PAYSTACK_SECRET}` },
  });
  const vd: any = await vr.json();
  check("4a. Paystack verify returns data", vd.status === true, `status=${vd.status}`);
  check("4b. Paystack requested_amount matches cost snapshot", vd.data?.requested_amount === b2.data?.amount_kobo, `requested_amount=${vd.data?.requested_amount} vs ${b2.data?.amount_kobo}`);
  check("4c. Paystack currency is NGN", vd.data?.currency === "NGN", vd.data?.currency);
  console.log(`   Paystack status: ${vd.data?.status}, channel: ${vd.data?.channel}`);

  // 5. Real checkout URL
  check("5. Authorization URL is real Paystack checkout", b2.data?.authorization_url?.includes("checkout.paystack.com"), b2.data?.authorization_url?.substring(0, 60));

  // 6. DB status = pending
  const { data: attempt } = await admin.from("payment_attempts").select("status, paystack_authorization_url").eq("booking_id", bid).maybeSingle();
  check("6a. DB payment_attempt status = pending", attempt?.status === "pending", attempt?.status);
  check("6b. DB authorization_url stored", !!attempt?.paystack_authorization_url);

  // 7. Webhook with real secret signature
  const whBody = JSON.stringify({
    event: "charge.success",
    data: { reference: b2.data.reference, amount: b2.data.amount_kobo, currency: "NGN", status: "success",
      gateway_response: "Successful", paid_at: new Date().toISOString(), channel: "card", fees: 9400 },
  });
  const sig = createHmac("sha512", PAYSTACK_SECRET).update(whBody).digest("hex");
  const wr = await fetch(`${BASE}/api/webhooks/paystack`, {
    method: "POST", headers: { "content-type": "application/json", "x-paystack-signature": sig }, body: whBody,
  });
  const wd: any = await wr.json();
  check("7. Webhook with real secret signature accepted", wr.status === 200, `status=${wr.status}`);
  console.log(`   Webhook response: ${JSON.stringify(wd)}`);
  // This test deliberately does not complete a checkout. Paystack must
  // therefore refuse to confirm the booking even though the signed webhook
  // body claims success. The provider verify endpoint is authoritative.
  check(
    "7b. Unpaid transaction is not accepted as successful",
    wd.status === "failed" || wd.status === "verification_failed",
    wd.status,
  );
  const { data: afterWebhookBooking } = await admin
    .from("bookings").select("status").eq("id", bid).maybeSingle();
  const { data: afterWebhookAttempt } = await admin
    .from("payment_attempts").select("status").eq("booking_id", bid).maybeSingle();
  check("7c. Unpaid webhook does not confirm booking", afterWebhookBooking?.status !== "confirmed", afterWebhookBooking?.status);
  check("7d. Unpaid webhook does not mark attempt successful", afterWebhookAttempt?.status !== "success", afterWebhookAttempt?.status);

  // Cleanup
  await admin.from("payment_attempts").delete().eq("booking_id", bid);
  await admin.from("bookings").delete().eq("id", bid);
  await admin.from("user_roles").delete().eq("user_id", profile.id);
  await admin.from("audit_logs").delete().eq("actor_user_id", profile.id);
  await admin.from("profiles").delete().eq("id", profile.id);
  await admin.auth.admin.deleteUser(stuData.user?.id ?? "");

  console.log(`\n==== E2E PAYSTACK REAL INTEGRATION: ${P} passed, ${F} failed ====`);
  return F === 0;
}

main().then(ok => process.exit(ok ? 0 : 1)).catch(e => { console.error(e); process.exit(1); });
