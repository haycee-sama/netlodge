/**
 * Phase 5.5 — Admin API HTTP integration tests.
 * Tests admin overview, user listing, verification review workflow (approve/reject/correction),
 * self-review prevention, evidence access, audit logs, and authorization boundaries.
 */
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const SVC = process.env.SUPABASE_SECRET_KEY!;
const BASE = "http://localhost:3001";
const admin = createClient(URL, SVC, { auth: { persistSession: false } });
let P = 0, F = 0;
function check(l: string, c: boolean, d = "") { if (c) { P++; console.log(`  PASS  ${l}`); } else { F++; console.log(`  FAIL  ${l}  ${d}`); } }

async function signIn(email: string, pw: string): Promise<string> {
  const jar = new Map<string, string>();
  const s = createServerClient(URL, ANON, { cookies: { getAll: () => Array.from(jar.entries()).map(([n, v]) => ({ name: n, value: v })), setAll: (ts) => ts.forEach(({ name, value }) => jar.set(name, value)) } });
  const { error } = await s.auth.signInWithPassword({ email, password: pw });
  if (error) throw new Error(`signin: ${error.message}`);
  return Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join("; ");
}
async function req(method: string, path: string, cookie: string | null, body?: unknown) {
  const h: Record<string, string> = {};
  if (cookie) h["cookie"] = cookie;
  if (body) h["content-type"] = "application/json";
  const r = await fetch(`${BASE}${path}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  let j: unknown = null; try { j = JSON.parse(await r.text()); } catch {}
  return { status: r.status, json: j };
}

async function main() {
  console.log("=== Phase 5.5 Admin API HTTP Tests ===\n");
  const ts = Date.now();
  const users: { email: string; pw: string; id: string }[] = [];
  for (const n of ["officer", "superadmin", "student5"]) {
    const e = `${n}_${ts}@test.netlodge`;
    const { data, error } = await admin.auth.admin.createUser({ email: e, password: "Test1234!", email_confirm: true });
    if (error) { console.log(`FAIL create ${n}: ${error.message}`); process.exit(1); }
    users.push({ email: e, pw: "Test1234!", id: data.user.id });
  }
  const [officer, superAdm, student5] = users;
  const { data: roles } = await admin.from("roles").select("id, name").in("name", ["verification_officer", "super_admin", "student"]);
  const officerRoleId = roles?.find((r) => r.name === "verification_officer")?.id;
  const superAdminRoleId = roles?.find((r) => r.name === "super_admin")?.id;
  const studentRoleId = roles?.find((r) => r.name === "student")?.id;
  const profiles: Record<string, string> = {};
  for (const u of users) {
    const { data: p } = await admin.from("profiles").select("id").eq("auth_user_id", u.id).single();
    if (p) {
      profiles[u.email] = p.id;
      await admin.from("profiles").update({ account_status: "active" }).eq("id", p.id);
      const roleId = u === officer ? officerRoleId : u === superAdm ? superAdminRoleId : studentRoleId;
      await admin.from("user_roles").insert({ user_id: p.id, role_id: roleId, status: "active" });
      if (u === student5) await admin.from("student_profiles").upsert({ user_id: p.id });
    }
  }
  // Create a verification case for student5
  const { data: vc } = await admin.from("verification_cases").insert({
    entity_type: "student", entity_user_id: profiles[student5.email],
    status: "pending", submitted_at: new Date().toISOString(),
  }).select().single();

  const cOff = await signIn(officer.email, officer.pw);
  const cSup = await signIn(superAdm.email, superAdm.pw);
  const cStu = await signIn(student5.email, student5.pw);

  console.log("=== Authentication ===");
  check("unauthenticated GET admin/overview → 401", (await req("GET", "/api/v1/admin/overview", null)).status === 401);
  check("student GET admin/overview → 403", (await req("GET", "/api/v1/admin/overview", cStu)).status === 403);
  check("super_admin GET admin/overview → 200", (await req("GET", "/api/v1/admin/overview", cSup)).status === 200);

  console.log("\n=== User administration ===");
  check("super_admin GET admin/users → 200", (await req("GET", "/api/v1/admin/users", cSup)).status === 200);
  check("officer GET admin/users → 403", (await req("GET", "/api/v1/admin/users", cOff)).status === 403);
  check("super_admin GET admin/users/[id] → 200", (await req("GET", `/api/v1/admin/users/${profiles[student5.email]}`, cSup)).status === 200);

  console.log("\n=== Verification review ===");
  check("officer GET verification cases → 200", (await req("GET", "/api/v1/admin/verification/cases", cOff)).status === 200);
  check("officer GET case detail → 200", (await req("GET", `/api/v1/admin/verification/cases/${vc?.id}`, cOff)).status === 200);
  check("student GET admin verification cases → 403", (await req("GET", "/api/v1/admin/verification/cases", cStu)).status === 403);

  console.log("\n=== Self-review prevention ===");
  // Officer creates their own verification case, then tries to approve it
  const { data: officerVC } = await admin.from("verification_cases").insert({
    entity_type: "student", entity_user_id: profiles[officer.email],
    status: "pending", submitted_at: new Date().toISOString(),
  }).select().single();
  const rSelf = await req("POST", `/api/v1/admin/verification/cases/${officerVC?.id}/approve`, cOff, { reason: "self approve" });
  check("officer CANNOT approve own case → 403", rSelf.status === 403, `got ${rSelf.status}`);

  console.log("\n=== Decision: approve ===");
  // GAP-F3: approval requires `under_review`. The case was inserted as
  // `pending`, so the officer must first start review (POST .../start-review)
  // to move it pending -> under_review. Approving a pending case directly is
  // rejected by the route (and by the DB state-machine trigger, migration
  // 0103). This mirrors the real published workflow.
  const rStartReview = await req("POST", `/api/v1/admin/verification/cases/${vc?.id}/start-review`, cOff);
  check("officer start-review → 200 (pending -> under_review)", rStartReview.status === 200, `got ${rStartReview.status}`);
  const rApprove = await req("POST", `/api/v1/admin/verification/cases/${vc?.id}/approve`, cOff, { reason: "Documents verified" });
  check("officer approves case → 200", rApprove.status === 200, `got ${rApprove.status}`);
  // GAP-F3 FINAL §3: the approve route must write a verification.approved
  // audit row. Previously this was silently lost (PGRST203 overload
  // ambiguity); migration 0114 + the route error-check fix restored it.
  const { data: approvedAudit } = await admin.from("audit_logs")
    .select("id").eq("resource_id", vc?.id).eq("action", "verification.approved");
  check("approve wrote verification.approved audit row", (approvedAudit ?? []).length === 1, `got ${approvedAudit?.length ?? 0}`);
  // Duplicate decision
  const rDupApprove = await req("POST", `/api/v1/admin/verification/cases/${vc?.id}/approve`, cOff, { reason: "dup" });
  check("duplicate approve → conflict", rDupApprove.status === 409 || rDupApprove.status === 400, `got ${rDupApprove.status}`);

  console.log("\n=== Decision: reject (on a new case) ===");
  // M-A4 (Batch 3.1): reject requires `under_review` (DB state machine,
  // migration 0103, only permits under_review -> rejected). Rejecting a
  // `pending` case directly must return 409 with a "start review first"
  // instruction and must NOT insert a decision row. The valid workflow is
  // pending -> start-review -> reject.
  const { data: vc2 } = await admin.from("verification_cases").insert({
    entity_type: "student", entity_user_id: profiles[student5.email],
    status: "pending", submitted_at: new Date().toISOString(),
  }).select().single();
  const rRejectPending = await req("POST", `/api/v1/admin/verification/cases/${vc2?.id}/reject`, cOff, { reason: "Invalid ID document" });
  check("officer rejects PENDING case → 409 (must start review first)", rRejectPending.status === 409, `got ${rRejectPending.status}`);
  // No decision row must have been inserted for the invalid transition.
  const { data: pendingDecision } = await admin.from("verification_decisions")
    .select("id").eq("verification_case_id", vc2?.id);
  check("reject on pending case inserted NO decision row", (pendingDecision ?? []).length === 0, `got ${pendingDecision?.length ?? 0}`);
  // Now exercise the valid workflow: start-review, then reject.
  const rRejectStartReview = await req("POST", `/api/v1/admin/verification/cases/${vc2?.id}/start-review`, cOff);
  check("reject path: start-review → 200 (pending -> under_review)", rRejectStartReview.status === 200, `got ${rRejectStartReview.status}`);
  const rReject = await req("POST", `/api/v1/admin/verification/cases/${vc2?.id}/reject`, cOff, { reason: "Invalid ID document" });
  check("officer rejects case (after start-review) → 200", rReject.status === 200, `got ${rReject.status}`);
  // Reject without reason
  const { data: vc3 } = await admin.from("verification_cases").insert({
    entity_type: "student", entity_user_id: profiles[student5.email],
    status: "pending", submitted_at: new Date().toISOString(),
  }).select().single();
  const rNoReason = await req("POST", `/api/v1/admin/verification/cases/${vc3?.id}/reject`, cOff, {});
  check("reject without reason → 400/422", rNoReason.status === 400 || rNoReason.status === 422, `got ${rNoReason.status}`);

  console.log("\n=== Request correction ===");
  // M-A4 (Batch 3.1): request-correction also requires `under_review`. Same
  // boundary behavior: direct correction on a `pending` case → 409, no
  // decision row; valid workflow pending -> start-review -> request-correction.
  const { data: vc4 } = await admin.from("verification_cases").insert({
    entity_type: "student", entity_user_id: profiles[student5.email],
    status: "pending", submitted_at: new Date().toISOString(),
  }).select().single();
  const rCorrectPending = await req("POST", `/api/v1/admin/verification/cases/${vc4?.id}/request-correction`, cOff, { reason: "Need clearer photo" });
  check("request correction on PENDING case → 409 (must start review first)", rCorrectPending.status === 409, `got ${rCorrectPending.status}`);
  const { data: pendingCorrectDecision } = await admin.from("verification_decisions")
    .select("id").eq("verification_case_id", vc4?.id);
  check("request-correction on pending case inserted NO decision row", (pendingCorrectDecision ?? []).length === 0, `got ${pendingCorrectDecision?.length ?? 0}`);
  const rCorrectStartReview = await req("POST", `/api/v1/admin/verification/cases/${vc4?.id}/start-review`, cOff);
  check("correction path: start-review → 200 (pending -> under_review)", rCorrectStartReview.status === 200, `got ${rCorrectStartReview.status}`);
  const rCorrect = await req("POST", `/api/v1/admin/verification/cases/${vc4?.id}/request-correction`, cOff, { reason: "Need clearer photo" });
  check("request correction (after start-review) → 200", rCorrect.status === 200, `got ${rCorrect.status}`);

  console.log("\n=== Audit logs ===");
  check("super_admin GET audit-logs → 200", (await req("GET", "/api/v1/admin/audit-logs", cSup)).status === 200);
  check("officer GET audit-logs → 403", (await req("GET", "/api/v1/admin/audit-logs", cOff)).status === 403);
  check("student GET audit-logs → 403", (await req("GET", "/api/v1/admin/audit-logs", cStu)).status === 403);

  // Cleanup
  await admin.from("verification_cases").delete().in("id", [vc?.id, vc2?.id, vc3?.id, vc4?.id, officerVC?.id].filter(Boolean));
  for (const u of users) await admin.auth.admin.deleteUser(u.id);

  console.log(`\n==== ADMIN HTTP RESULT: ${P} passed, ${F} failed ====`);
  return F === 0;
}

main().then((ok) => process.exit(ok ? 0 : 1)).catch((e) => { console.error(e); process.exit(1); });
