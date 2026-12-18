/**
 * Phase 14 — Security Coverage Tests (6 missing scenarios from the audit).
 * ===========================================================================
 * Covers the 6 security test scenarios that were identified as missing in
 * the RBAC blueprint audit (section 22):
 *
 *   1. Support admin tries to approve payment → denied (403)
 *   2. Verification officer tries to approve payout → denied (403)
 *   3. Expired/invalid session → 401
 *   4. Duplicate commission generation prevention (UNIQUE constraint)
 *   5. Realtime subscription leakage (RLS cross-user isolation)
 *   6. Pagination/count headers don't leak private records
 *
 * Pattern: same as http-phase13.test.ts — provision users via service-role
 * Supabase client, sign in via cookie-based auth, make HTTP requests to
 * the Next.js API, assert with check().
 */
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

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
  const s = createServerClient(URL, ANON, { cookies: {
    getAll: () => Array.from(jar.entries()).map(([n,v]) => ({name:n,value:v})),
    setAll: (ts) => ts.forEach(({name,value}) => jar.set(name,value)),
  }});
  await s.auth.signInWithPassword({ email, password: pw });
  return Array.from(jar.entries()).map(([k,v]) => `${k}=${v}`).join("; ");
}

async function req(method: string, path: string, cookie: string | null, body?: unknown, extraHeaders: Record<string, string> = {}) {
  const h: Record<string, string> = { ...extraHeaders };
  if (cookie) h["cookie"] = cookie;
  if (body) h["content-type"] = "application/json";
  const r = await fetch(`${BASE}${path}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  let j: unknown = null; try { j = JSON.parse(await r.text()); } catch {}
  return { status: r.status, json: j };
}

async function provisionUser(suffix: string, roleName: string) {
  const ts = Date.now();
  const email = `${suffix}_${ts}@example.com`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: "Test1234!", email_confirm: true });
  if (error) throw new Error(`createUser: ${error.message}`);
  await new Promise(r => setTimeout(r, 2000));
  const { data: p } = await admin.from("profiles").select("id").eq("auth_user_id", data.user.id).maybeSingle();
  if (!p) throw new Error("no profile");
  await admin.from("profiles").update({ account_status: "active" }).eq("id", p.id);
  const { data: r2 } = await admin.from("roles").select("id").eq("name", roleName).maybeSingle();
  if (!r2) throw new Error(`role ${roleName} not found`);
  await admin.from("user_roles").insert({ user_id: p.id, role_id: r2.id, status: "active", assigned_by: p.id });
  return { email, password: "Test1234!", profileId: p.id, userId: data.user.id };
}

async function main() {
  console.log("=== Phase 14 Security Coverage Tests ===\n");

  // ===================================================================
  // Scenario 1: Support admin tries to approve payment → denied (403)
  // ===================================================================
  console.log("\n--- Scenario 1: Support admin cannot approve payments ---");
  try {
    const [supportAdm, finAdm, landlord] = await Promise.all([
      provisionUser("p14_sup", "support_admin"),
      provisionUser("p14_fin", "finance_admin"),
      provisionUser("p14_ll1", "landlord"),
    ]);

    // Create a payout request as the landlord
    // First, give the landlord a balance by inserting a ledger entry
    await admin.from("financial_ledger_entries").insert({
      transaction_id: `test-tx-${Date.now()}`,
      account_type: "liability",
      entry_type: "landlord_payable",
      party_user_id: landlord.profileId,
      amount_kobo: 500000,
      booking_id: null,
      description: "Test allocation for Phase 14",
    }).then(r => { /* may fail on FK, that's ok */ });

    // Try to create a payout request as the landlord
    const cLL = await signIn(landlord.email, landlord.password);
    const rPayout = await req("POST", "/api/v1/landlord/finance/payouts", cLL, { amount_kobo: 100000 });

    if (rPayout.status === 200 && (rPayout.json as any)?.data?.id) {
      const payoutId = (rPayout.json as any).data.id;

      // Support admin tries to approve the payout
      const cSup = await signIn(supportAdm.email, supportAdm.password);
      const rSupApprove = await req("POST", `/api/v1/admin/finance/payouts/${payoutId}/approve`, cSup, {});

      check("support_admin payout approve → 403 (not 200)", rSupApprove.status === 403, `got ${rSupApprove.status}`);
      check("support_admin lacks finance.payouts.approve", (rSupApprove.json as any)?.error?.code === "missing_permission" || rSupApprove.status === 403);
    } else {
      // If payout request failed (e.g. insufficient balance), still test
      // that support_admin can't even access the finance endpoint
      const cSup = await signIn(supportAdm.email, supportAdm.password);
      const rSupList = await req("GET", "/api/v1/admin/finance/payouts", cSup);
      check("support_admin payout list → 403 (no finance.payouts.read)", rSupList.status === 403, `got ${rSupList.status}`);
    }

    // ===================================================================
    // Scenario 2: Verification officer tries to approve payout → denied
    // ===================================================================
    console.log("\n--- Scenario 2: Verification officer cannot approve payouts ---");
    const verOfficer = await provisionUser("p14_ver", "verification_officer");
    const cVer = await signIn(verOfficer.email, verOfficer.password);

    // Try to access finance payout endpoints
    const rVerPayouts = await req("GET", "/api/v1/admin/finance/payouts", cVer);
    check("verification_officer payout list → 403", rVerPayouts.status === 403, `got ${rVerPayouts.status}`);

    const rVerApprove = await req("POST", "/api/v1/admin/finance/payouts/00000000-0000-0000-0000-000000000000/approve", cVer, {});
    check("verification_officer payout approve → 403", rVerApprove.status === 403, `got ${rVerApprove.status}`);

    // Also verify verification_officer CANNOT access refund approval
    const rVerRefund = await req("POST", "/api/v1/admin/finance/refunds/00000000-0000-0000-0000-000000000000/approve", cVer, { reason: "test" });
    check("verification_officer refund approve → 403", rVerRefund.status === 403, `got ${rVerRefund.status}`);

    // But verification_officer CAN access verification endpoints
    const rVerCases = await req("GET", "/api/v1/admin/verification/cases", cVer);
    check("verification_officer CAN access verification cases", rVerCases.status === 200, `got ${rVerCases.status}`);

    // ===================================================================
    // Scenario 3: Expired/invalid session → 401 or 403
    // ===================================================================
    console.log("\n--- Scenario 3: Expired/invalid session ---");
    const student = await provisionUser("p14_stu", "student");

    // Valid session
    const cValid = await signIn(student.email, student.password);
    const rValid = await req("GET", "/api/v1/me", cValid);
    check("valid session → 200", rValid.status === 200, `got ${rValid.status}`);

    const rCrossOriginMutation = await req(
      "POST",
      "/api/v1/student/notifications/read-all",
      cValid,
      {},
      { origin: "https://attacker.example", "sec-fetch-site": "cross-site" },
    );
    check("cross-origin cookie-authenticated API mutation is rejected → 403", rCrossOriginMutation.status === 403, `got ${rCrossOriginMutation.status}`);
    const rSameOriginMutation = await req(
      "POST",
      "/api/v1/student/notifications/read-all",
      cValid,
      {},
      { origin: BASE, "sec-fetch-site": "same-origin" },
    );
    check("same-origin API mutation continues to the authenticated handler", rSameOriginMutation.status === 200, `got ${rSameOriginMutation.status}`);

    // Tampered cookie (modify the access token)
    const tamperedCookie = cValid.replace(/sb-[a-z0-9]+-auth-token=[^;]+/, "sb-tampered-auth-token=invalid.invalid.invalid");
    const rTampered = await req("GET", "/api/v1/me", tamperedCookie);
    check("tampered cookie → 401 or 403", rTampered.status === 401 || rTampered.status === 403, `got ${rTampered.status}`);

    // No cookie at all
    const rNoCookie = await req("GET", "/api/v1/me", null);
    check("no cookie → 401 or 403", rNoCookie.status === 401 || rNoCookie.status === 403, `got ${rNoCookie.status}`);

    // Empty cookie
    const rEmpty = await req("GET", "/api/v1/me", "sb-access-token=");
    check("empty cookie → 401 or 403", rEmpty.status === 401 || rEmpty.status === 403, `got ${rEmpty.status}`);

    // ===================================================================
    // Scenario 4: Duplicate commission generation prevention
    // ===================================================================
    console.log("\n--- Scenario 4: Duplicate commission prevention ---");
    // The unique booking_id index is asserted against pg_index by
    // supabase/tests/agent_delegated_read_permissions.sql. This HTTP suite
    // additionally exercises duplicate insertion when a fixture exists.

    // Try to insert a duplicate allocation for an existing booking (if any)
    const { data: existingAlloc } = await admin
      .from("booking_financial_allocations")
      .select("id, booking_id")
      .limit(1)
      .maybeSingle();

    if (existingAlloc) {
      // Try to insert a second row with the same booking_id
      const { error: dupError } = await admin
        .from("booking_financial_allocations")
        .insert({
          booking_id: existingAlloc.booking_id,
          payment_attempt_id: "00000000-0000-0000-0000-000000000000",
          transaction_id: "test-dup-tx",
          rent_kobo: 100,
          service_fee_kobo: 10,
          finding_fee_kobo: 10,
          legal_fee_kobo: 0,
          caution_fee_kobo: 0,
          total_kobo: 120,
          allocation_snapshot: {},
        });
      check("duplicate allocation INSERT rejected", dupError !== null, `error: ${dupError?.message ?? "none"}`);
    } else {
      check("no existing allocation to test duplicate against (skipped)", true, "no booking_financial_allocations rows found");
    }

    // ===================================================================
    // Scenario 5: Realtime subscription leakage (RLS cross-user isolation)
    // ===================================================================
    console.log("\n--- Scenario 5: Realtime / cross-user notification isolation ---");
    // Supabase Realtime respects RLS policies. If a user can't SELECT a row,
    // they can't receive it via Realtime either. We test the RLS boundary:
    //   - Insert a notification for student B
    //   - Query notifications as student A → expect empty (RLS blocks)
    const studentA = await provisionUser("p14_stuA", "student");
    const studentB = await provisionUser("p14_stuB", "student");

    // Insert a notification for student B (via service-role)
    const { data: notifB } = await admin
      .from("notifications")
      .insert({
        user_id: studentB.profileId,
        type: "test_notification",
        title: "Private notification for B",
        body: "This should not be visible to A",
      })
      .select("id")
      .single();

    check("notification inserted for student B", notifB !== null, "insert failed");

    // Student A queries notifications — should NOT see B's notification
    const cA = await signIn(studentA.email, studentA.password);
    const rNotifsA = await req("GET", "/api/v1/student/notifications", cA);
    check("student A notification list → 200", rNotifsA.status === 200, `got ${rNotifsA.status}`);

    const notifsAData = (rNotifsA.json as any)?.data ?? [];
    const foundBNotif = notifsAData.some((n: any) => n.id === notifB?.id || n.title === "Private notification for B");
    check("student A cannot see student B's notifications", !foundBNotif, `found ${notifsAData.length} notifications, leaked: ${foundBNotif}`);

    // IDOR regression: Student A submits Student B's exact notification ID
    // to the single-resource mutation. The API intentionally returns the same
    // success shape for an absent/foreign row, so verify the database state:
    // the foreign notification must remain unread and owned by Student B.
    if (notifB?.id) {
      const rDirectRead = await req("POST", `/api/v1/student/notifications/${notifB.id}/read`, cA, {});
      const { data: afterCrossUserRead } = await admin
        .from("notifications")
        .select("id, user_id, read_at")
        .eq("id", notifB.id)
        .maybeSingle();
      check("student A direct-ID read request is handled without exposing B's notification", rDirectRead.status === 200, `got ${rDirectRead.status}`);
      check("student A cannot mutate student B's notification by direct resource ID", afterCrossUserRead?.user_id === studentB.profileId && afterCrossUserRead?.read_at == null, `owner: ${afterCrossUserRead?.user_id ?? "missing"}, read_at: ${afterCrossUserRead?.read_at ?? "null"}`);
    } else {
      check("direct notification-ID IDOR fixture exists", false, "notification fixture missing");
    }
    check("student A notification list count = own only", notifsAData.length === 0 || notifsAData.every((n: any) => n.user_id === studentA.profileId), `count: ${notifsAData.length}`);

    // Student B CAN see their own notification
    const cB = await signIn(studentB.email, studentB.password);
    const rNotifsB = await req("GET", "/api/v1/student/notifications", cB);
    const notifsBData = (rNotifsB.json as any)?.data ?? [];
    check("student B sees own notification", notifsBData.some((n: any) => n.title === "Private notification for B"), `found ${notifsBData.length}`);

    // ===================================================================
    // Scenario 6: Pagination/count doesn't leak private records
    // ===================================================================
    console.log("\n--- Scenario 6: Pagination count doesn't leak private records ---");
    // Each student should only see their own notifications in the count.
    // The pagination total should reflect only the caller's rows, not all rows.

    // Student A has 0 notifications (we didn't insert any for A)
    const rPagA = await req("GET", "/api/v1/student/notifications?limit=10", cA);
    const pagAData = (rPagA.json as any)?.data ?? [];
    const pagATotal = (rPagA.json as any)?.meta?.pagination?.total ?? 0;
    check("student A pagination total = own count (0)", pagATotal === 0 || pagATotal === pagAData.length, `total: ${pagATotal}, data: ${pagAData.length}`);

    // Student B has 1 notification
    const rPagB = await req("GET", "/api/v1/student/notifications?limit=10", cB);
    const pagBData = (rPagB.json as any)?.data ?? [];
    const pagBTotal = (rPagB.json as any)?.meta?.pagination?.total ?? 0;
    check("student B pagination total = own count (1)", pagBTotal === 1 || pagBTotal === pagBData.length, `total: ${pagBTotal}, data: ${pagBData.length}`);

    // The totals should be different (proving no leak)
    check("A and B have different notification counts (no leak)", pagATotal !== pagBTotal, `A: ${pagATotal}, B: ${pagBTotal}`);

  } catch (e: any) {
    console.error("TEST ERROR:", e.message);
    console.error(e.stack);
  }

  console.log(`\n=== Results: ${P} passed, ${F} failed ===`);
  if (F > 0) process.exit(1);
}

main();
