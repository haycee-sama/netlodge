/**
 * Admin subrole API boundary tests.
 *
 * Run against the isolated TEST project with the Next.js server on port 3001.
 * Confirms that operations, risk and finance administrators receive only
 * their delegated API capabilities, not super-admin access.
 */
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const SERVICE = process.env.SUPABASE_SECRET_KEY!;
const BASE = "http://localhost:3001";
const admin = createClient(URL, SERVICE, { auth: { persistSession: false } });

let passed = 0;
let failed = 0;
function check(label: string, condition: boolean, detail = "") {
  if (condition) {
    passed++;
    console.log(`  PASS  ${label}`);
  } else {
    failed++;
    console.log(`  FAIL  ${label} ${detail}`);
  }
}

async function signIn(email: string, password: string): Promise<string> {
  const jar = new Map<string, string>();
  const client = createServerClient(URL, ANON, {
    cookies: {
      getAll: () => Array.from(jar.entries()).map(([name, value]) => ({ name, value })),
      setAll: (cookiesToSet) => cookiesToSet.forEach(({ name, value }) => jar.set(name, value)),
    },
  });
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`Sign-in failed: ${error.message}`);
  return Array.from(jar.entries()).map(([name, value]) => `${name}=${value}`).join("; ");
}

async function get(path: string, cookie: string) {
  const response = await fetch(`${BASE}${path}`, { headers: { cookie } });
  return { status: response.status, body: await response.json().catch(() => null) };
}

async function mutate(method: "POST" | "PATCH", path: string, cookie: string, body: unknown) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

