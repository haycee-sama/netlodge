/**
 * Phase 3 property-operations HTTP integration tests.
 *
 * Uses synthetic users and the TEST Supabase project only. The test deliberately
 * verifies that target Agents must have grants on the SAME property as the
 * inspection/task, and that Agent maintenance intake is assignment-scoped.
 *
 * Required: .env.local, TEST Supabase credentials, Next.js on port 3001.
 */
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const SVC = process.env.SUPABASE_SECRET_KEY!;
const BASE = "http://localhost:3001";
if (!URL || !ANON || !SVC) throw new Error("TEST Supabase environment variables are required");
if (!URL.includes("mmepornkpjfuvsmbzrlg") && !(URL.includes("127.0.0.1") && process.env.NETLODGE_ALLOW_LOCAL_TEST_DB === "true")) throw new Error("Refusing to run Phase 3 fixtures outside the configured NetLodge TEST project or explicitly opted-in disposable local database");

const admin = createClient(URL, SVC, { auth: { persistSession: false } });
let passed = 0;
let failed = 0;
function check(label: string, condition: boolean, detail = "") {
  if (condition) { passed++; console.log(`  PASS ${label}`); }
  else { failed++; console.error(`  FAIL ${label} ${detail}`); }
}

async function signIn(email: string, password: string): Promise<string> {
  const jar = new Map<string, string>();
  const client = createServerClient(URL, ANON, {
    cookies: {
      getAll: () => Array.from(jar.entries()).map(([name, value]) => ({ name, value })),
      setAll: (values) => values.forEach(({ name, value }) => jar.set(name, value)),
    },
  });
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`Sign-in failed: ${error.message}`);
  return Array.from(jar.entries()).map(([name, value]) => `${name}=${value}`).join("; ");
}

async function request(method: string, path: string, cookie: string, body?: unknown) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { cookie, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const raw = await response.text();
  let json: any = null;
  try { json = JSON.parse(raw); } catch {}
  return { status: response.status, json };
}

async function createUser(prefix: string, roleName: "agent" | "landlord") {
  const email = `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2)}@test.netlodge`;
  const password = "Test1234!";
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw new Error(`Could not create ${roleName}: ${error?.message}`);
  const { data: profile, error: profileError } = await admin.from("profiles")
    .select("id").eq("auth_user_id", data.user.id).single();
  if (profileError || !profile) throw new Error(`Profile provisioning failed: ${profileError?.message}`);
  await admin.from("profiles").update({ account_status: "active" }).eq("id", profile.id);
  const { data: role, error: roleError } = await admin.from("roles").select("id").eq("name", roleName).single();
  if (roleError || !role) throw new Error(`Role lookup failed: ${roleError?.message}`);
  const { error: grantError } = await admin.from("user_roles").insert({
    user_id: profile.id, role_id: role.id, status: "active",
  });
  if (grantError) throw new Error(`Role assignment failed: ${grantError.message}`);
  if (roleName === "agent") {
    const { error: agentError } = await admin.from("agent_profiles").upsert({
      user_id: profile.id, professional_title: "TEST Operations Agent",
    });
    if (agentError) throw new Error(`Agent profile failed: ${agentError.message}`);
  } else {
    const { error: landlordError } = await admin.from("landlord_profiles").upsert({ user_id: profile.id, verification_status: "approved", verified_at: new Date().toISOString() });
    if (landlordError) throw new Error(`Landlord profile failed: ${landlordError.message}`);
  }
  return { id: data.user.id, profileId: profile.id, email, password };
}

