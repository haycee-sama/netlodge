/**
 * Support API role-boundary integration tests.
 *
 * Run against the isolated TEST project with the Next.js server on port 3001.
 * Creates short-lived users for support_admin, support_supervisor and student.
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

async function request(path: string, cookie: string | null, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (cookie) headers.set("cookie", cookie);
  const response = await fetch(`${BASE}${path}`, { ...init, headers });
  return { status: response.status, body: await response.json().catch(() => null) };
}

async function main() {
  console.log("=== Support API role-boundary tests ===\n");
  const { data: roles, error: roleError } = await admin
    .from("roles")
    .select("id, name")
    .in("name", ["support_admin", "support_supervisor", "student", "landlord", "agent"]);
  if (roleError) throw roleError;

  const roleId = (name: string) => roles?.find((role) => role.name === name)?.id;
  const supportAdminRole = roleId("support_admin");
  const supervisorRole = roleId("support_supervisor");
  const studentRole = roleId("student");
  const landlordRole = roleId("landlord");
  const agentRole = roleId("agent");
  if (!supportAdminRole || !supervisorRole || !studentRole || !landlordRole || !agentRole) {
    throw new Error("Required role catalogue entries are missing from TEST");
  }

  const password = "Test1234!";
  const timestamp = Date.now();
  const definitions = [
    { key: "supportAdmin", roleId: supportAdminRole },
    { key: "supportSupervisor", roleId: supervisorRole },
    { key: "student", roleId: studentRole },
    { key: "landlord", roleId: landlordRole },
    { key: "agent", roleId: agentRole },
  ];
  const created: Array<{ id: string; email: string; cookie: string }> = [];

  try {
    for (const definition of definitions) {
      const email = `${definition.key}_${timestamp}@test.netlodge`;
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

      // Student roles may be provisioned automatically by the auth trigger.
      // Reuse an existing active role instead of violating the one-active-role index.
      const { data: existingRole, error: existingRoleError } = await admin.from("user_roles")
        .select("id").eq("user_id", profile.id).eq("role_id", definition.roleId)
        .eq("status", "active").maybeSingle();
      if (existingRoleError) throw existingRoleError;
      if (!existingRole) {
        const { error: assignError } = await admin.from("user_roles").insert({
          user_id: profile.id,
          role_id: definition.roleId,
          status: "active",
        });
        if (assignError) throw assignError;
      }

      created.push({ id: data.user.id, email, cookie: await signIn(email, password) });
    }

    const supportAdmin = created[0].cookie;
    const supervisor = created[1].cookie;
    const student = created[2].cookie;
    const landlord = created[3].cookie;
    const agent = created[4].cookie;

    check("anonymous staff queue is denied", (await request("/api/v1/support/tickets", null)).status === 401);
    check("support_admin can read staff queue", (await request("/api/v1/support/tickets", supportAdmin)).status === 200);
    check("support_supervisor can read staff queue", (await request("/api/v1/support/tickets", supervisor)).status === 200);
    const ticketId = "00000000-0000-4000-8000-000000000001";
    for (const [roleName, session] of [["student", student], ["landlord", landlord], ["agent", agent]] as const) {
      check(`${roleName} cannot read staff queue`, (await request("/api/v1/support/tickets", session)).status === 403);
      check(`${roleName} cannot read staff ticket detail endpoint`, (await request(`/api/v1/support/tickets/${ticketId}`, session)).status === 403);
      check(`${roleName} cannot post through staff message endpoint`, (await request(`/api/v1/support/tickets/${ticketId}/messages`, session, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: "attempted requester message", visibility: "internal" }),
      })).status === 403);
    }

    check("support_admin cannot read supervisor operations queue", (await request("/api/v1/support/operations/queue", supportAdmin)).status === 403);
    check("support_supervisor can read supervisor queue", (await request("/api/v1/support/operations/queue", supervisor)).status === 200);
    check("student cannot read supervisor queue", (await request("/api/v1/support/operations/queue", student)).status === 403);

    check("invalid page is rejected", (await request("/api/v1/support/tickets?page=0", supportAdmin)).status === 400);
    check("invalid status is rejected", (await request("/api/v1/support/tickets?status=unknown", supportAdmin)).status === 400);
    check("contradictory assignment filters are rejected", (await request("/api/v1/support/tickets?assigned_only=true&unassigned_only=true", supportAdmin)).status === 400);
  } finally {
    for (const user of created) {
      await admin.auth.admin.deleteUser(user.id);
    }
  }

  console.log(`\n==== SUPPORT API RESULT: ${passed} passed, ${failed} failed ====`);
  return failed === 0;
}

main().then((success) => process.exit(success ? 0 : 1)).catch((error) => {
  console.error(error);
  process.exit(1);
});