async function main() {
  console.log("=== Admin subrole API boundary tests ===\n");
  const roleNames = ["operations_admin", "risk_admin", "finance_admin", "student"];
  const { data: roles, error: rolesError } = await admin
    .from("roles")
    .select("id, name")
    .in("name", roleNames);
  if (rolesError) throw rolesError;

  const roleIds = new Map<string, string>((roles ?? []).map((role) => [role.name, role.id] as const));
  for (const roleName of roleNames) {
    if (!roleIds.has(roleName)) throw new Error(`Missing role catalogue entry: ${roleName}`);
  }

  const password = "Test1234!";
  const timestamp = Date.now();
  const users: Array<{ id: string; profileId: string; role: string; cookie: string }> = [];

  try {
    for (const roleName of roleNames) {
      const email = `${roleName}_${timestamp}@test.netlodge`;
      const { data, error } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      });
      if (error || !data.user) throw error ?? new Error("Auth user creation returned no user");

      const { data: profile, error: profileError } = await admin
        .from("profiles")
        .select("id")
        .eq("auth_user_id", data.user.id)
        .single();
      if (profileError || !profile) throw profileError ?? new Error("Profile trigger did not create a profile");

      const { error: activateError } = await admin
        .from("profiles")
        .update({ account_status: "active" })
        .eq("id", profile.id);
      if (activateError) throw activateError;

      // New auth users receive the student role automatically. Reuse an
      // existing active grant instead of colliding with the partial unique index.
      const roleId = roleIds.get(roleName)!;
      const { data: existingRole, error: existingRoleError } = await admin.from("user_roles")
        .select("id").eq("user_id", profile.id).eq("role_id", roleId)
        .eq("status", "active").maybeSingle();
      if (existingRoleError) throw existingRoleError;
      if (!existingRole) {
        const { error: assignError } = await admin.from("user_roles").insert({
          user_id: profile.id,
          role_id: roleId,
          status: "active",
        });
        if (assignError) throw assignError;
      }

      users.push({ id: data.user.id, profileId: profile.id, role: roleName, cookie: await signIn(email, password) });
    }

    const cookie = (role: string) => users.find((user) => user.role === role)!.cookie;
    const operations = cookie("operations_admin");
    const risk = cookie("risk_admin");
    const finance = cookie("finance_admin");
    const student = cookie("student");

    check("operations_admin can access operations overview", (await get("/api/v1/admin/operations/overview", operations)).status === 200);
    check("risk_admin can access risk flags", (await get("/api/v1/admin/risk/flags", risk)).status === 200);
    check("finance_admin can access payout review list", (await get("/api/v1/admin/finance/payouts", finance)).status === 200);

    check("finance_admin has its explicitly granted risk-flag read access", (await get("/api/v1/admin/risk/flags", finance)).status === 200);
    check("operations_admin cannot access risk flags", (await get("/api/v1/admin/risk/flags", operations)).status === 403);
    check("risk_admin cannot access operations overview", (await get("/api/v1/admin/operations/overview", risk)).status === 403);
    check("risk_admin cannot access payout review", (await get("/api/v1/admin/finance/payouts", risk)).status === 403);
    check("operations_admin cannot access payout review", (await get("/api/v1/admin/finance/payouts", operations)).status === 403);

    for (const [roleName, session] of [["operations_admin", operations], ["risk_admin", risk], ["finance_admin", finance], ["student", student]] as const) {
      check(`${roleName} cannot access super-admin role catalogue`, (await get("/api/v1/admin/roles", session)).status === 403);
    }

    for (const [roleName, session] of [["operations_admin", operations], ["risk_admin", risk], ["finance_admin", finance], ["student", student]] as const) {
      check(`${roleName} cannot access super-admin overview`, (await get("/api/v1/admin/overview", session)).status === 403);
    }

    const studentProfileId = users.find((user) => user.role === "student")!.profileId;
    const riskFlagTitle = `TEST admin-role lifecycle ${timestamp}`;
    // Warm the POST route once before the concurrency assertion. In Next.js
    // dev mode the first request can trigger on-demand compilation; running
    // that cold compilation concurrently with DB mutations made the stress
    // assertion intermittently report an unrelated HTTP 500.
    const warmupCreate = await mutate("POST", "/api/v1/admin/risk/flags", risk, {
      category: "other",
      severity: "low",
      title: `${riskFlagTitle} warmup`,
      description: "Synthetic warm-up risk flag for the administrative role lifecycle test.",
      subject_type: "user",
      subject_id: studentProfileId,
    });
    check("risk flag create route warm-up succeeds", warmupCreate.status === 200, `got ${warmupCreate.status}: ${JSON.stringify(warmupCreate.body)}`);
    const concurrentCreates = await Promise.all(Array.from({ length: 5 }, (_, index) =>
      mutate("POST", "/api/v1/admin/risk/flags", risk, {
        category: "other",
        severity: "low",
        title: `${riskFlagTitle} ${index + 1}`,
        description: "Synthetic risk flag for administrative role lifecycle acceptance.",
        subject_type: "user",
        subject_id: studentProfileId,
      }),
    ));
    const concurrentIds = concurrentCreates.map((result) =>
      (result.body as { data?: { flag_id?: string } } | null)?.data?.flag_id,
    );
    check(
      "concurrent risk-flag creation returns unique references",
      concurrentCreates.every((result) => result.status === 200) &&
        concurrentIds.every((id): id is string => typeof id === "string") &&
        new Set(concurrentIds).size === concurrentIds.length,
      JSON.stringify(concurrentCreates.map((result) => ({ status: result.status, body: result.body }))),
    );
    const createdFlag = concurrentCreates[0];
    const riskFlagId = concurrentIds[0];
    check("risk_admin can create a risk flag", createdFlag.status === 200 && !!riskFlagId, `got ${createdFlag.status}`);
    if (riskFlagId) {
      const investigating = await mutate("POST", `/api/v1/admin/risk/flags/${riskFlagId}/status`, risk, { new_status: "investigating", reason: "TEST investigation started" });
      check("risk_admin can move a risk flag into investigation", investigating.status === 200, `HTTP ${investigating.status}: ${JSON.stringify(investigating.body)}`);
      const financeNote = await mutate("POST", `/api/v1/admin/risk/flags/${riskFlagId}/notes`, finance, { body: "Finance role must not add investigation notes", visibility: "public" });
      check("finance_admin cannot add investigation notes", financeNote.status === 403, `HTTP ${financeNote.status}: ${JSON.stringify(financeNote.body)}`);
      const note = await mutate("POST", `/api/v1/admin/risk/flags/${riskFlagId}/notes`, risk, { body: "TEST investigation note", visibility: "public" });
      check("risk_admin can add an investigation note", note.status === 200, `HTTP ${note.status}: ${JSON.stringify(note.body)}`);
      const financeResolve = await mutate("POST", `/api/v1/admin/risk/flags/${riskFlagId}/status`, finance, { new_status: "resolved", reason: "Finance role must not resolve risk cases" });
      check("finance_admin cannot resolve risk flags without risk.flags.resolve", financeResolve.status === 403, `HTTP ${financeResolve.status}: ${JSON.stringify(financeResolve.body)}`);
      const resolved = await mutate("POST", `/api/v1/admin/risk/flags/${riskFlagId}/status`, risk, { new_status: "resolved", reason: "TEST resolution completed" });
      check("risk_admin can resolve a risk flag with a reason", resolved.status === 200, `HTTP ${resolved.status}: ${JSON.stringify(resolved.body)}`);
      const riskDetail = await get(`/api/v1/admin/risk/flags/${riskFlagId}`, risk);
      const riskData = (riskDetail.body as { data?: { status_history?: unknown[]; notes?: unknown[]; audit_history?: unknown[] } } | null)?.data;
      check("risk detail returns transition, note and audit history", riskDetail.status === 200 && (riskData?.status_history?.length ?? 0) >= 2 && (riskData?.notes?.length ?? 0) >= 1 && (riskData?.audit_history?.length ?? 0) >= 3, `HTTP ${riskDetail.status}: ${JSON.stringify(riskDetail.body)}`);
    } else {
      check("risk flag lifecycle fixture created", false, JSON.stringify(createdFlag.body));
    }
    check(
      "operations_admin cannot change risk-flag status",
      (await mutate("POST", "/api/v1/admin/risk/flags/00000000-0000-4000-8000-000000000099/status", operations, { new_status: "investigating", reason: "TEST role boundary" })).status === 403,
    );
    check(
      "risk_admin cannot change privileged account status",
      (await mutate("PATCH", `/api/v1/admin/users/${studentProfileId}/status`, risk, { account_status: "suspended", reason: "TEST role boundary" })).status === 403,
    );
    check(
      "finance_admin cannot change privileged account status",
      (await mutate("PATCH", `/api/v1/admin/users/${studentProfileId}/status`, finance, { account_status: "suspended", reason: "TEST role boundary" })).status === 403,
    );
    check(
      "risk_admin cannot browse unrestricted administrative audit logs",
      (await get("/api/v1/admin/audit-logs", risk)).status === 403,
    );
  } finally {
    for (const user of users) await admin.auth.admin.deleteUser(user.id);
  }

  console.log(`\n==== ADMIN ROLE BOUNDARY RESULT: ${passed} passed, ${failed} failed ====`);
  return failed === 0;
}

main().then((success) => process.exit(success ? 0 : 1)).catch((error) => {
  console.error(error);
  process.exit(1);
});