async function main() {
  const stamp = Date.now();
  const createdAuthUsers: string[] = [];
  try {
    const owner = await createUser("p3_owner", "landlord");
    const agentA = await createUser("p3_agent_a", "agent");
    const agentSameProperty = await createUser("p3_agent_same", "agent");
    const agentOtherProperty = await createUser("p3_agent_other", "agent");
    createdAuthUsers.push(owner.id, agentA.id, agentSameProperty.id, agentOtherProperty.id);

    const ownerCookie = await signIn(owner.email, owner.password);
    const agentACookie = await signIn(agentA.email, agentA.password);
    const sameCookie = await signIn(agentSameProperty.email, agentSameProperty.password);
    const otherCookie = await signIn(agentOtherProperty.email, agentOtherProperty.password);

    const { data: propertyA, error: propertyAError } = await admin.from("properties")
      .insert({ name: `P3-A-${stamp}`, property_type: "hostel_block", status: "draft" }).select("id").single();
    const { data: propertyB, error: propertyBError } = await admin.from("properties")
      .insert({ name: `P3-B-${stamp}`, property_type: "apartment_building", status: "draft" }).select("id").single();
    if (propertyAError || propertyBError || !propertyA || !propertyB) {
      throw new Error(`Property fixtures failed: ${propertyAError?.message ?? propertyBError?.message}`);
    }
    await admin.from("property_ownerships").insert([
      { property_id: propertyA.id, landlord_user_id: owner.profileId },
      { property_id: propertyB.id, landlord_user_id: owner.profileId },
    ]);

    async function assignment(propertyId: string, agentProfileId: string) {
      const { data, error } = await admin.from("property_agent_assignments").insert({
        property_id: propertyId, landlord_user_id: owner.profileId,
        agent_user_id: agentProfileId, scope: "listing_agent", status: "approved",
        starts_at: new Date().toISOString().slice(0, 10),
      }).select("id").single();
      if (error || !data) throw new Error(`Assignment fixture failed: ${error?.message}`);
      return data.id;
    }

    const assignmentA = await assignment(propertyA.id, agentA.profileId);
    const assignmentSame = await assignment(propertyA.id, agentSameProperty.profileId);
    const assignmentOther = await assignment(propertyB.id, agentOtherProperty.profileId);

    const grant = async (assignmentId: string, permissions: string[]) => {
      const result = await request("PUT", `/api/v1/landlord/agents/${assignmentId}/permissions`, ownerCookie, { permissions });
      if (result.status !== 200) throw new Error(`Permission grant failed: ${result.status} ${JSON.stringify(result.json)}`);
    };

    await grant(assignmentA, [
      "agent.maintenance.create_assigned", "agent.maintenance.read_assigned",
      "agent.maintenance.assign_assigned", "agent.maintenance.update_assigned",
      "agent.inspections.read_assigned", "agent.inspections.schedule_assigned",
      "agent.inspections.perform_assigned", "agent.team.read_assigned",
      "agent.team.assign_tasks_assigned", "agent.tenants.complaints.manage_assigned",
    ]);
    await grant(assignmentSame, [
      "agent.maintenance.read_assigned", "agent.maintenance.update_assigned",
      "agent.inspections.read_assigned", "agent.inspections.perform_assigned",
      "agent.team.read_assigned", "agent.team.tasks.update_assigned",
    ]);
    await grant(assignmentOther, [
      "agent.maintenance.read_assigned", "agent.maintenance.update_assigned",
      "agent.inspections.read_assigned", "agent.inspections.perform_assigned",
      "agent.team.read_assigned",
    ]);

    console.log("\n=== Phase 3 inspection property binding ===");
    const inspection = await request("POST", "/api/v1/agent/inspections", agentACookie, {
      property_id: propertyA.id, inspection_type: "routine",
      scheduled_at: new Date(Date.now() + 86400000).toISOString(),
      title: "TEST routine inspection", assigned_agent_profile_id: agentSameProperty.profileId,
    });
    check("Agent creates inspection and assigns same-property Agent → 200", inspection.status === 200, `got ${inspection.status} ${JSON.stringify(inspection.json)}`);
    const crossInspection = await request("POST", "/api/v1/agent/inspections", agentACookie, {
      property_id: propertyA.id, inspection_type: "routine",
      scheduled_at: new Date(Date.now() + 86400000).toISOString(),
      title: "TEST cross-property assignment", assigned_agent_profile_id: agentOtherProperty.profileId,
    });
    check("cross-property inspection assignee is rejected", crossInspection.status === 403, `got ${crossInspection.status}`);
    const inspectionId = inspection.json?.data?.id;
    if (inspectionId) {
      const started = await request("POST", `/api/v1/agent/inspections/${inspectionId}/transition`, agentACookie, { status: "in_progress" });
      check("Agent starts scheduled inspection → 200", started.status === 200, `got ${started.status}`);
      const completed = await request("POST", `/api/v1/agent/inspections/${inspectionId}/transition`, agentACookie, { status: "completed", outcome: "TEST inspection completed" });
      check("Agent completes inspection with outcome → 200", completed.status === 200, `got ${completed.status}`);
    } else check("inspection response includes id for lifecycle test", false);

    console.log("\n=== Phase 3 team-task property binding ===");
    const task = await request("POST", "/api/v1/agent/team-tasks", agentACookie, {
      property_id: propertyA.id, title: "TEST same-property task",
      assigned_agent_profile_id: agentSameProperty.profileId,
    });
    check("Agent creates task for same-property Agent → 200", task.status === 200, `got ${task.status} ${JSON.stringify(task.json)}`);
    const crossTask = await request("POST", "/api/v1/agent/team-tasks", agentACookie, {
      property_id: propertyA.id, title: "TEST cross-property task",
      assigned_agent_profile_id: agentOtherProperty.profileId,
    });
    check("cross-property task assignee is rejected", crossTask.status === 403, `got ${crossTask.status}`);
    const legacyTeamUpdateGrant = await request("PUT", `/api/v1/landlord/agents/${assignmentOther}/permissions`, ownerCookie, { permissions: ["agent.team.update_assigned"] });
    check("legacy team-wide update capability cannot be delegated", legacyTeamUpdateGrant.status === 400 || legacyTeamUpdateGrant.status === 422, `got ${legacyTeamUpdateGrant.status}`);
    const taskId = task.json?.data?.id;
    if (taskId) {
      const creatorTransition = await request("POST", `/api/v1/agent/team-tasks/${taskId}/transition`, agentACookie, { status: "in_progress", message: "Creator must not transition another Agent's task" });
      check("task creator without task-update grant is denied → 403", creatorTransition.status === 403, `got ${creatorTransition.status}`);
      const taskTransition = await request("POST", `/api/v1/agent/team-tasks/${taskId}/transition`, sameCookie, { status: "in_progress", message: "TEST assigned agent started task" });
      check("assigned same-property Agent transitions team task → 200", taskTransition.status === 200, `got ${taskTransition.status}`);
    } else check("team-task response includes id for lifecycle test", false);

    console.log("\n=== Phase 3 Agent maintenance intake and isolation ===");
    const maintenance = await request("POST", "/api/v1/agent/maintenance", agentACookie, {
      property_id: propertyA.id, category: "other", priority: "normal",
      title: "TEST Agent maintenance request",
      description: "A sufficiently detailed synthetic maintenance request.",
    });
    check("Agent creates maintenance request with create capability → 200", maintenance.status === 200, `got ${maintenance.status}`);
    const deniedMaintenance = await request("POST", "/api/v1/agent/maintenance", agentACookie, {
      property_id: propertyB.id, category: "other", priority: "normal",
      title: "TEST unauthorized maintenance request",
      description: "This request must be rejected for another property.",
    });
    check("Agent cannot create maintenance request on another property → 403", deniedMaintenance.status === 403, `got ${deniedMaintenance.status}`);

    const requestId = maintenance.json?.data?.id;
    if (requestId) {
      const assigned = await request("POST", `/api/v1/agent/maintenance/${requestId}/assign`, agentACookie, {
        assigned_agent_profile_id: agentSameProperty.profileId,
        assignment_note: "TEST same-property assignment",
      });
      check("Agent assigns maintenance to same-property Agent → 200", assigned.status === 200, `got ${assigned.status}`);
      const transition = await request("POST", `/api/v1/agent/maintenance/${requestId}/transition`, agentACookie, {
        status: "in_progress", message: "TEST work started", visibility: "tenant_visible",
      });
      check("Agent transitions maintenance through lifecycle RPC → 200", transition.status === 200, `got ${transition.status}`);
    } else {
      check("maintenance response includes request id", false);
    }

    const sameQueue = await request("GET", "/api/v1/agent/maintenance", sameCookie);
    check("same-property Agent can read delegated maintenance queue → 200", sameQueue.status === 200, `got ${sameQueue.status}`);
    const otherQueue = await request("GET", `/api/v1/agent/maintenance?property_id=${propertyA.id}`, otherCookie);
    check("other-property Agent cannot read Property A maintenance", otherQueue.status === 200 && (otherQueue.json?.data ?? []).length === 0, `got ${otherQueue.status} ${JSON.stringify(otherQueue.json).slice(0,180)}`);

    console.log("\\n=== Phase 3 complaint workflow and property isolation ===");
    const { data: complaintA, error: complaintAError } = await admin.from("tenant_complaints").insert({
      property_id: propertyA.id, requester_profile_id: owner.profileId,
      category: "other", priority: "normal", subject: "TEST complaint for assigned property",
      description: "Synthetic complaint used to verify delegated complaint handling.",
    }).select("id").single();
    const { data: complaintB, error: complaintBError } = await admin.from("tenant_complaints").insert({
      property_id: propertyB.id, requester_profile_id: owner.profileId,
      category: "other", priority: "normal", subject: "TEST complaint for another property",
      description: "Synthetic complaint used to verify cross-property denial.",
    }).select("id").single();
    if (complaintAError || complaintBError || !complaintA || !complaintB) {
      check("complaint fixtures created", false, complaintAError?.message ?? complaintBError?.message ?? "missing row");
    } else {
      const complaintQueue = await request("GET", "/api/v1/agent/complaints", agentACookie);
      check("Agent reads only complaints within delegated property scope → 200", complaintQueue.status === 200 && (complaintQueue.json?.data ?? []).some((row: {id:string}) => row.id === complaintA.id) && !(complaintQueue.json?.data ?? []).some((row: {id:string}) => row.id === complaintB.id), `got ${complaintQueue.status}`);
      const acknowledged = await request("POST", `/api/v1/agent/complaints/${complaintA.id}/transition`, agentACookie, { status: "acknowledged", message: "TEST complaint acknowledged" });
      check("Agent acknowledges complaint for assigned property → 200", acknowledged.status === 200, `got ${acknowledged.status}`);
      const crossComplaint = await request("POST", `/api/v1/agent/complaints/${complaintB.id}/transition`, agentACookie, { status: "acknowledged", message: "Must be denied" });
      check("Agent cannot transition complaint for another property → 403", crossComplaint.status === 403, `got ${crossComplaint.status}`);
    }

    console.log("\n=== Phase 3 summary ===");
    console.log(`RESULT: ${passed} passed, ${failed} failed`);
    return failed === 0;
  } finally {
    // Best-effort cleanup. Append-only operational history may intentionally
    // prevent destructive cleanup; all fixture names carry a TEST prefix.
    for (const id of createdAuthUsers) {
      await admin.auth.admin.deleteUser(id).catch(() => undefined);
    }
  }
}

main().then((ok) => process.exit(ok ? 0 : 1)).catch((error) => {
  console.error(error);
  process.exit(1);
});
