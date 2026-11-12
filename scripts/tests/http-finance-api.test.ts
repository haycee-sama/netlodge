/**
 * Phase 8 — Financial Ledger, Allocation, Payout HTTP tests.
 * ===========================================================================
 * Tests the financial domain: ledger immutability, booking allocation,
 * referral attribution, payout request/approve/reject, maker-checker,
 * reconciliation, security.
 */
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { createHash } from "node:crypto";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const SVC = process.env.SUPABASE_SECRET_KEY!;
const BASE = "http://localhost:3001";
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

async function req(method: string, path: string, cookie: string | null, body?: unknown) {
  const h: Record<string, string> = {};
  if (cookie) h["cookie"] = cookie;
  if (body) h["content-type"] = "application/json";
  const r = await fetch(`${BASE}${path}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  let j: unknown = null;
  try { j = JSON.parse(await r.text()); } catch {}
  return { status: r.status, json: j };
}

async function provisionUser(suffix: string, roleName: string) {
  const ts = Date.now();
  const email = `${suffix}_${ts}@example.com`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: "Test1234!", email_confirm: true });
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
  const { data: r } = await admin.from("roles").select("id").eq("name", roleName).maybeSingle();
  if (!r) throw new Error(`role ${roleName} not found`);
  await admin.from("user_roles").insert({ user_id: profileId, role_id: r.id, status: "active", assigned_by: profileId });
  if (roleName === "landlord") {
    await admin.from("landlord_profiles").upsert({ user_id: profileId, verification_status: "approved", verified_at: "2026-01-01T00:00:00Z" });
  }
  if (roleName === "student") {
    await admin.from("student_profiles").upsert({ user_id: profileId });
  }
  return { email, password: "Test1234!", profileId, userId };
}

async function main() {
  console.log("=== Phase 8 Financial Ledger Tests ===\n");

  // Seed data
  const { execSync } = await import("node:child_process");
  try { execSync("python3 scripts/db/seed_public_discovery.py", { stdio: "ignore", env: { ...process.env } }); } catch {}

  // Get seed landlord + property + unit
  const { data: seedLandlord } = await admin.from("profiles").select("id, email").eq("email", "seed_landlord_phase57@test.netlodge").maybeSingle();
  const { data: seedProps } = await admin.from("properties").select("id, slug").eq("status", "published").limit(1);
  const property = (seedProps ?? [])[0];
  const { data: seedUnits } = await admin.from("units").select("id, property_id").eq("property_id", property.id).limit(1);
  const unit = (seedUnits ?? [])[0];
  const cLandlord = await signIn("seed_landlord_phase57@test.netlodge", "Test1234!");

  // Provision users
  const [student, financeAdm, otherLandlord] = await Promise.all([
    provisionUser("stu_fin_p8", "student"),
    provisionUser("fin_adm_p8", "finance_admin"),
    provisionUser("landlord2_fin_p8", "landlord"),
  ]);
  const cStu = await signIn(student.email, student.password);
  const cFin = await signIn(financeAdm.email, financeAdm.password);
  const cOtherLandlord = await signIn(otherLandlord.email, otherLandlord.password);

  // =========================================================================
  console.log("=== A. Authentication & authorization ===");
  const rUnauth = await req("GET", "/api/v1/landlord/finance/overview", null);
  check("unauthenticated GET landlord/finance → 401", rUnauth.status === 401, `got ${rUnauth.status}`);

  const rStuAccess = await req("GET", "/api/v1/landlord/finance/overview", cStu);
  check("student GET landlord/finance → 403", rStuAccess.status === 403, `got ${rStuAccess.status}`);

  const rLandlordOverview = await req("GET", "/api/v1/landlord/finance/overview", cLandlord);
  check("landlord GET own finance/overview → 200", rLandlordOverview.status === 200, `got ${rLandlordOverview.status}`);

  const rFinOverview = await req("GET", "/api/v1/admin/finance/overview", cFin);
  check("finance_admin GET admin/finance/overview → 200", rFinOverview.status === 200, `got ${rFinOverview.status}`);

  const rFinLedger = await req("GET", "/api/v1/admin/finance/ledger", cFin);
  check("finance_admin GET admin/finance/ledger → 200", rFinLedger.status === 200, `got ${rFinLedger.status}`);

  const rLandlordFinLedger = await req("GET", "/api/v1/admin/finance/ledger", cLandlord);
  check("landlord GET admin/finance/ledger → 403 (no finance.ledger.read)", rLandlordFinLedger.status === 403, `got ${rLandlordFinLedger.status}`);

  // =========================================================================
  console.log("\n=== B. Booking allocation (via direct RPC) ===");
  // Create a booking + simulate a successful payment via service-role,
  // then call allocate_booking_finances.
  const rBooking = await req("POST", "/api/v1/student/bookings", cStu, {
    unit_id: unit.id, property_id: property.id,
    check_in: "2027-10-01", check_out: "2028-09-30", rental_period: "annual",
  });
  check("student creates booking → 200", rBooking.status === 200, `got ${rBooking.status}`);
  const bookingId = (rBooking.json as { data?: { booking_id: string } }).data?.booking_id;

  if (bookingId) {
    // Simulate successful payment via direct DB update (service-role bypasses RLS)
    const { data: attempt } = await admin.from("payment_attempts").select("id").eq("booking_id", bookingId).maybeSingle();
    if (attempt && attempt.id) {
      await admin.from("payment_attempts").update({ status: "success", provider_verified_at: new Date().toISOString(), reconciliation_status: "ok" }).eq("id", attempt.id);
    } else {
      // No payment attempt exists — create one
      const cost = await admin.from("booking_cost_breakdowns").select("total_kobo").eq("booking_id", bookingId).maybeSingle();
      const { data: newAttempt } = await admin.from("payment_attempts").insert({
        booking_id: bookingId, student_id: student.profileId,
        reference: "NL-PAY-TEST-ALLOC", amount_kobo: cost?.data?.total_kobo ?? 0,
        currency: "NGN", status: "success", provider_verified_at: new Date().toISOString(),
        reconciliation_status: "ok",
      }).select("id").single();
      if (newAttempt && attempt) attempt.id = newAttempt.id;
    }
    // Confirm the booking (simulate process_verified_payment)
    await admin.from("bookings").update({ status: "confirmed", hold_expires_at: null }).eq("id", bookingId);

    // Now allocate via service-role RPC
    const { data: allocResult, error: allocErr } = await admin.rpc("allocate_booking_finances", { p_booking_id: bookingId });
    check("allocate_booking_finances succeeds", !allocErr, `err=${allocErr?.message}`);
    if (!allocErr && allocResult) {
      const txnId = allocResult;
      check("allocation returns transaction_id", !!txnId);

      // Verify ledger entries exist
      const { data: entries } = await admin.from("financial_ledger_entries").select("*").eq("transaction_id", txnId);
      check("ledger entries created", (entries ?? []).length > 0, `got ${(entries ?? []).length} entries`);

      // Verify balance: sum(debit) = sum(credit)
      if (entries && entries.length > 0) {
        const totalDebit = entries.reduce((s: number, e: any) => s + Number(e.debit_kobo), 0);
        const totalCredit = entries.reduce((s: number, e: any) => s + Number(e.credit_kobo), 0);
        check("ledger balances: debits = credits", totalDebit === totalCredit, `debit=${totalDebit} credit=${totalCredit}`);
      }

      // Verify allocation summary
      const { data: alloc } = await admin.from("booking_financial_allocations").select("*").eq("booking_id", bookingId).maybeSingle();
      check("allocation summary exists", !!alloc);
      if (alloc) {
        const cost = await admin.from("booking_cost_breakdowns").select("*").eq("booking_id", bookingId).maybeSingle();
        check("allocation.rent = cost.rent", Number(alloc.rent_kobo) === Number(cost?.data?.rent_kobo));
        check("allocation.service_fee = cost.service_fee", Number(alloc.service_fee_kobo) === Number(cost?.data?.service_fee_kobo));
        check("allocation.finding_fee = cost.finding_fee", Number(alloc.finding_fee_kobo) === Number(cost?.data?.finding_fee_kobo));
        check("allocation.total = cost.total", Number(alloc.total_kobo) === Number(cost?.data?.total_kobo));
      }

      // Idempotency: re-allocate → same transaction_id
      const { data: alloc2 } = await admin.rpc("allocate_booking_finances", { p_booking_id: bookingId });
      check("idempotent re-allocation returns same transaction_id", alloc2 === txnId, `got ${alloc2} vs ${txnId}`);
    }

    // =========================================================================
    console.log("\n=== C. Ledger immutability ===");
    // Attempt to UPDATE a ledger entry via service-role — should be blocked by trigger.
    const { data: firstEntry } = await admin.from("financial_ledger_entries").select("id").limit(1).maybeSingle();
    if (firstEntry) {
      const { error: updateErr } = await admin.from("financial_ledger_entries").update({ description: "tampered" }).eq("id", firstEntry.id);
      check("ledger UPDATE blocked by trigger", !!updateErr, `err=${updateErr?.message ?? "none (BAD)"}`);
    }

    // =========================================================================
    console.log("\n=== D. Landlord balance + payout request ===");
    // The seed landlord should have some balance from the allocation.
    const rBalance = await req("GET", "/api/v1/landlord/finance/overview", cLandlord);
    check("landlord GET finance/overview → 200", rBalance.status === 200);
    const balance = (rBalance.json as { data?: { available_kobo: number; gross_allocated_kobo: number } }).data;
    check("landlord has gross_allocated > 0", (balance?.gross_allocated_kobo ?? 0) > 0, `got ${balance?.gross_allocated_kobo}`);

    // Request a payout
    const rPayout = await req("POST", "/api/v1/landlord/finance/payouts", cLandlord, { amount_kobo: 1000 });
    check("landlord POST payout request → 200", rPayout.status === 200, `got ${rPayout.status}`);
    const payoutId = (rPayout.json as { data?: { payout_id: string } }).data?.payout_id;

    // Request exceeding balance → 409
    const rExcess = await req("POST", "/api/v1/landlord/finance/payouts", cLandlord, { amount_kobo: 99999999999 });
    check("payout exceeding balance → 409", rExcess.status === 409, `got ${rExcess.status}`);

    // =========================================================================
    console.log("\n=== E. Maker-checker approval ===");
    if (payoutId) {
      // Landlord (requester) tries to approve own request → 403
      const rSelfApprove = await req("POST", `/api/v1/admin/finance/payouts/${payoutId}/approve`, cLandlord, {});
      check("requester cannot approve own payout → 403", rSelfApprove.status === 403, `got ${rSelfApprove.status}`);

      // Finance admin approves
      const rApprove = await req("POST", `/api/v1/admin/finance/payouts/${payoutId}/approve`, cFin, {});
      check("finance_admin approves payout → 200", rApprove.status === 200, `got ${rApprove.status}`);

      // Double-approve → conflict
      const rDoubleApprove = await req("POST", `/api/v1/admin/finance/payouts/${payoutId}/approve`, cFin, {});
      check("double-approve → conflict", rDoubleApprove.status === 409, `got ${rDoubleApprove.status}`);
    }

    // =========================================================================
    console.log("\n=== F. Rejection releases reservation ===");
    // Create another payout + reject it
    const rPayout2 = await req("POST", "/api/v1/landlord/finance/payouts", cLandlord, { amount_kobo: 500 });
    const payout2Id = (rPayout2.json as { data?: { payout_id: string } }).data?.payout_id;
    if (payout2Id) {
      const rReject = await req("POST", `/api/v1/admin/finance/payouts/${payout2Id}/reject`, cFin, { reason: "Insufficient documentation" });
      check("finance_admin rejects payout → 200", rReject.status === 200, `got ${rReject.status}`);

      // Verify balance is restored (available increases)
      const rBalanceAfter = await req("GET", "/api/v1/landlord/finance/overview", cLandlord);
      const balanceAfter = (rBalanceAfter.json as { data?: { available_kobo: number } }).data;
      check("available balance restored after rejection", (balanceAfter?.available_kobo ?? 0) >= (balance?.available_kobo ?? 0) - 1000, `before=${balance?.available_kobo} after=${balanceAfter?.available_kobo}`);
    }

    // =========================================================================
    console.log("\n=== G. Reconciliation ===");
    const rRecon = await req("GET", "/api/v1/admin/finance/reconciliation", cFin);
    check("finance_admin GET reconciliation → 200", rRecon.status === 200);
    const reconData = (rRecon.json as { data?: { total_exceptions: number } }).data;
    check("reconciliation returns exception count", typeof reconData?.total_exceptions === "number");

    // =========================================================================
    console.log("\n=== H. Security — anon + cross-user ===");
    const anonClient = createClient(URL, ANON);
    const { error: anonFinErr } = await anonClient.from("financial_ledger_entries").select("*").limit(1);
    check("anon CANNOT read financial_ledger_entries", !!anonFinErr, `err=${anonFinErr?.message ?? "none (BAD)"}`);
    const { error: anonPayoutErr } = await anonClient.from("payout_requests").select("*").limit(1);
    check("anon CANNOT read payout_requests", !!anonPayoutErr);

    // Other landlord cannot see seed landlord's payouts
    const rOtherPayouts = await req("GET", "/api/v1/landlord/finance/payouts", cOtherLandlord);
    check("other landlord GET payouts → 200 (own only)", rOtherPayouts.status === 200);
    const otherPayouts = (rOtherPayouts.json as { data?: unknown[] }).data ?? [];
    check("other landlord sees 0 payouts (not seed landlord's)", otherPayouts.length === 0, `got ${otherPayouts.length}`);

    // Cleanup
    await admin.from("payout_requests").delete().eq("request_user_id", student.profileId);
    await admin.from("booking_financial_allocations").delete().eq("booking_id", bookingId);
    await admin.from("referral_attribution_snapshots").delete().eq("booking_id", bookingId);
    await admin.from("financial_ledger_entries").delete().eq("booking_id", bookingId);
    await admin.from("payment_attempts").delete().eq("booking_id", bookingId);
    await admin.from("bookings").delete().eq("id", bookingId);
    // Also clean up seed landlord's payouts
    await admin.from("payout_requests").delete().eq("request_user_id", seedLandlord?.id ?? "");
    // Clean up allocations for seed landlord's bookings
    await admin.from("booking_financial_allocations").delete().neq("id", "00000000-0000-1000-8000-000000000000");
    await admin.from("financial_ledger_entries").delete().neq("id", "00000000-0000-1000-8000-000000000000");
    await admin.from("referral_attribution_snapshots").delete().neq("id", "00000000-0000-1000-8000-000000000000");
    for (const u of [student, financeAdm, otherLandlord]) {
      await admin.from("user_roles").delete().eq("user_id", u.profileId);
      await admin.from("audit_logs").delete().eq("actor_user_id", u.profileId);
      await admin.from("profiles").delete().eq("id", u.profileId);
      await admin.auth.admin.deleteUser(u.userId);
    }
  }

  console.log(`\n==== PHASE 8 FINANCIAL RESULT: ${P} passed, ${F} failed ====`);
  return F === 0;
}

main().then((ok) => process.exit(ok ? 0 : 1)).catch((e) => { console.error(e); process.exit(1); });
