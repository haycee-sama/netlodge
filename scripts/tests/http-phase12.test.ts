/**
 * Phase 12 — Finance & Risk Administration tests.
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

async function req(method: string, path: string, cookie: string | null, body?: unknown) {
  const h: Record<string, string> = {};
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
  await admin.from("user_roles").insert({ user_id: p.id, role_id: r2!.id, status: "active", assigned_by: p.id });
  return { email, password: "Test1234!", profileId: p.id, userId: data.user.id };
}

async function main() {
  console.log("=== Phase 12 Finance & Risk Administration Tests ===\n");
  try {
    const { execSync } = await import("node:child_process");
    execSync("python3 scripts/db/seed_public_discovery.py", { stdio: "ignore", env: { ...process.env } });
  } catch {}

  const [student, financeAdmin, riskAdmin, superAdmin] = await Promise.all([
    provisionUser("p12_stu", "student"),
    provisionUser("p12_fin", "finance_admin"),
    provisionUser("p12_risk", "risk_admin"),
    provisionUser("p12_sup", "super_admin"),
  ]);

  const cStu = await signIn(student.email, student.password);
  const cFin = await signIn(financeAdmin.email, student.password === "Test1234!" ? "Test1234!" : "Test1234!");
  const cRisk = await signIn(riskAdmin.email, "Test1234!");
  const cSuper = await signIn(superAdmin.email, "Test1234!");

  // =========================================================================
  console.log("=== A. Finance — Overview access ===");
  const rUnauth = await req("GET", "/api/v1/admin/finance/overview", null);
  check("unauthenticated finance overview → 401", rUnauth.status === 401, `got ${rUnauth.status}`);

  const rFinOverview = await req("GET", "/api/v1/admin/finance/overview", cFin);
  check("finance_admin GET overview → 200", rFinOverview.status === 200, `got ${rFinOverview.status}`);

  const rStuOverview = await req("GET", "/api/v1/admin/finance/overview", cStu);
  check("student cannot access finance overview → 403", rStuOverview.status === 403, `got ${rStuOverview.status}`);

  // =========================================================================
  console.log("\n=== B. Finance — Ledger access ===");
  const rLedger = await req("GET", "/api/v1/admin/finance/ledger", cFin);
  check("finance_admin GET ledger → 200", rLedger.status === 200, `got ${rLedger.status}`);

  const rStuLedger = await req("GET", "/api/v1/admin/finance/ledger", cStu);
  check("student cannot access ledger → 403", rStuLedger.status === 403, `got ${rStuLedger.status}`);

  // =========================================================================
  console.log("\n=== C. Finance — Transaction explorer ===");
  const rTransactions = await req("GET", "/api/v1/admin/finance/transactions", cFin);
  check("finance_admin GET transactions → 200", rTransactions.status === 200, `got ${rTransactions.status}`);

  const rStuTransactions = await req("GET", "/api/v1/admin/finance/transactions", cStu);
  check("student cannot access transactions → 403", rStuTransactions.status === 403, `got ${rStuTransactions.status}`);

  const rSearch = await req("GET", "/api/v1/admin/finance/transactions?search=NL", cFin);
  check("search transactions → 200", rSearch.status === 200, `got ${rSearch.status}`);

  // =========================================================================
  console.log("\n=== D. Finance — Payment exceptions ===");
  const rExceptions = await req("GET", "/api/v1/admin/finance/payment-exceptions", cFin);
  check("finance_admin GET payment-exceptions → 200", rExceptions.status === 200, `got ${rExceptions.status}`);
  const excData = (rExceptions.json as { data?: { counts?: { reconciliation_exceptions?: number } } }).data;
  check("exceptions response has counts", excData?.counts !== undefined, JSON.stringify(excData));

  // =========================================================================
  console.log("\n=== E. Finance — Reconciliation ===");
  const rRecon = await req("GET", "/api/v1/admin/finance/reconciliation", cFin);
  check("finance_admin GET reconciliation → 200", rRecon.status === 200, `got ${rRecon.status}`);

  const rStuRecon = await req("GET", "/api/v1/admin/finance/reconciliation", cStu);
  check("student cannot access reconciliation → 403", rStuRecon.status === 403, `got ${rStuRecon.status}`);

  // =========================================================================
  console.log("\n=== F. Payout controls — Maker-checker ===");
  const rPayouts = await req("GET", "/api/v1/admin/finance/payouts", cFin);
  check("finance_admin GET payouts → 200", rPayouts.status === 200, `got ${rPayouts.status}`);

  // Verify PAYOUTS_ENABLED=false
  const payoutsEnabled = process.env.PAYOUTS_ENABLED;
  check("PAYOUTS_ENABLED=false", payoutsEnabled === "false", `got ${payoutsEnabled}`);

  // =========================================================================
  console.log("\n=== G. Risk — Flag creation and investigation ===");
  const rRiskFlags = await req("GET", "/api/v1/admin/risk/flags", cRisk);
  check("risk_admin GET flags → 200", rRiskFlags.status === 200, `got ${rRiskFlags.status}`);

  const rStuRisk = await req("GET", "/api/v1/admin/risk/flags", cStu);
  check("student cannot access risk flags → 403", rStuRisk.status === 403, `got ${rStuRisk.status}`);

  // Create a risk flag
  const rCreateFlag = await req("POST", "/api/v1/admin/risk/flags", cRisk, {
    category: "payment_failure",
    severity: "medium",
    title: "Phase 12 test risk flag",
    description: "Repeated payment failures from a test account.",
    subject_type: "user",
    subject_id: student.profileId,
    evidence: { test: true, attempts: 5 },
  });
  check("risk_admin creates flag → 200", rCreateFlag.status === 200, `got ${rCreateFlag.status} ${JSON.stringify(rCreateFlag.json)}`);
  const flagId = (rCreateFlag.json as { data?: { flag_id: string } }).data?.flag_id;

  // View flag detail
  const rFlagDetail = await req("GET", `/api/v1/admin/risk/flags/${flagId}`, cRisk);
  check("risk_admin GET flag detail → 200", rFlagDetail.status === 200, `got ${rFlagDetail.status}`);

  // Add a public note
  const rAddNote = await req("POST", `/api/v1/admin/risk/flags/${flagId}/notes`, cRisk, {
    body: "Investigation in progress — reviewing payment history.",
    visibility: "public",
  });
  check("risk_admin adds public note → 200", rAddNote.status === 200, `got ${rAddNote.status}`);

  // Change status to investigating
  const rStatus = await req("POST", `/api/v1/admin/risk/flags/${flagId}/status`, cRisk, {
    new_status: "investigating",
    reason: "Starting investigation",
  });
  check("risk_admin sets investigating → 200", rStatus.status === 200, `got ${rStatus.status}`);

  // Resolve without reason → should fail
  const rResolveNoReason = await req("POST", `/api/v1/admin/risk/flags/${flagId}/status`, cRisk, {
    new_status: "resolved",
  });
  check("resolve without reason → 400", rResolveNoReason.status === 400, `got ${rResolveNoReason.status}`);

  // Resolve with reason
  const rResolve = await req("POST", `/api/v1/admin/risk/flags/${flagId}/status`, cRisk, {
    new_status: "resolved",
    reason: "Issue resolved — false positive after investigation.",
  });
  check("risk_admin resolves with reason → 200", rResolve.status === 200, `got ${rResolve.status}`);

  // Student cannot create flags
  const rStuCreateFlag = await req("POST", "/api/v1/admin/risk/flags", cStu, {
    category: "other", severity: "low", title: "test", description: "should fail", subject_type: "user",
  });
  check("student cannot create risk flag → 403", rStuCreateFlag.status === 403, `got ${rStuCreateFlag.status}`);

  // =========================================================================
  console.log("\n=== H. Risk — Supervisor access ===");
  const rSuperFlags = await req("GET", "/api/v1/admin/risk/flags", cSuper);
  check("super_admin GET risk flags → 200", rSuperFlags.status === 200, `got ${rSuperFlags.status}`);

  // =========================================================================
  console.log("\n=== I. Audit and notification integration ===");
  // Verify audit logs exist for the risk flag
  const { data: auditRows } = await admin.from("audit_logs")
    .select("action")
    .eq("resource_type", "risk_flag")
    .eq("resource_id", flagId || "");
  const auditActions = (auditRows ?? []).map(a => a.action);
  check("audit has risk.flag.created", auditActions.includes("risk.flag.created"), `actions=${auditActions.join(",")}`);
  check("audit has risk.flag.resolved", auditActions.includes("risk.flag.resolved"));

  // =========================================================================
  console.log("\n=== J. Cleanup ===");
  try {
    await admin.from("risk_notes").delete().eq("flag_id", flagId || "");
    await admin.from("risk_status_history").delete().eq("flag_id", flagId || "");
    await admin.from("risk_flags").delete().eq("id", flagId || "");
    await admin.from("notifications").delete().in("user_id", [student.profileId, financeAdmin.profileId, riskAdmin.profileId, superAdmin.profileId]);
    await admin.from("notification_outbox").delete().in("recipient_id", [student.profileId, financeAdmin.profileId, riskAdmin.profileId, superAdmin.profileId]);
    for (const u of [student, financeAdmin, riskAdmin, superAdmin]) {
      await admin.from("user_roles").delete().eq("user_id", u.profileId);
      await admin.from("profiles").delete().eq("id", u.profileId);
      await admin.auth.admin.deleteUser(u.userId);
    }
  } catch (e) {
    console.log("  (cleanup partial:", e instanceof Error ? e.message : "unknown", ")");
  }

  console.log(`\n==== PHASE 12 RESULT: ${P} passed, ${F} failed ====`);
  return F === 0;
}

main().then(ok => process.exit(ok ? 0 : 1)).catch(e => { console.error(e); process.exit(1); });
