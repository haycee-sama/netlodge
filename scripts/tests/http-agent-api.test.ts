/**
 * Phase 5.3 — Agent API HTTP integration tests.
 * Tests authentication, assignment authorization, cross-property denial,
 * expired/revoked assignment denial, unit-to-property verification, and IDOR.
 */
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { randomUUID } from "node:crypto";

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
  if (body !== undefined) h["content-type"] = "application/json";
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: h,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let j: unknown = null; try { j = JSON.parse(await r.text()); } catch {}
  return { status: r.status, json: j };
}

async function main() {
  console.log("=== Phase 5.3 Agent API HTTP Tests ===\n");
  const ts = Date.now();
  // Create: agentA (assigned to propA), agentB (assigned to propB), nonAgent (student), suspendedAgent
  const users: { email: string; pw: string; id: string }[] = [];
  for (const n of ["agA", "agB", "nonag", "susp"]) {
    const e = `${n}_${ts}@test.netlodge`;
    const { data, error } = await admin.auth.admin.createUser({ email: e, password: "Test1234!", email_confirm: true });
    if (error) { console.log(`FAIL create ${n}: ${error.message}`); process.exit(1); }
    users.push({ email: e, pw: "Test1234!", id: data.user.id });
  }
  const [agA, agB, nonAg, susp] = users;
  // Setup roles
  const { data: roles } = await admin.from("roles").select("id, name").in("name", ["agent", "student"]);
  const agentRoleId = roles?.find((r) => r.name === "agent")?.id;
  const studentRoleId = roles?.find((r) => r.name === "student")?.id;
  const profiles: Record<string, string> = {};
  for (const u of users) {
    const { data: p } = await admin.from("profiles").select("id").eq("auth_user_id", u.id).single();
    if (p) {
      profiles[u.email] = p.id;
      const isAgent = u !== nonAg;
      await admin.from("profiles").update({ account_status: u === susp ? "suspended" : "active" }).eq("id", p.id);
      await admin.from("user_roles").insert({ user_id: p.id, role_id: isAgent ? agentRoleId : studentRoleId, status: "active" });
      if (isAgent) await admin.from("agent_profiles").upsert({ user_id: p.id, professional_title: "Agent" });
    }
  }
  // Create landlords + properties + assignments
  const llA = users[0]; // reuse for landlord creation — actually need separate landlord
  const { data: llData } = await admin.auth.admin.createUser({ email: `ll_${ts}@test.netlodge`, password: "Test1234!", email_confirm: true });
  const { data: llProf } = await admin.from("profiles").select("id").eq("auth_user_id", llData?.user?.id ?? "").single();
  if (llProf) {
    await admin.from("profiles").update({ account_status: "active" }).eq("id", llProf.id);
    const { data: lr } = await admin.from("roles").select("id").eq("name", "landlord").single();
    await admin.from("user_roles").insert({ user_id: llProf.id, role_id: lr?.id, status: "active" });
    await admin.from("landlord_profiles").upsert({ user_id: llProf.id, verification_status: "approved", verified_at: new Date().toISOString() });
  }
  const cLandlord = await signIn(llData?.user?.email ?? "", "Test1234!");
  const { data: propA } = await admin.from("properties").insert({ name: "AgentPropA", property_type: "hostel_block", status: "published" }).select().single();
  const { data: propB } = await admin.from("properties").insert({ name: "AgentPropB", property_type: "apartment_building", status: "published" }).select().single();
  if (!llProf?.id || !propA?.id || !propB?.id) throw new Error("Landlord/property fixtures are incomplete");
  const { error: ownershipAError } = await admin.from("property_ownerships").insert({ property_id: propA.id, landlord_user_id: llProf.id });
  const { error: ownershipBError } = await admin.from("property_ownerships").insert({ property_id: propB.id, landlord_user_id: llProf.id });
  if (ownershipAError || ownershipBError) throw new Error(`Property ownership fixture failed: ${ownershipAError?.message ?? ownershipBError?.message}`);
  const cookieJar = new Map(cLandlord.split(";").map((part) => {
    const separator = part.indexOf("=");
    return [part.slice(0, separator).trim(), part.slice(separator + 1).trim()] as [string, string];
  }));
  const landlordClient = createServerClient(URL, ANON, {
    cookies: {
      getAll: () => Array.from(cookieJar.entries()).map(([name, value]) => ({ name, value })),
      setAll: (values) => values.forEach(({ name, value }) => cookieJar.set(name, value)),
    },
  });
  const { data: ownerCanAccessA, error: ownerAccessError } = await landlordClient.rpc("owns_property", {
    p_user: llProf.id, p_property_id: propA.id,
  });
  if (ownerAccessError || !ownerCanAccessA) throw new Error(`Authenticated landlord ownership check failed: ${ownerAccessError?.message ?? "owns_property returned false"}`);
  // Units
  const { data: unitA } = await admin.from("units").insert({ property_id: propA?.id, name: "A-Room1", unit_type: "single_room", rent_kobo: 25000000 }).select().single();
  const { data: unitB } = await admin.from("units").insert({ property_id: propB?.id, name: "B-Room1", unit_type: "self_contain", rent_kobo: 30000000 }).select().single();
  // Use the same invite/approve APIs as the product; direct insertion bypasses
  // approval metadata and no longer represents a valid current assignment.
  async function createApprovedAssignment(propertyId: string, agentProfileId: string) {
    const invitation = await req("POST", "/api/v1/landlord/agents", cLandlord, {
      property_id: propertyId, agent_user_id: agentProfileId,
    });
    const assignmentId = (invitation.json as { data?: { assignment_id?: string } } | null)?.data?.assignment_id;
    if (invitation.status !== 200 || !assignmentId) {
      throw new Error(`Agent invitation fixture failed: ${invitation.status} ${JSON.stringify(invitation.json)}`);
    }
    const approval = await req("POST", `/api/v1/landlord/agents/${assignmentId}/approve`, cLandlord);
    if (approval.status !== 200) {
      throw new Error(`Agent approval fixture failed: ${approval.status} ${JSON.stringify(approval.json)}`);
    }
    return { id: assignmentId };
  }
  const asgA = propA?.id ? await createApprovedAssignment(propA.id, profiles[agA.email]) : null;
  const asgB = propB?.id ? await createApprovedAssignment(propB.id, profiles[agB.email]) : null;
  const { data: asgExpired } = await admin.from("property_agent_assignments").insert({
    property_id: propB?.id, landlord_user_id: llProf?.id, agent_user_id: profiles[agA.email],
    scope: "listing_agent", status: "expired",
    starts_at: new Date(Date.now() - 60 * 86400000).toISOString().split("T")[0],
    expires_at: new Date(Date.now() - 30 * 86400000).toISOString().split("T")[0],
  }).select().single();

  // Owners must explicitly grant each Agent's capabilities per assignment.
  const delegatedCapabilities = [
    "agent.properties.update_assigned",
    "agent.properties.media.manage_assigned",
    "agent.units.manage_assigned",
    "agent.maintenance.read_assigned",
    "agent.maintenance.create_assigned",
    "agent.maintenance.assign_assigned",
    "agent.maintenance.update_assigned",
    "agent.inspections.read_assigned",
    "agent.inspections.schedule_assigned",
    "agent.inspections.perform_assigned",
    "agent.inspections.verify_assigned",
    "agent.tenants.read_assigned",
    "agent.tenants.coordinate_assigned",
    "agent.tenants.complaints.manage_assigned",
      "agent.team.read_assigned",
    "agent.team.assign_tasks_assigned",
    "agent.operations.reports.read_assigned",
  ];
  const { data: landlordCanAuthorize, error: landlordPermissionError } = await landlordClient.rpc("has_permission", {
    p_user: llProf.id, p_permission: "landlord.agents.authorize",
  });
  const { data: assignmentDiagnostic } = await admin.from("property_agent_assignments")
    .select("id,property_id,landlord_user_id,agent_user_id,status,starts_at,expires_at")
    .eq("id", asgA?.id ?? "")
    .maybeSingle();
  const { data: agentHasRole } = await admin.rpc("has_role", {
    p_user: profiles[agA.email], p_role: "agent",
  });
  const { data: agentIsActive } = await admin.rpc("is_account_active", {
    p_user: profiles[agA.email],
  });
  const { data: landlordSelfProfile } = await landlordClient.rpc("self_profile_id");
  const { data: landlordOwnsProperty, error: ownsPropertyError } = await landlordClient.rpc("owns_property", {
    p_user: llProf.id, p_property_id: propA?.id,
  });
  const { data: landlordOwnsAssignmentProperty, error: ownsAssignmentError } = await landlordClient.rpc("owns_property", {
    p_user: llProf.id, p_property_id: assignmentDiagnostic?.property_id,
  });
  const { data: assignmentRowsForOwner } = await admin.from("property_ownerships")
    .select("property_id,landlord_user_id")
    .eq("landlord_user_id", llProf.id);
  console.log("DELEGATION_DIAGNOSTIC", JSON.stringify({
    landlordCanAuthorize, landlordPermissionError: landlordPermissionError?.message ?? null,
    landlordSelfProfile, landlordOwnsProperty, ownsPropertyError: ownsPropertyError?.message ?? null, landlordOwnsAssignmentProperty, ownsAssignmentError: ownsAssignmentError?.message ?? null, assignmentRowsForOwner,
    assignmentDiagnostic, agentHasRole, agentIsActive,
  }));
  for (const assignmentId of [asgA?.id, asgB?.id]) {
    if (!assignmentId) throw new Error("Approved Agent assignment fixture was not created");
    // Agent B deliberately lacks tenant coordination. An active assignment
    // and role-level messaging permission must not substitute for this grant.
    const permissions = assignmentId === asgB?.id
      ? delegatedCapabilities.filter((code) => code !== "agent.tenants.coordinate_assigned")
      : delegatedCapabilities;
    const grant = await req(
      "PUT",
      `/api/v1/landlord/agents/${assignmentId}/permissions`,
      cLandlord,
      { permissions },
    );
    check("owner grants property-scoped Agent capabilities → 200", grant.status === 200, `got ${grant.status} ${JSON.stringify(grant.json)}`);
  }

  const cA = await signIn(agA.email, agA.pw);
  const cB = await signIn(agB.email, agB.pw);
  const cN = await signIn(nonAg.email, nonAg.pw);
  const cS = await signIn(susp.email, susp.pw);

  const { data: assignmentAuditRows, error: assignmentAuditError } = await admin
    .from("audit_logs")
    .select("action, resource_type, resource_id")
    .eq("resource_type", "property_agent_assignment")
    .eq("resource_id", asgA?.id ?? "")
    .in("action", ["permission.granted", "permission.revoked"]);
  check("landlord delegated-permission changes create immutable audit events", !assignmentAuditError && (assignmentAuditRows ?? []).some((row) => row.action === "permission.granted"));

  console.log("\\n=== Delegated tenant coordination and cross-Agent IDOR ===");
  const bCannotStartConversation = await req("POST", "/api/v1/agent/conversations", cB, {
    property_id: propB?.id,
    student_id: profiles[nonAg.email],
    subject: "Should be denied without tenant coordination",
  });
  check("active Agent without tenant-coordination grant cannot create conversation → 403", bCannotStartConversation.status === 403, `got ${bCannotStartConversation.status}`);
  const aConversation = await req("POST", "/api/v1/agent/conversations", cA, {
    property_id: propA?.id,
    student_id: profiles[nonAg.email],
    subject: "Authorized assigned-property conversation",
  });
  check("Agent with tenant-coordination grant can create assigned-property conversation → 201", aConversation.status === 201, `got ${aConversation.status}`);
  const conversationId = (aConversation.json as { data?: { conversation_id?: string } })?.data?.conversation_id;
  if (conversationId) {
    const bCrossAgentMessages = await req("GET", `/api/v1/agent/conversations/${conversationId}/messages`, cB);
    const bCrossAgentMessageRows = (bCrossAgentMessages.json as { data?: unknown[] })?.data ?? [];
    check("Agent B cannot read Agent A's conversation messages", bCrossAgentMessages.status === 200 && bCrossAgentMessageRows.length === 0, `got ${bCrossAgentMessages.status}, rows ${bCrossAgentMessageRows.length}`);
    const bCrossAgentSend = await req("POST", `/api/v1/agent/conversations/${conversationId}/messages`, cB, { body: "Unauthorized cross-property message" });
    check("Agent B cannot send into Agent A's conversation → 403", bCrossAgentSend.status === 403, `got ${bCrossAgentSend.status}`);
  }

  console.log("=== Authentication ===");
  check("unauthenticated GET agent/profile → 401", (await req("GET", "/api/v1/agent/profile", null)).status === 401);
  check("non-agent GET agent/overview → 403", (await req("GET", "/api/v1/agent/overview", cN)).status === 403);
  check("agent A GET agent/profile → 200", (await req("GET", "/api/v1/agent/profile", cA)).status === 200);
  check("agent A GET agent/account → 200", (await req("GET", "/api/v1/agent/account", cA)).status === 200);
  check("suspended agent GET agent/profile → 403", (await req("GET", "/api/v1/agent/profile", cS)).status === 403);

  console.log("\n=== Overview ===");
  const rOv = await req("GET", "/api/v1/agent/overview", cA);
  check("agent A overview → 200", rOv.status === 200, `got ${rOv.status}`);

  console.log("\n=== Assignments ===");
  const rAs = await req("GET", "/api/v1/agent/assignments", cA);
  check("agent A GET assignments → 200", rAs.status === 200);
  const asgData = (rAs.json as { data?: unknown[] })?.data ?? [];
  check("agent A sees only the currently authorized assignment", asgData.length === 1, `got ${asgData.length}`);
  // Assignment detail
  check("agent A GET own assignment → 200", (await req("GET", `/api/v1/agent/assignments/${asgA?.id}`, cA)).status === 200);
  // IDOR: agent A tries agent B's assignment
  check("agent A CANNOT see agent B's assignment → 404", (await req("GET", `/api/v1/agent/assignments/${asgB?.id}`, cA)).status === 404);

  console.log("\n=== Assigned properties ===");
  const rProps = await req("GET", "/api/v1/agent/properties", cA);
  check("agent A GET assigned properties → 200", rProps.status === 200);
  const propData = (rProps.json as { data?: unknown[] })?.data ?? [];
  check("agent A sees 1 active assigned property", propData.length === 1, `got ${propData.length}`);

  console.log("\n=== Property access (assignment-specific) ===");
  // Agent A can access propA (has active assignment)
  check("agent A GET propA → 200", (await req("GET", `/api/v1/agent/properties/${propA?.id}`, cA)).status === 200);
  // Agent A CANNOT access propB (expired assignment, not active)
  check("agent A CANNOT access propB (expired) → 403/404", [403, 404].includes((await req("GET", `/api/v1/agent/properties/${propB?.id}`, cA)).status));
  // Agent B can access propB but NOT propA
  check("agent B GET propB → 200", (await req("GET", `/api/v1/agent/properties/${propB?.id}`, cB)).status === 200);
  check("agent B CANNOT access propA → 403/404", [403, 404].includes((await req("GET", `/api/v1/agent/properties/${propA?.id}`, cB)).status));

  console.log("\n=== Unit access ===");
  // Agent A can list units in propA
  check("agent A GET propA units → 200", (await req("GET", `/api/v1/agent/properties/${propA?.id}/units`, cA)).status === 200);
  // Agent A can see unit detail in propA
  check("agent A GET propA unit detail → 200", (await req("GET", `/api/v1/agent/properties/${propA?.id}/units/${unitA?.id}`, cA)).status === 200);
  // Agent A CANNOT see propB's units
  check("agent A CANNOT list propB units → 403/404", [403, 404].includes((await req("GET", `/api/v1/agent/properties/${propB?.id}/units`, cA)).status));
  // Cross-property: agent A tries to access unitB through propA's URL
  check("agent A CANNOT access propB's unit via propA URL → 404", (await req("GET", `/api/v1/agent/properties/${propA?.id}/units/${unitB?.id}`, cA)).status === 404);

  console.log("\n=== Profile update (mass-assignment) ===");
  const rPatch = await req("PATCH", "/api/v1/agent/profile", cA);
  // PATCH with no body → fail
  check("PATCH with no body → 400", rPatch.status === 400);

  console.log("\n=== Assignment acceptance ===");
  const { data: pendingA } = await admin.from("property_agent_assignments").insert({
    property_id: propB?.id, landlord_user_id: llProf?.id, agent_user_id: profiles[agA.email],
    scope: "listing_agent", status: "pending",
    starts_at: new Date().toISOString().split("T")[0],
  }).select("id").single();
  const { data: pendingExpired } = await admin.from("property_agent_assignments").insert({
    property_id: propA?.id, landlord_user_id: llProf?.id, agent_user_id: profiles[agA.email],
    scope: "listing_agent", status: "pending",
    starts_at: new Date(Date.now() - 60 * 86400000).toISOString().split("T")[0],
    expires_at: new Date(Date.now() - 1 * 86400000).toISOString().split("T")[0],
  }).select("id").single();
  const { data: pendingReject } = await admin.from("property_agent_assignments").insert({
    property_id: propA?.id, landlord_user_id: llProf?.id, agent_user_id: profiles[agB.email],
    scope: "listing_agent", status: "pending",
    starts_at: new Date().toISOString().split("T")[0],
  }).select("id").single();
  const { data: pendingNonAgent } = await admin.from("property_agent_assignments").insert({
    property_id: propB?.id, landlord_user_id: llProf?.id, agent_user_id: profiles[nonAg.email],
    scope: "listing_agent", status: "pending",
    starts_at: new Date().toISOString().split("T")[0],
  }).select("id").single();
  const { data: pendingSuspended } = await admin.from("property_agent_assignments").insert({
    property_id: propB?.id, landlord_user_id: llProf?.id, agent_user_id: profiles[susp.email],
    scope: "listing_agent", status: "pending",
    starts_at: new Date().toISOString().split("T")[0],
  }).select("id").single();
  if (pendingA?.id) {
    const accepted = await req("POST", `/api/v1/agent/assignments/${pendingA.id}/accept`, cA);
    check("invited agent accepts pending assignment → 200", accepted.status === 200, `got ${accepted.status}`);
    const { data: acceptedRow } = await admin.from("property_agent_assignments").select("status").eq("id", pendingA.id).single();
    check("acceptance changes pending row to approved", acceptedRow?.status === "approved");
    check("second acceptance is rejected → 409", (await req("POST", `/api/v1/agent/assignments/${pendingA.id}/accept`, cA)).status === 409);
    if (pendingExpired?.id) {
      check("expired pending invitation cannot be accepted → 409", (await req("POST", `/api/v1/agent/assignments/${pendingExpired.id}/accept`, cA)).status === 409);
    }
  } else {
    check("pending agent assignment fixture created", false);
  }
  if (pendingReject?.id) {
    const rejected = await req("POST", `/api/v1/agent/assignments/${pendingReject.id}/reject`, cB, { reason: "Declining this invitation" });
    check("invited agent rejects pending assignment → 200", rejected.status === 200, `got ${rejected.status}`);
    const { data: rejectedRow } = await admin.from("property_agent_assignments").select("status").eq("id", pendingReject.id).single();
    check("rejection transitions invitation to rejected", rejectedRow?.status === "rejected");
    check("repeat rejection is rejected → 409", (await req("POST", `/api/v1/agent/assignments/${pendingReject.id}/reject`, cB, { reason: "Retry" })).status === 409);
  }
  if (pendingNonAgent?.id) {
    check("non-agent cannot reject an invitation → 403", (await req("POST", `/api/v1/agent/assignments/${pendingNonAgent.id}/reject`, cN, { reason: "No" })).status === 403);
    check("non-agent cannot accept an invitation → 403", (await req("POST", `/api/v1/agent/assignments/${pendingNonAgent.id}/accept`, cN)).status === 403);
  }
  if (pendingSuspended?.id) {
    check("suspended agent cannot accept an invitation → 403", (await req("POST", `/api/v1/agent/assignments/${pendingSuspended.id}/accept`, cS)).status === 403);
  }

  console.log("\n=== Atomic property verification submission ===");
  const { data: propDraft, error: propDraftError } = await admin.from("properties").insert({
    name: "AgentDraftSubmit", property_type: "hostel_block", status: "draft",
  }).select().single();
  if (propDraft?.id && llProf?.id) {
    const { error: ownershipError } = await admin.from("property_ownerships").insert({
      property_id: propDraft.id, landlord_user_id: llProf.id,
    });
    if (ownershipError) throw new Error(`Property submission ownership fixture failed: ${ownershipError.message}`);

    // Property verification is prepared by the verified owner. The assigned
    // Agent may submit that prepared case, but cannot fabricate ownership
    // evidence or create the owner-only draft case.
    const { data: propertyCase, error: caseError } = await admin.from("verification_cases").insert({
      entity_type: "property",
      entity_property_id: propDraft.id,
      status: "not_submitted",
    }).select("id").single();
    if (caseError || !propertyCase?.id) {
      throw new Error(`Property verification case fixture failed: ${caseError?.message ?? "missing case"}`);
    }
    check(
      "Agent cannot approve financial payouts",
      (await req("POST", `/api/v1/admin/finance/payouts/${randomUUID()}/approve`, cA, { reason: "Agent payout approval must be prohibited" })).status === 403,
    );
    check(
      "Agent cannot approve refunds",
      (await req("POST", `/api/v1/admin/finance/refunds/${randomUUID()}/approve`, cA, { reason: "Agent refund approval must be prohibited" })).status === 403,
    );
    check(
      "Agent cannot browse the administrative user directory",
      (await req("GET", "/api/v1/admin/users", cA)).status === 403,
    );

    const evidencePaths: string[] = [];
    for (const evidenceType of ["address", "ownership"] as const) {
      const storagePath = `${propertyCase.id}/${randomUUID()}`;
      const { error: uploadError } = await admin.storage.from("verification-evidence").upload(
        storagePath,
        Buffer.from(`NetLodge TEST fixture: ${evidenceType} evidence`),
        { contentType: "application/pdf", upsert: false },
      );
      if (uploadError) throw new Error(`Property evidence storage fixture failed: ${uploadError.message}`);
      evidencePaths.push(storagePath);
      const { error: documentError } = await admin.from("verification_documents").insert({
        verification_case_id: propertyCase.id,
        evidence_type: evidenceType,
        storage_path: storagePath,
        uploaded_by: llProf.id,
      });
      if (documentError) throw new Error(`Property evidence metadata fixture failed: ${documentError.message}`);
    }

    const { data: draftAssignment, error: assignmentError } = await admin.from("property_agent_assignments").insert({
      property_id: propDraft.id, landlord_user_id: llProf.id, agent_user_id: profiles[agA.email],
      scope: "listing_agent", status: "approved",
      starts_at: new Date().toISOString().split("T")[0],
    }).select("id").single();
    if (assignmentError || !draftAssignment?.id) {
      throw new Error(`Property submission assignment fixture failed: ${assignmentError?.message ?? "missing assignment"}`);
    }
    const grant = await req("PUT", `/api/v1/landlord/agents/${draftAssignment.id}/permissions`, cLandlord, {
      permissions: ["agent.properties.update_assigned"],
    });
    check("owner grants property-update capability for verification submission → 200", grant.status === 200, `got ${grant.status} ${JSON.stringify(grant.json)}`);

    const submitted = await req("POST", `/api/v1/agent/properties/${propDraft.id}/submit`, cA);
    check(
      "assigned listing agent submits owner-prepared draft → 200",
      submitted.status === 200,
      `got ${submitted.status} ${JSON.stringify(submitted.json)}`,
    );
    const caseId = (submitted.json as { data?: { verification_case_id?: string } })?.data?.verification_case_id;
    const { data: statusRow } = await admin.from("properties").select("status, verification_status").eq("id", propDraft.id).single();
    const { data: caseRow } = await admin.from("verification_cases").select("id, entity_property_id, entity_user_id, status").eq("id", propertyCase.id).single();
    check(
      "property and owner-prepared case transition atomically",
      statusRow?.status === "pending_verification"
        && statusRow?.verification_status === "pending"
        && caseRow?.status === "pending"
        && caseRow?.entity_property_id === propDraft.id
        && caseRow?.entity_user_id == null
        && caseId === propertyCase.id,
    );
    check(
      "Agent cannot approve a reviewable property verification case → 403",
      (await req("POST", `/api/v1/admin/verification/cases/${propertyCase.id}/approve`, cA, { reason: "Agent approval must be prohibited" })).status === 403,
    );
    const duplicate = await req("POST", `/api/v1/agent/properties/${propDraft.id}/submit`, cA);
    check("duplicate property submission rejected → 409", duplicate.status === 409, `got ${duplicate.status}`);

    await admin.from("verification_cases").delete().eq("id", propertyCase.id);
    await admin.storage.from("verification-evidence").remove(evidencePaths);
    await admin.from("properties").delete().eq("id", propDraft.id);
  } else {
    check("draft property fixture created", false, propDraftError?.message ?? "property fixture missing");
  }

  console.log("\n=== Landlord agent invitation (atomic + role-gated) ===");
  const { data: propInvite } = await admin.from("properties").insert({
    name: "AgentInviteProperty", property_type: "hostel_block", status: "draft",
  }).select().single();
  if (propInvite?.id && llProf?.id) {
    await admin.from("property_ownerships").insert({ property_id: propInvite.id, landlord_user_id: llProf.id });
    const { data: revokedUnit, error: revokedUnitError } = await admin.from("units").insert({
      property_id: propInvite.id, name: "RevocationScopeUnit", unit_type: "single_room", rent_kobo: 10000000,
    }).select("id").single();
    if (revokedUnitError || !revokedUnit?.id) throw new Error(`Revocation unit fixture failed: ${revokedUnitError?.message ?? "missing unit"}`);
    const invite = await fetch(`${BASE}/api/v1/landlord/agents`, {
      method: "POST", headers: { cookie: cLandlord, "content-type": "application/json" },
      body: JSON.stringify({ property_id: propInvite.id, agent_user_id: profiles[agA.email] }),
    });
    const inviteBody = await invite.json().catch(() => null) as { data?: { assignment_id?: string } } | null;
    check("landlord invites active agent → 200", invite.status === 200, `got ${invite.status}`);
    check("duplicate pending invitation rejected → 409", (await fetch(`${BASE}/api/v1/landlord/agents`, {
      method: "POST", headers: { cookie: cLandlord, "content-type": "application/json" },
      body: JSON.stringify({ property_id: propInvite.id, agent_user_id: profiles[agA.email] }),
    })).status === 409);
    check("landlord cannot invite non-agent → 400", (await fetch(`${BASE}/api/v1/landlord/agents`, {
      method: "POST", headers: { cookie: cLandlord, "content-type": "application/json" },
      body: JSON.stringify({ property_id: propInvite.id, agent_user_id: profiles[nonAg.email] }),
    })).status === 400);
    if (inviteBody?.data?.assignment_id) {
      const { data: row } = await admin.from("property_agent_assignments").select("status").eq("id", inviteBody.data.assignment_id).single();
      check("invitation and audit-backed assignment created", row?.status === "pending");
      const approved = await req("POST", `/api/v1/landlord/agents/${inviteBody.data.assignment_id}/approve`, cLandlord);
      check("landlord approves pending assignment → 200", approved.status === 200, `got ${approved.status}`);
      const { data: approvedRow } = await admin.from("property_agent_assignments").select("status").eq("id", inviteBody.data.assignment_id).single();
      check("approval transitions invitation to approved", approvedRow?.status === "approved");
      const revoked = await req("POST", `/api/v1/landlord/agents/${inviteBody.data.assignment_id}/revoke`, cLandlord, { reason: "Test revocation" });
      check("landlord revokes approved assignment → 200", revoked.status === 200, `got ${revoked.status}`);
      const { data: revokedRow } = await admin.from("property_agent_assignments").select("status").eq("id", inviteBody.data.assignment_id).single();
      check("revocation transitions assignment to revoked", revokedRow?.status === "revoked");
      const revokedPropertyAccess = await req("GET", `/api/v1/agent/properties/${propInvite.id}`, cA);
      check("revoked Agent immediately loses property access → 403/404", [403, 404].includes(revokedPropertyAccess.status), `got ${revokedPropertyAccess.status}`);
      const revokedUnitAccess = await req("GET", `/api/v1/agent/properties/${propInvite.id}/units/${revokedUnit.id}`, cA);
      check("revoked Agent cannot access a known unit ID after assignment revocation → 403/404", [403, 404].includes(revokedUnitAccess.status), `got ${revokedUnitAccess.status}`);
    }
    await admin.from("units").delete().eq("id", revokedUnit.id);
    await admin.from("properties").delete().eq("id", propInvite.id);
  } else {
    check("landlord invitation property fixture created", false);
  }

  // Cleanup
  await admin.from("properties").delete().eq("id", propA?.id);
  await admin.from("properties").delete().eq("id", propB?.id);
  for (const u of users) await admin.auth.admin.deleteUser(u.id);
  await admin.auth.admin.deleteUser(llData?.user?.id ?? "");

  console.log(`\n==== AGENT HTTP RESULT: ${P} passed, ${F} failed ====`);
  return F === 0;
}

main().then((ok) => process.exit(ok ? 0 : 1)).catch((e) => { console.error(e); process.exit(1); });
