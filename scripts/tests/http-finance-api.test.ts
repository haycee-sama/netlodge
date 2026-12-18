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
    const { error: studentProfileError } = await admin.from("student_profiles").upsert({
      user_id: profileId,
      verification_status: "approved",
      verified_at: "2026-01-01T00:00:00Z",
    }, { onConflict: "user_id" });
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

async function main() {
  console.log("=== Phase 8 Financial Ledger Tests ===\n");

  // Seed data
  const { execSync } = await import("node:child_process");
  if (process.env.NETLODGE_SKIP_TEST_SEED !== "true") {
    // Do not hide seed failures: a stale booking fixture can otherwise surface
    // later as a misleading 409 in the finance allocation regression.
    execSync("python3 scripts/db/seed_public_discovery.py", { stdio: "inherit", env: { ...process.env } });
  }

  // Get a seed landlord and a genuinely free published unit for the finance
  // booking window. "available" is an inventory status, not a guarantee that
  // the unit has no overlapping booking_items.
  const { data: seedLandlord, error: seedLandlordError } = await admin.from("profiles")
    .select("id, email").eq("email", "seed_landlord_phase57@test.netlodge").maybeSingle();
  if (seedLandlordError) throw new Error(`seed landlord lookup failed: ${seedLandlordError.message}`);

  const financeCheckIn = "2027-06-01";
  const financeCheckOut = "2028-05-31";
  const { data: seedProps, error: seedPropsError } = await admin.from("properties")
    .select("id, slug").eq("status", "published").order("slug");
  if (seedPropsError) throw new Error(`published property lookup failed: ${seedPropsError.message}`);
  const propertyIds = (seedProps ?? []).map((candidate) => candidate.id);

  const { data: candidateUnits, error: candidateUnitsError } = await admin.from("units")
    .select("id, property_id, status, name")
    .in("property_id", propertyIds).eq("status", "available").order("name");
  if (candidateUnitsError) throw new Error(`available unit lookup failed: ${candidateUnitsError.message}`);

  const { data: overlappingBookings, error: overlappingBookingsError } = await admin.from("bookings")
    .select("id, status, hold_expires_at")
    .in("status", ["pending_payment", "payment_processing", "confirmed", "checked_in", "occupied"])
    .lt("check_in_date", financeCheckOut)
    .gt("check_out_date", financeCheckIn);
  if (overlappingBookingsError) throw new Error(`booking conflict lookup failed: ${overlappingBookingsError.message}`);

  const now = Date.now();
  const blockingBookingIds = (overlappingBookings ?? [])
    .filter((booking) => booking.status !== "pending_payment" ||
      !booking.hold_expires_at || new Date(booking.hold_expires_at).getTime() > now)
    .map((booking) => booking.id);
  const { data: blockingItems, error: blockingItemsError } = blockingBookingIds.length
    ? await admin.from("booking_items").select("unit_id").in("booking_id", blockingBookingIds)
    : { data: [], error: null };
  if (blockingItemsError) throw new Error(`booking item conflict lookup failed: ${blockingItemsError.message}`);

  const blockedUnitIds = new Set((blockingItems ?? []).map((item) => item.unit_id));
  const freeUnit = (candidateUnits ?? []).find((candidate) => !blockedUnitIds.has(candidate.id));
  const property = (seedProps ?? []).find((candidate) => candidate.id === freeUnit?.property_id) ?? null;
  const unit = freeUnit ?? null;
  if (!seedLandlord || !property || !unit) {
    throw new Error("Finance fixture requires a seed landlord and a published available unit with no overlapping booking for 2027-06-01 through 2028-05-31.");
  }
  // Explicitly enable payouts for this isolated finance acceptance fixture.
  // The discovery seed intentionally does not enable real payout eligibility.
  const { error: payoutEnableError } = await admin.from("landlord_profiles")
    .update({ payouts_enabled: true })
    .eq("user_id", seedLandlord.id);
  if (payoutEnableError) throw new Error(`could not enable payout test fixture: ${payoutEnableError.message}`);
  const cLandlord = await signIn("seed_landlord_phase57@test.netlodge", "Test1234!");

  // Provision users
  const [student, financeAdm, payoutChecker, otherLandlord] = await Promise.all([
    provisionUser("stu_fin_p8", "student"),
    provisionUser("fin_adm_p8", "finance_admin"),
    provisionUser("payout_checker_p8", "super_admin"),
    provisionUser("landlord2_fin_p8", "landlord"),
  ]);
  const cStu = await signIn(student.email, student.password);
  const cFin = await signIn(financeAdm.email, financeAdm.password);
  const cChecker = await signIn(payoutChecker.email, payoutChecker.password);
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
    // The unit was selected above only after checking all active overlapping
    // booking_items for this exact annual window.
    check_in: financeCheckIn, check_out: financeCheckOut, rental_period: "annual",
  });
  check("student creates booking → 200", rBooking.status === 200,
    `got ${rBooking.status}: ${JSON.stringify(rBooking.json)}`);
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
    const bankAccountNumber = String(Date.now()).slice(-10).padStart(10, "0");
  const { data: payoutBank, error: payoutBankError } = await admin.from("bank_accounts").insert({
    user_id: seedLandlord.id,
    account_name: "Seed Landlord Test",
    account_number: bankAccountNumber,
    bank_code: "058",
    bank_name: "Guaranty Trust Bank",
    is_verified: true,
    verification_reference: `RCP_TEST_${Date.now()}`,
    is_default: true,
  }).select("id").single();
  check("verified payout bank fixture created", !!payoutBank && !payoutBankError, payoutBankError?.message ?? "");

  console.log("\n=== D. Landlord balance + payout request ===");
    // The seed landlord should have some balance from the allocation.
    const rBalance = await req("GET", "/api/v1/landlord/finance/overview", cLandlord);
    check("landlord GET finance/overview → 200", rBalance.status === 200);
    const balance = (rBalance.json as { data?: { available_kobo: number; gross_allocated_kobo: number } }).data;
    check("landlord has gross_allocated > 0", (balance?.gross_allocated_kobo ?? 0) > 0, `got ${balance?.gross_allocated_kobo}`);

    // Request a payout
    const rPayout = await req("POST", "/api/v1/landlord/finance/payouts", cLandlord, { amount_kobo: 100000, bank_account_ref: payoutBank?.id });
    check("landlord POST payout request → 200", rPayout.status === 200, `got ${rPayout.status}: ${JSON.stringify(rPayout.json)}`);
    const payoutId = (rPayout.json as { data?: { payout_id: string } }).data?.payout_id;

    // Request exceeding balance → 409
    const rExcess = await req("POST", "/api/v1/landlord/finance/payouts", cLandlord, { amount_kobo: 99999999999, bank_account_ref: payoutBank?.id });
    check("payout exceeding balance → 409", rExcess.status === 409, `got ${rExcess.status}: ${JSON.stringify(rExcess.json)}`);

    // =========================================================================
    console.log("\n=== E. Maker-checker approval ===");
    if (payoutId) {
      // Landlord (requester) tries to approve own request → 403
      const rSelfApprove = await req("POST", `/api/v1/admin/finance/payouts/${payoutId}/approve`, cLandlord, {});
      check("requester cannot approve own payout → 403", rSelfApprove.status === 403, `got ${rSelfApprove.status}`);

      // finance_admin is deliberately read-only for payout approval.
      const rFinanceAdminApprove = await req("POST", `/api/v1/admin/finance/payouts/${payoutId}/approve`, cFin, {});
      check("finance_admin cannot approve payouts without the checker grant → 403", rFinanceAdminApprove.status === 403, `got ${rFinanceAdminApprove.status}`);

      // A separately assigned super_admin acts as checker.
      const rApprove = await req("POST", `/api/v1/admin/finance/payouts/${payoutId}/approve`, cChecker, {});
      check("authorized checker approves payout → 200", rApprove.status === 200, `got ${rApprove.status}`);

      // Double-approve → conflict
      const rDoubleApprove = await req("POST", `/api/v1/admin/finance/payouts/${payoutId}/approve`, cChecker, {});
      check("double-approve → conflict", rDoubleApprove.status === 409, `got ${rDoubleApprove.status}`);

      // Exercise the same service-only DB path used by the gated execution API.
      const { data: preparedRows, error: prepareError } = await admin.rpc("prepare_payout_transfer", {
        p_payout_id: payoutId,
        p_actor_user_id: payoutChecker.profileId,
      });
      const prepared = Array.isArray(preparedRows) ? preparedRows[0] : preparedRows;
      check("approved payout prepares one transfer attempt", !prepareError && !!prepared?.attempt_id,
        prepareError?.message ?? JSON.stringify(prepared));
      if (prepared?.attempt_id) {
        const { data: executedOutcome, error: executionError } = await admin.rpc("record_payout_transfer_result", {
          p_attempt_id: prepared.attempt_id,
          p_provider_status: "success",
          p_provider_data: {
            reference: prepared.transfer_reference,
            amount: Number(prepared.amount_kobo),
            currency: prepared.currency,
            status: "success",
            transfer_code: "TRF_TEST_PAYOUT_1",
            fee_charged: 250,
            fees_breakdown: null,
          },
          p_actor_user_id: payoutChecker.profileId,
        });
        check("verified transfer success executes the payout", !executionError && executedOutcome === "executed",
          executionError?.message ?? String(executedOutcome));
        const { data: executedPayout } = await admin.from("payout_requests")
          .select("status,transfer_status,executed_at,executed_by,ledger_transaction_id")
          .eq("id", payoutId).single();
        check("executed payout has reviewer, executor and ledger transaction",
          executedPayout?.status === "executed" && executedPayout.transfer_status === "success" &&
          !!executedPayout.executed_at && !!executedPayout.executed_by && !!executedPayout.ledger_transaction_id,
          JSON.stringify(executedPayout));
        const { data: payoutLedger } = await admin.from("financial_ledger_entries")
          .select("account_code,debit_kobo,credit_kobo,transaction_id")
          .eq("source_type", "payout_execution").eq("source_id", payoutId);
        const debit = (payoutLedger ?? []).reduce((sum, entry) => sum + Number(entry.debit_kobo), 0);
        const credit = (payoutLedger ?? []).reduce((sum, entry) => sum + Number(entry.credit_kobo), 0);
        check("payout execution writes two balanced ledger lines",
          payoutLedger?.length === 2 && debit === credit && debit === 100000,
          JSON.stringify({ entries: payoutLedger, debit, credit }));
        const { data: transferFeeJournal } = await admin.from("financial_ledger_entries")
          .select("transaction_id,account_code,debit_kobo,credit_kobo")
          .eq("source_type", "paystack_transfer_fee_expense").eq("source_id", prepared.attempt_id);
        check("Paystack transfer fee is expensed separately from landlord payout",
          transferFeeJournal?.length === 2 &&
          new Set((transferFeeJournal ?? []).map((entry: any) => entry.transaction_id)).size === 1 &&
          (transferFeeJournal ?? []).some((entry: any) => entry.account_code === "6100" && Number(entry.debit_kobo) === 250) &&
          (transferFeeJournal ?? []).some((entry: any) => entry.account_code === "1000" && Number(entry.credit_kobo) === 250),
          JSON.stringify(transferFeeJournal));
        const { data: duplicateOutcome } = await admin.rpc("record_payout_transfer_result", {
          p_attempt_id: prepared.attempt_id,
          p_provider_status: "success",
          p_provider_data: {
            reference: prepared.transfer_reference,
            amount: Number(prepared.amount_kobo),
            currency: prepared.currency,
            status: "success",
            transfer_code: "TRF_TEST_PAYOUT_1",
            fee_charged: 250,
            fees_breakdown: null,
          },
          p_actor_user_id: payoutChecker.profileId,
        });
        const { count: duplicateLedgerCount } = await admin.from("financial_ledger_entries")
          .select("id", { count: "exact", head: true })
          .eq("source_type", "payout_execution").eq("source_id", payoutId);
        const { count: duplicateTransferFeeCount } = await admin.from("financial_ledger_entries")
          .select("id", { count: "exact", head: true })
          .eq("source_type", "paystack_transfer_fee_expense").eq("source_id", prepared.attempt_id);
        check("duplicate success webhook does not duplicate payout or fee journal lines",
          duplicateOutcome === "already_executed" && duplicateLedgerCount === 2 && duplicateTransferFeeCount === 2,
          `outcome=${duplicateOutcome}, payoutLines=${duplicateLedgerCount}, feeLines=${duplicateTransferFeeCount}`);

        const { data: reversalOutcome, error: reversalError } = await admin.rpc("record_payout_transfer_result", {
          p_attempt_id: prepared.attempt_id,
          p_provider_status: "reversed",
          p_provider_data: {
            reference: prepared.transfer_reference,
            amount: Number(prepared.amount_kobo),
            currency: prepared.currency,
            status: "reversed",
            transfer_code: "TRF_TEST_PAYOUT_1",
            fee_charged: 250,
            fees_breakdown: null,
          },
          p_actor_user_id: payoutChecker.profileId,
        });
        const { data: reversedPayout } = await admin.from("payout_requests")
          .select("status,transfer_status,executed_at,executed_by,ledger_transaction_id")
          .eq("id", payoutId).single();
        check("Paystack reversal restores approved payout reservation",
          !reversalError && reversalOutcome === "reversed" &&
          reversedPayout?.status === "approved" && reversedPayout.transfer_status === "reversed" &&
          !reversedPayout.executed_at && !reversedPayout.executed_by,
          `outcome=${reversalOutcome}, payout=${JSON.stringify(reversedPayout)}`);
        const { data: reversalLedger } = await admin.from("financial_ledger_entries")
          .select("account_code,debit_kobo,credit_kobo,reversal_of_id")
          .eq("source_type", "payout_execution_reversal").eq("source_id", payoutId);
        const reversalDebit = (reversalLedger ?? []).reduce((sum, entry) => sum + Number(entry.debit_kobo), 0);
        const reversalCredit = (reversalLedger ?? []).reduce((sum, entry) => sum + Number(entry.credit_kobo), 0);
        check("transfer reversal posts a balanced immutable reversal pair",
          reversalLedger?.length === 2 && reversalDebit === 100000 && reversalCredit === 100000 &&
          reversalLedger.every(entry => !!entry.reversal_of_id),
          JSON.stringify({ entries: reversalLedger, reversalDebit, reversalCredit }));

        const { data: duplicateReversal } = await admin.rpc("record_payout_transfer_result", {
          p_attempt_id: prepared.attempt_id,
          p_provider_status: "reversed",
          p_provider_data: {
            reference: prepared.transfer_reference,
            amount: Number(prepared.amount_kobo),
            currency: prepared.currency,
            status: "reversed",
            transfer_code: "TRF_TEST_PAYOUT_1",
            fee_charged: 250,
            fees_breakdown: null,
          },
          p_actor_user_id: payoutChecker.profileId,
        });
        const { count: reversalCount } = await admin.from("financial_ledger_entries")
          .select("id", { count: "exact", head: true })
          .eq("source_type", "payout_execution_reversal").eq("source_id", payoutId);
        check("duplicate reversal webhook does not duplicate reversal entries",
          duplicateReversal === "already_reversed" && reversalCount === 2,
          `outcome=${duplicateReversal}, reversalLines=${reversalCount}`);

        const { data: retryAfterReversal, error: retryAfterReversalError } = await admin.rpc("prepare_payout_transfer", {
          p_payout_id: payoutId,
          p_actor_user_id: payoutChecker.profileId,
        });
        const reversedRetry = Array.isArray(retryAfterReversal) ? retryAfterReversal[0] : retryAfterReversal;
        check("reversed payout can be retried with a new reference",
          !retryAfterReversalError && !!reversedRetry?.attempt_id &&
          reversedRetry.transfer_reference !== prepared.transfer_reference,
          retryAfterReversalError?.message ?? JSON.stringify(reversedRetry));
        if (reversedRetry?.attempt_id) {
          const { data: finalOutcome, error: finalError } = await admin.rpc("record_payout_transfer_result", {
            p_attempt_id: reversedRetry.attempt_id,
            p_provider_status: "success",
            p_provider_data: {
              reference: reversedRetry.transfer_reference,
              amount: Number(reversedRetry.amount_kobo),
              currency: reversedRetry.currency,
              status: "success",
              transfer_code: "TRF_TEST_PAYOUT_RETRY_AFTER_REVERSAL",
            fee_charged: 250,
            fees_breakdown: null,
            },
            p_actor_user_id: payoutChecker.profileId,
          });
          check("retry after reversal executes payout again", !finalError && finalOutcome === "executed",
            finalError?.message ?? String(finalOutcome));
          const { data: retryTransferFeeJournal } = await admin.from("financial_ledger_entries")
            .select("transaction_id,account_code,debit_kobo,credit_kobo")
            .eq("source_type", "paystack_transfer_fee_expense").eq("source_id", reversedRetry.attempt_id);
          check("new transfer attempt records its own provider fee exactly once",
            retryTransferFeeJournal?.length === 2 &&
            new Set((retryTransferFeeJournal ?? []).map((entry: any) => entry.transaction_id)).size === 1 &&
            (retryTransferFeeJournal ?? []).reduce((sum: number, entry: any) => sum + Number(entry.debit_kobo), 0) === 250 &&
            (retryTransferFeeJournal ?? []).reduce((sum: number, entry: any) => sum + Number(entry.credit_kobo), 0) === 250,
            JSON.stringify(retryTransferFeeJournal));
          const { data: retriedPayout } = await admin.from("payout_requests")
            .select("status,transfer_status,ledger_transaction_id").eq("id", payoutId).single();
          const { data: retriedJournal } = await admin.from("financial_ledger_entries")
            .select("id,transaction_id,debit_kobo,credit_kobo")
            .eq("source_type", "payout_execution").eq("source_id", payoutId)
            .eq("transaction_id", retriedPayout?.ledger_transaction_id);
          check("successful retry points payout to the new execution journal",
            retriedPayout?.status === "executed" && retriedPayout.transfer_status === "success" &&
            retriedJournal?.length === 2 &&
            retriedJournal.reduce((sum, entry) => sum + Number(entry.debit_kobo), 0) === 100000 &&
            retriedJournal.reduce((sum, entry) => sum + Number(entry.credit_kobo), 0) === 100000,
            JSON.stringify({ payout: retriedPayout, journal: retriedJournal }));

          const retryReversal = await admin.rpc("record_payout_transfer_result", {
            p_attempt_id: reversedRetry.attempt_id,
            p_provider_status: "reversed",
            p_provider_data: {
              reference: reversedRetry.transfer_reference,
              amount: Number(reversedRetry.amount_kobo),
              currency: reversedRetry.currency,
              status: "reversed",
              transfer_code: "TRF_TEST_PAYOUT_RETRY_AFTER_REVERSAL",
            fee_charged: 250,
            fees_breakdown: null,
            },
            p_actor_user_id: payoutChecker.profileId,
          });
          const { data: secondReversalLedger } = await admin.from("financial_ledger_entries")
            .select("debit_kobo,credit_kobo,reversal_of_id")
            .eq("source_type", "payout_execution_reversal").eq("source_id", payoutId);
          check("a retried successful transfer can itself be reversed",
            !retryReversal.error && retryReversal.data === "reversed" &&
            secondReversalLedger?.length === 4 &&
            secondReversalLedger.reduce((sum, entry) => sum + Number(entry.debit_kobo), 0) === 200000 &&
            secondReversalLedger.reduce((sum, entry) => sum + Number(entry.credit_kobo), 0) === 200000 &&
            secondReversalLedger.every(entry => !!entry.reversal_of_id),
            JSON.stringify({ outcome: retryReversal.data, error: retryReversal.error?.message, entries: secondReversalLedger }));

          const staleOldReversal = await admin.rpc("record_payout_transfer_result", {
            p_attempt_id: prepared.attempt_id,
            p_provider_status: "reversed",
            p_provider_data: {
              reference: prepared.transfer_reference,
              amount: Number(prepared.amount_kobo),
              currency: prepared.currency,
              status: "reversed",
              transfer_code: "TRF_TEST_PAYOUT_1",
            fee_charged: 250,
            fees_breakdown: null,
            },
            p_actor_user_id: payoutChecker.profileId,
          });
          const { count: afterStaleReversalCount } = await admin.from("financial_ledger_entries")
            .select("id", { count: "exact", head: true })
            .eq("source_type", "payout_execution_reversal").eq("source_id", payoutId);
          check("late duplicate reversal from an older attempt is harmless",
            !staleOldReversal.error && staleOldReversal.data === "already_reversed" &&
            afterStaleReversalCount === 4,
            `outcome=${staleOldReversal.data}, reversalLines=${afterStaleReversalCount}`);
        }

        const { data: transferFeeChecks, error: transferFeeCheckError } = await admin.rpc("run_paystack_transfer_fee_reconciliation");
        const transferFeeIssueCount = (transferFeeChecks ?? []).reduce(
          (sum: number, row: any) => sum + Number(row.issue_count ?? 0), 0,
        );
        check("transfer fee reconciliation reports no unbalanced or missing fee journals",
          !transferFeeCheckError && transferFeeIssueCount === 0,
          transferFeeCheckError?.message ?? JSON.stringify(transferFeeChecks));

        const transferClaimRef = `NL-TRANSFER-WEBHOOK-${Date.now()}`;
        const transferClaims = await Promise.all([
          admin.rpc("claim_paystack_webhook", {
            p_event_type: "transfer.reversed",
            p_reference: transferClaimRef,
            p_raw_payload: { event: "transfer.reversed", data: { reference: transferClaimRef } },
          }),
          admin.rpc("claim_paystack_webhook", {
            p_event_type: "transfer.reversed",
            p_reference: transferClaimRef,
            p_raw_payload: { event: "transfer.reversed", data: { reference: transferClaimRef } },
          }),
        ]);
        const claimedRows = transferClaims.map(result => {
          const rows = Array.isArray(result.data) ? result.data : result.data ? [result.data] : [];
          return rows[0];
        });
        check("transfer webhook claim serializes concurrent duplicate deliveries",
          transferClaims.every(result => !result.error) && claimedRows.filter(row => row?.claimed === true).length === 1,
          JSON.stringify({ errors: transferClaims.map(result => result.error?.message), claims: claimedRows }));
      }
    }

    // =========================================================================
    console.log("\n=== F. Rejection releases reservation ===");
    // Create another payout + reject it
    const rPayout2 = await req("POST", "/api/v1/landlord/finance/payouts", cLandlord, { amount_kobo: 50000, bank_account_ref: payoutBank?.id });
    const payout2Id = (rPayout2.json as { data?: { payout_id: string } }).data?.payout_id;
    if (payout2Id) {
      const rReject = await req("POST", `/api/v1/admin/finance/payouts/${payout2Id}/reject`, cChecker, { reason: "Insufficient documentation" });
      check("authorized checker rejects payout → 200", rReject.status === 200, `got ${rReject.status}`);

      // Verify balance is restored (available increases)
      const rBalanceAfter = await req("GET", "/api/v1/landlord/finance/overview", cLandlord);
      const balanceAfter = (rBalanceAfter.json as { data?: { available_kobo: number } }).data;
      check("available balance restored after rejection", (balanceAfter?.available_kobo ?? 0) >= (balance?.available_kobo ?? 0) - 100000, `before=${balance?.available_kobo} after=${balanceAfter?.available_kobo}`);
    }

    // =========================================================================
    // =========================================================================
    console.log("\n=== G. Failed transfer retry and ledger reconciliation ===");
    const rPayout3 = await req("POST", "/api/v1/landlord/finance/payouts", cLandlord, {
      amount_kobo: 50000,
      bank_account_ref: payoutBank?.id,
      notes: "Transfer retry regression",
    });
    const payout3Id = (rPayout3.json as { data?: { payout_id?: string } }).data?.payout_id;
    check("third payout fixture requested", rPayout3.status === 200 && !!payout3Id, `status=${rPayout3.status}, body=${JSON.stringify(rPayout3.json)}`);
    if (payout3Id) {
      const approve3 = await req("POST", `/api/v1/admin/finance/payouts/${payout3Id}/approve`, cChecker, {});
      check("checker approves retry fixture", approve3.status === 200, `status=${approve3.status}`);
      const { data: prepared1, error: prepare1Error } = await admin.rpc("prepare_payout_transfer", {
        p_payout_id: payout3Id, p_actor_user_id: payoutChecker.profileId,
      });
      const attempt1 = Array.isArray(prepared1) ? prepared1[0] : prepared1;
      check("first transfer attempt is prepared", !prepare1Error && !!attempt1?.attempt_id, prepare1Error?.message ?? "");
      if (attempt1?.attempt_id) {
        const { data: failedOutcome, error: failedError } = await admin.rpc("record_payout_transfer_result", {
          p_attempt_id: attempt1.attempt_id,
          p_provider_status: "failed",
          p_provider_data: {
            reference: attempt1.transfer_reference, amount: Number(attempt1.amount_kobo),
            currency: attempt1.currency, status: "failed", failure_reason: "Insufficient Paystack test balance",
          },
          p_actor_user_id: payoutChecker.profileId,
        });
        const { data: afterFailed } = await admin.from("payout_requests")
          .select("status,transfer_status").eq("id", payout3Id).single();
        check("failed transfer keeps payout approved and reserved",
          !failedError && failedOutcome === "failed" &&
          afterFailed?.status === "approved" && afterFailed.transfer_status === "failed",
          `outcome=${failedOutcome}, error=${failedError?.message ?? "none"}, state=${JSON.stringify(afterFailed)}`);

        const { data: prepared2, error: prepare2Error } = await admin.rpc("prepare_payout_transfer", {
          p_payout_id: payout3Id, p_actor_user_id: payoutChecker.profileId,
        });
        const attempt2 = Array.isArray(prepared2) ? prepared2[0] : prepared2;
        check("retry creates a new transfer reference after definitive failure",
          !prepare2Error && !!attempt2?.attempt_id && attempt2.transfer_reference !== attempt1.transfer_reference,
          prepare2Error?.message ?? JSON.stringify({ first: attempt1.transfer_reference, second: attempt2?.transfer_reference }));
        if (attempt2?.attempt_id) {
          const { data: retryOutcome, error: retryError } = await admin.rpc("record_payout_transfer_result", {
            p_attempt_id: attempt2.attempt_id,
            p_provider_status: "success",
            p_provider_data: {
              reference: attempt2.transfer_reference, amount: Number(attempt2.amount_kobo),
              currency: attempt2.currency, status: "success", transfer_code: "TRF_TEST_PAYOUT_RETRY",
            },
            p_actor_user_id: payoutChecker.profileId,
          });
          check("retry success executes payout", !retryError && retryOutcome === "executed",
            retryError?.message ?? String(retryOutcome));
          const { data: retryLedger } = await admin.from("financial_ledger_entries")
            .select("debit_kobo,credit_kobo").eq("source_type", "payout_execution").eq("source_id", payout3Id);
          check("retry execution records one balanced double-entry pair",
            retryLedger?.length === 2 &&
            retryLedger.reduce((sum, entry) => sum + Number(entry.debit_kobo), 0) === 50000 &&
            retryLedger.reduce((sum, entry) => sum + Number(entry.credit_kobo), 0) === 50000,
            JSON.stringify(retryLedger));

          const staleFailedAttemptReversal = await admin.rpc("record_payout_transfer_result", {
            p_attempt_id: attempt1.attempt_id,
            p_provider_status: "reversed",
            p_provider_data: {
              reference: attempt1.transfer_reference,
              amount: Number(attempt1.amount_kobo),
              currency: attempt1.currency,
              status: "reversed",
            },
            p_actor_user_id: payoutChecker.profileId,
          });
          const { data: payoutAfterStaleEvent } = await admin.from("payout_requests")
            .select("status,transfer_status,ledger_transaction_id").eq("id", payout3Id).single();
          const { count: payout3ReversalLines } = await admin.from("financial_ledger_entries")
            .select("id", { count: "exact", head: true })
            .eq("source_type", "payout_execution_reversal").eq("source_id", payout3Id);
          check("late reversal for a definitively failed attempt cannot reverse the successful retry",
            !staleFailedAttemptReversal.error &&
            staleFailedAttemptReversal.data === "stale_reversal_ignored" &&
            payoutAfterStaleEvent?.status === "executed" &&
            payoutAfterStaleEvent.transfer_status === "success" &&
            payout3ReversalLines === 0,
            JSON.stringify({ outcome: staleFailedAttemptReversal.data, error: staleFailedAttemptReversal.error?.message, payout: payoutAfterStaleEvent, reversalLines: payout3ReversalLines }));
          // Re-open after a verified success, then deliver the provider's
          // reversal before the local success callback has committed for the
          // new attempt. A delayed success callback must not resurrect it.
          const reopenAfterRetry = await admin.rpc("record_payout_transfer_result", {
            p_attempt_id: attempt2.attempt_id,
            p_provider_status: "reversed",
            p_provider_data: {
              reference: attempt2.transfer_reference,
              amount: Number(attempt2.amount_kobo),
              currency: attempt2.currency,
              status: "reversed",
              transfer_code: "TRF_TEST_PAYOUT_RETRY",
              fee_charged: 250,
              fees_breakdown: null,
            },
            p_actor_user_id: payoutChecker.profileId,
          });
          check("verified retry reversal reopens payout before race fixture",
            !reopenAfterRetry.error && reopenAfterRetry.data === "reversed",
            reopenAfterRetry.error?.message ?? String(reopenAfterRetry.data));

          const { data: prepared3, error: prepare3Error } = await admin.rpc("prepare_payout_transfer", {
            p_payout_id: payout3Id,
            p_actor_user_id: payoutChecker.profileId,
          });
          const attempt3 = Array.isArray(prepared3) ? prepared3[0] : prepared3;
          check("new attempt prepared for reversal-before-success race",
            !prepare3Error && !!attempt3?.attempt_id,
            prepare3Error?.message ?? JSON.stringify(attempt3));
          if (attempt3?.attempt_id) {
            const { data: earlyReversal, error: earlyReversalError } = await admin.rpc("record_payout_transfer_result", {
              p_attempt_id: attempt3.attempt_id,
              p_provider_status: "reversed",
              p_provider_data: {
                reference: attempt3.transfer_reference,
                amount: Number(attempt3.amount_kobo),
                currency: attempt3.currency,
                status: "reversed",
                transfer_code: "TRF_TEST_PAYOUT_REVERSED_BEFORE_SUCCESS",
                fee_charged: 250,
                fees_breakdown: null,
              },
              p_actor_user_id: payoutChecker.profileId,
            });
            check("provider reversal before local success is persisted without an execution journal",
              !earlyReversalError && earlyReversal === "reversed_before_local_success",
              earlyReversalError?.message ?? String(earlyReversal));

            const { data: lateSuccess, error: lateSuccessError } = await admin.rpc("record_payout_transfer_result", {
              p_attempt_id: attempt3.attempt_id,
              p_provider_status: "success",
              p_provider_data: {
                reference: attempt3.transfer_reference,
                amount: Number(attempt3.amount_kobo),
                currency: attempt3.currency,
                status: "success",
                transfer_code: "TRF_TEST_PAYOUT_REVERSED_BEFORE_SUCCESS",
                fee_charged: 250,
                fees_breakdown: null,
              },
              p_actor_user_id: payoutChecker.profileId,
            });
            const { data: racePayout } = await admin.from("payout_requests")
              .select("status,transfer_status").eq("id", payout3Id).single();
            const { count: raceExecutionLines } = await admin.from("financial_ledger_entries")
              .select("id", { count: "exact", head: true })
              .eq("source_type", "payout_execution").eq("source_id", payout3Id);
            const { data: raceAttempt } = await admin.from("payout_transfer_attempts")
              .select("status").eq("id", attempt3.attempt_id).single();
            check("delayed success cannot resurrect a reversed attempt",
              !lateSuccessError && lateSuccess === "stale_event_ignored" &&
              racePayout?.status === "approved" && racePayout.transfer_status === "reversed" &&
              raceAttempt?.status === "reversed" && raceExecutionLines === 2,
              JSON.stringify({ outcome: lateSuccess, error: lateSuccessError?.message,
                payout: racePayout, attempt: raceAttempt, executionLines: raceExecutionLines }));
          }

        }
      }
    }

    console.log("\n=== G. Reconciliation ===");
    const rRecon = await req("GET", "/api/v1/admin/finance/reconciliation", cFin);
    check("finance_admin GET reconciliation → 200", rRecon.status === 200);
    const reconData = (rRecon.json as { data?: { counts?: { total_exceptions: number } } }).data;
    check("reconciliation returns aggregate exception count", typeof reconData?.counts?.total_exceptions === "number");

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

    // These fixtures deliberately remain in this disposable local database:
    // immutable ledger entries must never be deleted to make an integration test
    // look clean. The whole local Supabase instance is discarded after CI.

  }

  console.log(`\n==== PHASE 8 FINANCIAL RESULT: ${P} passed, ${F} failed ====`);
  return F === 0;
}

main().then((ok) => process.exit(ok ? 0 : 1)).catch((e) => { console.error(e); process.exit(1); });
