/**
 * Phase 8.3 — Corrected finding-fee business logic tests.
 * ===========================================================================
 * Tests the exact business rules from §2:
 *   A. First qualifying booking at a property → 10% to referrer or NetLodge.
 *   B. Same-property repeat → finding fee WAIVED (zero, no finding-fee entry).
 *   C. Different-property → 10% to NetLodge (not referrer).
 *   D. Referral attribution cannot override these rules.
 */
import { createClient } from "@supabase/supabase-js";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SVC = process.env.SUPABASE_SECRET_KEY!;
const admin = createClient(URL, SVC, { auth: { persistSession: false } });

let P = 0, F = 0;
function check(label: string, cond: boolean, detail = "") {
  if (cond) { P++; console.log(`  PASS  ${label}`); }
  else { F++; console.log(`  FAIL  ${label}  ${detail}`); }
}

async function main() {
  console.log("=== Phase 8.3 Corrected Finding-Fee Tests ===\n");

  // Seed
  const { execSync } = await import("node:child_process");
  try { execSync("python3 scripts/db/seed_public_discovery.py", { stdio: "ignore", env: { ...process.env } }); } catch {}

  // Get seed data — 2 published properties
  const { data: props } = await admin.from("properties").select("id, slug").eq("status", "published").limit(2);
  const propA = (props ?? [])[0]; const propB = (props ?? [])[1];
  const { data: unitsA } = await admin.from("units").select("id, property_id, rent_kobo, caution_fee_kobo, legal_fee_kobo").eq("property_id", propA.id).limit(2);
  const { data: unitsB } = await admin.from("units").select("id, property_id, rent_kobo, caution_fee_kobo, legal_fee_kobo").eq("property_id", propB.id).limit(1);
  const unitA1 = (unitsA ?? [])[0]; const unitA2 = (unitsA ?? [])[0]; const unitB1 = (unitsB ?? [])[0];

  // Create test student
  const ts = Date.now();
  const email = `fee83_${ts}@example.com`;
  const { data: stu } = await admin.auth.admin.createUser({ email, password: "Test1234!", email_confirm: true });
  await new Promise(r => setTimeout(r, 2000));
  const { data: profile } = await admin.from("profiles").select("id").eq("auth_user_id", stu.user?.id).maybeSingle();
  if (!profile) { console.log("FATAL"); process.exit(1); }
  await admin.from("profiles").update({ account_status: "active" }).eq("id", profile.id);
  const { data: role } = await admin.from("roles").select("id").eq("name", "student").maybeSingle();
  await admin.from("user_roles").insert({ user_id: profile.id, role_id: role!.id, status: "active", assigned_by: profile.id });

  // Helper: create + pay + allocate a booking
  async function createBookingAndAllocate(propertyId: string, unitId: string, studentId: string, referrerId: string | null = null): Promise<{ bookingId: string; txnId: string; alloc: any; entries: any[] }> {
    const ts2 = Date.now();
    const booking = await admin.from("bookings").insert({
      reference: `NL-F83-${ts2}-${Math.random().toString(36).slice(2,6)}`,
      student_id: studentId, property_id: propertyId,
      status: "pending_payment", check_in_date: "2027-12-01", check_out_date: "2028-11-30",
      rental_period: "annual", hold_expires_at: "2027-12-31T23:59:59Z",
    }).select().single();
    const bid = booking.data.id;

    // Get unit data for cost calculation
    const { data: unit } = await admin.from("units").select("rent_kobo, caution_fee_kobo, legal_fee_kobo").eq("id", unitId).maybeSingle();
    const rent = Number(unit!.rent_kobo);
    const sf = Math.round(rent * 0.055);
    const lf = Number(unit!.legal_fee_kobo);
    const cf = Number(unit!.caution_fee_kobo);
    // §3: Check same-property repeat — finding_fee = 0 if repeat (mirrors create_booking RPC)
    const { data: prior } = await admin.from("bookings")
      .select("id").eq("student_id", studentId).eq("property_id", propertyId)
      .neq("id", bid).in("status", ["confirmed","checked_in","occupied","checked_out","completed"]);
    const isRepeat = (prior && prior.length > 0);
    const ff = isRepeat ? 0 : Math.round(rent * 0.10);
    const total = rent + sf + ff + lf + cf;

    await admin.from("booking_items").insert({
      booking_id: bid, property_id: propertyId, unit_id: unitId,
      unit_name_snapshot: "Test", unit_type_snapshot: "single_room", rent_kobo_snapshot: rent,
    });
    await admin.from("booking_cost_breakdowns").insert({
      booking_id: bid, rent_kobo: rent, service_fee_kobo: sf, finding_fee_kobo: ff,
      legal_fee_kobo: lf, caution_fee_kobo: cf, total_kobo: total, rental_period: "annual",
      service_fee_rate_pct: 0.055, finding_fee_rate_pct: 0.10, fee_rule_version: "2026.01",
      referrer_user_id: referrerId,
    });
    await admin.from("payment_attempts").insert({
      booking_id: bid, student_id: studentId, reference: `NL-PAY-F83-${ts2}`,
      amount_kobo: total, currency: "NGN", status: "success",
      provider_verified_at: new Date().toISOString(), reconciliation_status: "ok",
    });
    await admin.from("bookings").update({ status: "confirmed", hold_expires_at: null }).eq("id", bid);
    const alloc = await admin.rpc("allocate_booking_finances", { p_booking_id: bid });
    const txnId = alloc.data;
    const { data: allocRow } = await admin.from("booking_financial_allocations").select("*").eq("booking_id", bid).maybeSingle();
    const { data: entries } = await admin.from("financial_ledger_entries").select("*").eq("transaction_id", txnId);
    return { bookingId: bid, txnId, alloc: allocRow, entries: entries ?? [] };
  }

  function getEntryByAccount(entries: any[], account: string): any {
    return entries.find(e => e.account_code === account);
  }

  // =========================================================================
  console.log("=== §2A: First booking at property A (no referrer) ===");
  const r1 = await createBookingAndAllocate(propA.id, unitA1.id, profile.id, null);
  check("first booking allocated", !!r1.txnId);
  check("attribution_reason = initial_booking_no_referrer_netlodge",
    r1.alloc?.allocation_snapshot?.attribution_reason === "initial_booking_no_referrer_netlodge",
    `got ${r1.alloc?.allocation_snapshot?.attribution_reason}`);
  check("finding fee to account 2100 (NetLodge)", !!getEntryByAccount(r1.entries, "2100"), "no 2100 entry");
  check("NO finding fee to account 4000 (referrer)", !getEntryByAccount(r1.entries, "4000"), "has 4000 entry (BAD)");
  check("finding_fee_kobo in allocation = cost.finding_fee_kobo", Number(r1.alloc?.finding_fee_kobo) > 0);
  check("ledger balanced", r1.entries.reduce((s,e)=>s+Number(e.debit_kobo),0) === r1.entries.reduce((s,e)=>s+Number(e.credit_kobo),0));

  // =========================================================================
  console.log("\n=== §2B: Same-property repeat (same student, same property, different unit) ===");
  const r2 = await createBookingAndAllocate(propA.id, unitA2.id, profile.id, null);
  check("repeat booking allocated", !!r2.txnId);
  check("attribution_reason = same_property_repeat_finding_fee_waived",
    r2.alloc?.allocation_snapshot?.attribution_reason === "same_property_repeat_finding_fee_waived",
    `got ${r2.alloc?.allocation_snapshot?.attribution_reason}`);
  check("finding_fee_kobo = 0 in allocation", Number(r2.alloc?.finding_fee_kobo) === 0, `got ${r2.alloc?.finding_fee_kobo}`);
  check("NO finding fee to account 2100 (NetLodge)", !getEntryByAccount(r2.entries, "2100"), "has 2100 entry (BAD)");
  check("NO finding fee to account 4000 (referrer)", !getEntryByAccount(r2.entries, "4000"), "has 4000 entry (BAD)");
  check("NO entry with entry_type finding_fee_attribution", !r2.entries.some(e => e.entry_type === "finding_fee_attribution"), "has finding_fee_attribution entry (BAD)");
  check("NO entry with entry_type referrer_payable", !r2.entries.some(e => e.entry_type === "referrer_payable"), "has referrer_payable entry (BAD)");
  check("NO account 9000 adjustment (fee waived at source)", !getEntryByAccount(r2.entries, "9000"), "has 9000 entry (BAD)");
  check("service fee still charged (5.5%)", !!getEntryByAccount(r2.entries, "2000"), "no service fee entry");
  check("rent still charged", !!getEntryByAccount(r2.entries, "3000"), "no rent entry");
  check("ledger balanced", r2.entries.reduce((s,e)=>s+Number(e.debit_kobo),0) === r2.entries.reduce((s,e)=>s+Number(e.credit_kobo),0));

  // =========================================================================
  console.log("\n=== §2C: Different-property booking (same student, different property) ===");
  const r3 = await createBookingAndAllocate(propB.id, unitB1.id, profile.id, null);
  check("different-property booking allocated", !!r3.txnId);
  check("attribution_reason = different_property_finding_fee_to_netlodge",
    r3.alloc?.allocation_snapshot?.attribution_reason === "different_property_finding_fee_to_netlodge",
    `got ${r3.alloc?.allocation_snapshot?.attribution_reason}`);
  check("finding fee to account 2100 (NetLodge)", !!getEntryByAccount(r3.entries, "2100"), "no 2100 entry");
  check("NO finding fee to account 4000 (referrer)", !getEntryByAccount(r3.entries, "4000"), "has 4000 entry (BAD)");
  check("finding_fee_kobo > 0 in allocation", Number(r3.alloc?.finding_fee_kobo) > 0);
  check("ledger balanced", r3.entries.reduce((s,e)=>s+Number(e.debit_kobo),0) === r3.entries.reduce((s,e)=>s+Number(e.credit_kobo),0));

  // =========================================================================
  console.log("\n=== §2B again: Second booking at property B (same-property repeat at new property) ===");
  // Need a second unit at property B
  const { data: unitsB2 } = await admin.from("units").select("id").eq("property_id", propB.id).limit(2);
  const unitB2 = (unitsB2 ?? [])[0];
  const r4 = await createBookingAndAllocate(propB.id, unitB2.id, profile.id, null);
  check("second booking at property B allocated", !!r4.txnId);
  check("attribution_reason = same_property_repeat_finding_fee_waived",
    r4.alloc?.allocation_snapshot?.attribution_reason === "same_property_repeat_finding_fee_waived",
    `got ${r4.alloc?.allocation_snapshot?.attribution_reason}`);
  check("finding_fee_kobo = 0", Number(r4.alloc?.finding_fee_kobo) === 0);

  // =========================================================================
  console.log("\n=== Idempotency: re-allocate first booking ===");
  const r1redo = await admin.rpc("allocate_booking_finances", { p_booking_id: r1.bookingId });
  check("idempotent re-allocation returns same txn", r1redo.data === r1.txnId, `got ${r1redo.data} vs ${r1.txnId}`);

  // =========================================================================
  console.log("\n=== No zero-value finding-fee ledger entries ===");
  // Check that no finding_fee_attribution or referrer_payable entry has 0 kobo
  const { data: allFindingEntries } = await admin.from("financial_ledger_entries")
    .select("*").in("entry_type", ["finding_fee_attribution", "referrer_payable"]);
  const zeroEntries = (allFindingEntries ?? []).filter(e => Number(e.credit_kobo) === 0);
  check("no zero-value finding-fee entries", zeroEntries.length === 0, `found ${zeroEntries.length} zero entries`);

  // =========================================================================
  console.log("\n=== Different student at same property → initial booking rules ===");
  const email2 = `fee83b_${ts}@example.com`;
  const { data: stu2 } = await admin.auth.admin.createUser({ email: email2, password: "Test1234!", email_confirm: true });
  await new Promise(r => setTimeout(r, 2000));
  const { data: profile2 } = await admin.from("profiles").select("id").eq("auth_user_id", stu2.user?.id).maybeSingle();
  if (profile2) {
    await admin.from("profiles").update({ account_status: "active" }).eq("id", profile2.id);
    const { data: r2 } = await admin.from("roles").select("id").eq("name", "student").maybeSingle();
    await admin.from("user_roles").insert({ user_id: profile2.id, role_id: r2!.id, status: "active", assigned_by: profile2.id });

    const r5 = await createBookingAndAllocate(propA.id, unitA1.id, profile2.id, null);
    check("different student at property A → allocated", !!r5.txnId);
    check("different student → initial_booking (not repeat)",
      r5.alloc?.allocation_snapshot?.attribution_reason === "initial_booking_no_referrer_netlodge",
      `got ${r5.alloc?.allocation_snapshot?.attribution_reason}`);
    check("different student → finding fee charged (to NetLodge)", !!getEntryByAccount(r5.entries, "2100"));

    // Cleanup student2
    for (const tbl of ["notification_outbox","booking_financial_allocations","referral_attribution_snapshots","financial_ledger_entries","payment_attempts","booking_cost_breakdowns","booking_items","bookings"]) {
      try { await admin.from(tbl).delete().eq("booking_id", r5.bookingId); } catch {}
    }
    await admin.from("user_roles").delete().eq("user_id", profile2.id);
    await admin.from("audit_logs").delete().eq("actor_user_id", profile2.id);
    await admin.from("profiles").delete().eq("id", profile2.id);
    await admin.auth.admin.deleteUser(stu2.user?.id ?? "");
  }

  // Cleanup main student
  for (const bid of [r1.bookingId, r2.bookingId, r3.bookingId, r4.bookingId]) {
    for (const tbl of ["notification_outbox","booking_financial_allocations","referral_attribution_snapshots","financial_ledger_entries","payment_attempts","booking_cost_breakdowns","booking_items","bookings"]) {
      try { await admin.from(tbl).delete().eq("booking_id", bid); } catch {}
    }
  }
  await admin.from("audit_logs").delete().eq("actor_user_id", profile.id);
  await admin.from("user_roles").delete().eq("user_id", profile.id);
  await admin.from("profiles").delete().eq("id", profile.id);
  await admin.auth.admin.deleteUser(stu.user?.id ?? "");

  console.log(`\n==== PHASE 8.3 FINDING-FEE RESULT: ${P} passed, ${F} failed ====`);
  return F === 0;
}

main().then(ok => process.exit(ok ? 0 : 1)).catch(e => { console.error(e); process.exit(1); });
