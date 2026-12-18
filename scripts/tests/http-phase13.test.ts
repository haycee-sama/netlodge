/**
 * Phase 13 — Platform Configuration Management tests.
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
  console.log("=== Phase 13 Platform Configuration Management Tests ===\n");
  try {
    const { execSync } = await import("node:child_process");
    execSync("python3 scripts/db/seed_public_discovery.py", { stdio: "ignore", env: { ...process.env } });
  } catch {}

  const [student, superAdmin1, superAdmin2] = await Promise.all([
    provisionUser("p13_stu", "student"),
    provisionUser("p13_sup1", "super_admin"),
    provisionUser("p13_sup2", "super_admin"),
  ]);

  const cStu = await signIn(student.email, "Test1234!");
  const cAdmin1 = await signIn(superAdmin1.email, "Test1234!");
  const cAdmin2 = await signIn(superAdmin2.email, "Test1234!");

  // =========================================================================
  console.log("=== A. Access control ===");
  const rUnauth = await req("GET", "/api/v1/admin/config", null);
  check("unauthenticated → 401", rUnauth.status === 401, `got ${rUnauth.status}`);

  const rStu = await req("GET", "/api/v1/admin/config", cStu);
  check("student denied → 403", rStu.status === 403, `got ${rStu.status}`);

  const rAdmin = await req("GET", "/api/v1/admin/config", cAdmin1);
  check("super_admin GET config → 200", rAdmin.status === 200, `got ${rAdmin.status}`);
  const configs = (rAdmin.json as { data?: { key?: string }[] }).data ?? [];
  check("config list has entries", configs.length > 0, `count=${configs.length}`);

  // =========================================================================
  console.log("\n=== B. Draft creation and validation ===");
  // Create a draft for a non-approval setting (booking.hold_duration_minutes)
  const rDraft = await req("POST", "/api/v1/admin/config", cAdmin1, {
    config_key: "booking.hold_duration_minutes",
    value: 45,
    change_reason: "Phase 13 test: increase hold duration to 45 minutes.",
  });
  check("create draft → 200", rDraft.status === 200, `got ${rDraft.status} ${JSON.stringify(rDraft.json)}`);
  const draftId = (rDraft.json as { data?: { version_id: string } }).data?.version_id;

  // Direct PostgREST RPC calls must not bypass the permission checks in the
  // SECURITY DEFINER functions, even though authenticated execution is granted.
  const studentRpc = createClient(URL, ANON, { auth: { persistSession: false } });
  await studentRpc.auth.signInWithPassword({ email: student.email, password: "Test1234!" });
  const rpcProbeId = draftId ?? "00000000-0000-4000-8000-000000000000";
  const directRpcChecks = await Promise.all([
    studentRpc.rpc("submit_config_for_approval", { p_version_id: rpcProbeId }),
    studentRpc.rpc("approve_config_version", { p_version_id: rpcProbeId }),
    studentRpc.rpc("reject_config_version", { p_version_id: rpcProbeId, p_rejection_reason: "unauthorized direct RPC attempt" }),
    studentRpc.rpc("activate_scheduled_config", { p_version_id: rpcProbeId }),
    studentRpc.rpc("moderate_review", { p_review_id: rpcProbeId, p_new_status: "hidden", p_reason: "unauthorized direct RPC attempt" }),
    studentRpc.rpc("resolve_review_report", { p_report_id: rpcProbeId, p_status: "dismissed", p_resolution_note: "unauthorized direct RPC attempt" }),
  ]);
  const directRpcNames = [
    "submit_config_for_approval", "approve_config_version", "reject_config_version",
    "activate_scheduled_config", "moderate_review", "resolve_review_report",
  ];
  for (let i = 0; i < directRpcChecks.length; i++) {
    const error = directRpcChecks[i].error;
    check(
      `student direct RPC ${directRpcNames[i]} is denied by database permission checks`,
      !!error && /not authorized|not authenticated|account not active/i.test(error.message),
      error?.message ?? "RPC unexpectedly succeeded",
    );
  }

  // Invalid value (out of range) must be rejected before the RPC creates a draft.
  const rInvalid = await req("POST", "/api/v1/admin/config", cAdmin1, {
    config_key: "booking.hold_duration_minutes",
    value: 99999,
    change_reason: "Should fail — out of range.",
  });
  check("out-of-range integer rejected → 400", rInvalid.status === 400, `got ${rInvalid.status}`);
  check("range validation response does not expose config tables", !JSON.stringify(rInvalid.json).includes("platform_config_definitions"));

  const rFractional = await req("POST", "/api/v1/admin/config", cAdmin1, {
    config_key: "booking.hold_duration_minutes",
    value: 12.5,
    change_reason: "Should fail — integer required.",
  });
  check("fractional value rejected for integer config → 400", rFractional.status === 400, `got ${rFractional.status}`);

  const rWrongType = await req("POST", "/api/v1/admin/config", cAdmin1, {
    config_key: "platform.name",
    value: 123,
    change_reason: "Should fail — string required.",
  });
  check("wrong config value type rejected → 400", rWrongType.status === 400, `got ${rWrongType.status}`);

  const rBadCategory = await req("GET", "/api/v1/admin/config?category=internal", cAdmin1);
  check("unknown configuration category rejected → 400", rBadCategory.status === 400, `got ${rBadCategory.status}`);


  // Duplicate draft (another draft for same key while one exists)
  const rDup = await req("POST", "/api/v1/admin/config", cAdmin1, {
    config_key: "booking.hold_duration_minutes",
    value: 60,
    change_reason: "Should fail — draft already exists.",
  });
  check("duplicate draft rejected → 409", rDup.status === 409, `got ${rDup.status}`);

  // Unknown config key — TD-18 server-side validation catches this before the RPC
  const rUnknown = await req("POST", "/api/v1/admin/config", cAdmin1, {
    config_key: "nonexistent.setting",
    value: 1,
    change_reason: "Should fail — unknown key.",
  });
  check("unknown key rejected → 400 or 404", rUnknown.status === 400 || rUnknown.status === 404, `got ${rUnknown.status}`);

  // No change reason
  const rNoReason = await req("POST", "/api/v1/admin/config", cAdmin1, {
    config_key: "platform.name",
    value: "TestPlatform",
    change_reason: "",
  });
  check("missing change reason → 400", rNoReason.status === 400 || rNoReason.status === 422, `got ${rNoReason.status}`);

  // =========================================================================
  console.log("\n=== C. Submit and approve (non-approval setting) ===");
  // Submit the draft
  const rSubmit = await req("POST", `/api/v1/admin/config/versions/${draftId}/submit`, cAdmin1);
  check("submit draft → 200", rSubmit.status === 200, `got ${rSubmit.status}`);

  // Approve (self-approve OK for non-approval settings)
  const rApprove = await req("POST", `/api/v1/admin/config/versions/${draftId}/approve`, cAdmin1);
  check("approve (self-approve for non-approval setting) → 200", rApprove.status === 200, `got ${rApprove.status}`);

  // Verify the value is now active
  const rConfig2 = await req("GET", "/api/v1/admin/config", cAdmin1);
  const configs2 = (rConfig2.json as { data?: { key?: string; active_value?: { value?: unknown } }[] }).data ?? [];
  const holdSetting = configs2.find(c => c.key === "booking.hold_duration_minutes");
  check("new value is active", holdSetting?.active_value?.value === 45, `value=${JSON.stringify(holdSetting?.active_value?.value)}`);

  // =========================================================================
  console.log("\n=== D. Maker-checker for financial settings ===");
  // Create a draft for finance.service_fee_rate (requires approval)
  const rFinDraft = await req("POST", "/api/v1/admin/config", cAdmin1, {
    config_key: "finance.service_fee_rate",
    value: 0.060,
    change_reason: "Phase 13 test: increase service fee to 6%.",
  });
  check("create financial draft → 200", rFinDraft.status === 200, `got ${rFinDraft.status} ${JSON.stringify(rFinDraft.json)}`);
  const finDraftId = (rFinDraft.json as { data?: { version_id: string } }).data?.version_id;

  // Submit
  const rFinSubmit = await req("POST", `/api/v1/admin/config/versions/${finDraftId}/submit`, cAdmin1);
  check("submit financial draft → 200", rFinSubmit.status === 200, `got ${rFinSubmit.status}`);

  // Self-approve should fail (maker-checker)
  const rSelfApprove = await req("POST", `/api/v1/admin/config/versions/${finDraftId}/approve`, cAdmin1);
  check("self-approve rejected → 409", rSelfApprove.status === 409, `got ${rSelfApprove.status} ${JSON.stringify(rSelfApprove.json)}`);

  // Different admin approves
  const rOtherApprove = await req("POST", `/api/v1/admin/config/versions/${finDraftId}/approve`, cAdmin2);
  check("different admin approves → 200", rOtherApprove.status === 200, `got ${rOtherApprove.status}`);

  // Verify new fee rate is active
  const rConfig3 = await req("GET", "/api/v1/admin/config", cAdmin1);
  const configs3 = (rConfig3.json as { data?: { key?: string; active_value?: { value?: unknown } }[] }).data ?? [];
  const feeSetting = configs3.find(c => c.key === "finance.service_fee_rate");
  check("new fee rate is active", feeSetting?.active_value?.value === 0.06, `value=${JSON.stringify(feeSetting?.active_value?.value)}`);

  // =========================================================================
  console.log("\n=== E. Rejection ===");
  // Create another financial draft
  const rDraft2 = await req("POST", "/api/v1/admin/config", cAdmin1, {
    config_key: "finance.finding_fee_rate",
    value: 0.12,
    change_reason: "Phase 13 test: increase finding fee to 12%.",
  });
  const draft2Id = (rDraft2.json as { data?: { version_id: string } }).data?.version_id;
  await req("POST", `/api/v1/admin/config/versions/${draft2Id}/submit`, cAdmin1);

  // Reject without reason
  const rRejectNoReason = await req("POST", `/api/v1/admin/config/versions/${draft2Id}/reject`, cAdmin1, { rejection_reason: "short" });
  check("reject without reason → 400", rRejectNoReason.status === 400, `got ${rRejectNoReason.status}`);

  // Reject with reason
  const rReject = await req("POST", `/api/v1/admin/config/versions/${draft2Id}/reject`, cAdmin2, {
    rejection_reason: "Phase 13 test: 12% is too high for finding fee.",
  });
  check("reject with reason → 200", rReject.status === 200, `got ${rReject.status}`);

  // =========================================================================
  console.log("\n=== F. Version history ===");
  const rHistory = await req("GET", `/api/v1/admin/config/versions/${draftId}`, cAdmin1);
  check("version detail → 200", rHistory.status === 200, `got ${rHistory.status}`);
  const detail = (rHistory.json as { data?: { history?: unknown[] } }).data;
  check("history array present", Array.isArray(detail?.history), JSON.stringify(detail));

  // =========================================================================
  console.log("\n=== G. Audit and PAYOUTS_ENABLED ===");
  // Verify audit logs exist for config changes
  const { data: auditRows } = await admin.from("audit_logs")
    .select("action")
    .eq("resource_type", "platform_config")
    .in("resource_id", [draftId, finDraftId, draft2Id].filter(Boolean) as string[]);
  const auditActions = (auditRows ?? []).map(a => a.action);
  check("audit has config.draft_created", auditActions.includes("config.draft_created"), `actions=${auditActions.join(",")}`);
  check("audit has config.approved/activated", auditActions.includes("config.approved") || auditActions.includes("config.activated"));
  check("audit has config.rejected", auditActions.includes("config.rejected"));

  // Verify PAYOUTS_ENABLED=false
  check("PAYOUTS_ENABLED=false", process.env.PAYOUTS_ENABLED === "false", `got ${process.env.PAYOUTS_ENABLED}`);

  // =========================================================================
  console.log("\n=== H. Cleanup ===");
  try {
    // Restore original values: reset service_fee_rate to 0.055 and hold_duration to 30
    // We need to create new drafts to restore. For the test cleanup, we'll use
    // service_role to directly update the active version value.
    // Actually, we can't directly update because of the append-only nature.
    // We'll create new drafts to restore the defaults.
    // For now, just clean up test users — the config changes stay (they're test values).
    await admin.from("notifications").delete().in("user_id", [student.profileId, superAdmin1.profileId, superAdmin2.profileId]);
    await admin.from("notification_outbox").delete().in("recipient_id", [student.profileId, superAdmin1.profileId, superAdmin2.profileId]);
    for (const u of [student, superAdmin1, superAdmin2]) {
      await admin.from("user_roles").delete().eq("user_id", u.profileId);
      await admin.from("profiles").delete().eq("id", u.profileId);
      await admin.auth.admin.deleteUser(u.userId);
    }
  } catch (e) {
    console.log("  (cleanup partial:", e instanceof Error ? e.message : "unknown", ")");
  }

  console.log(`\n==== PHASE 13 RESULT: ${P} passed, ${F} failed ====`);
  return F === 0;
}

main().then(ok => process.exit(ok ? 0 : 1)).catch(e => { console.error(e); process.exit(1); });
