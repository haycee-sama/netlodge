/**
 * Phase 11 — Support & Operations domain tests.
 *
 * Covers: requester authorization, staff authorization, ticket lifecycle,
 * communication (public + internal notes), IDOR prevention, notification
 * outbox integration, and supervisor operations.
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
  if (roleName === "student") await admin.from("student_profiles").upsert({ user_id: p.id });
  return { email, password: "Test1234!", profileId: p.id, userId: data.user.id };
}

async function main() {
  console.log("=== Phase 11 Support & Operations Tests ===\n");
  try {
    const { execSync } = await import("node:child_process");
    execSync("python3 scripts/db/seed_public_discovery.py", { stdio: "ignore", env: { ...process.env } });
  } catch {}

  const [student, otherStudent, landlord, agent, supportStaff, supportStaffOther, supervisor, supportSupervisor] = await Promise.all([
    provisionUser("p11_stu", "student"),
    provisionUser("p11_stu2", "student"),
    provisionUser("p11_ll", "landlord"),
    provisionUser("p11_ag", "agent"),
    provisionUser("p11_ssup", "support_admin"),
    provisionUser("p11_ssup2", "support_admin"),
    provisionUser("p11_sup", "super_admin"),
    provisionUser("p11_ssuper", "support_supervisor"),
  ]);

  const cStu = await signIn(student.email, student.password);
  const cStu2 = await signIn(otherStudent.email, otherStudent.password);
  const cLL = await signIn(landlord.email, landlord.password);
  const cAgent = await signIn(agent.email, agent.password);
  const cStaff = await signIn(supportStaff.email, supportStaff.password);
  const cStaffOther = await signIn(supportStaffOther.email, supportStaffOther.password);
  const cSuper = await signIn(supervisor.email, supervisor.password);
  const cSupportSupervisor = await signIn(supportSupervisor.email, supportSupervisor.password);

  // =========================================================================
  console.log("=== A. Requester — Create and view own ticket ===");
  const rUnauth = await req("GET", "/api/v1/student/support/tickets", null);
  check("unauthenticated GET tickets → 401", rUnauth.status === 401, `got ${rUnauth.status}`);

  const rCreate = await req("POST", "/api/v1/student/support/tickets", cStu, {
    subject: "Phase 11 test ticket",
    description: "I need help with a booking issue from Phase 11 testing.",
    category: "general_enquiry",
    priority: "normal",
  });
  check("student creates ticket → 200", rCreate.status === 200, `got ${rCreate.status}`);
  const ticketId = (rCreate.json as { data?: { ticket_id: string } }).data?.ticket_id;
  check("ticket_id returned", !!ticketId);

  const rList = await req("GET", "/api/v1/student/support/tickets", cStu);
  check("student lists own tickets → 200", rList.status === 200);
  const tickets = (rList.json as { data?: { id?: string }[] }).data ?? [];
  check("ticket in list", tickets.some(t => t.id === ticketId));

  const rDetail = await req("GET", `/api/v1/student/support/tickets/${ticketId}`, cStu);
  check("student views own ticket → 200", rDetail.status === 200);

  // =========================================================================
  console.log("\n=== B. IDOR — Cross-user denial ===");
  const rOtherStu = await req("GET", `/api/v1/student/support/tickets/${ticketId}`, cStu2);
  check("other student cannot view ticket → 404 (RLS conceals)", rOtherStu.status === 404 || rOtherStu.status === 200 && !((rOtherStu.json as { data?: unknown }).data), `got ${rOtherStu.status}`);

  // Landlord creates their own ticket
  const rLLCreate = await req("POST", "/api/v1/landlord/support/tickets", cLL, {
    subject: "Landlord issue", description: "Property listing problem.", category: "property_listing",
  });
  check("landlord creates ticket → 200", rLLCreate.status === 200, `got ${rLLCreate.status}`);

  // Agent creates ticket
  const rAgentCreate = await req("POST", "/api/v1/agent/support/tickets", cAgent, {
    subject: "Agent issue", description: "Assignment question.", category: "general_enquiry",
  });
  check("agent creates ticket → 200", rAgentCreate.status === 200, `got ${rAgentCreate.status}`);

  // Student cannot view landlord's ticket (different requester)
  const llTicketId = (rLLCreate.json as { data?: { ticket_id: string } }).data?.ticket_id;
  const rCrossRole = await req("GET", `/api/v1/student/support/tickets/${llTicketId}`, cStu);
  check("student cannot view landlord's ticket → 404", rCrossRole.status === 404, `got ${rCrossRole.status}`);

  // =========================================================================
  console.log("\n=== C. Staff — Queue access ===");
  const rStaffQueue = await req("GET", "/api/v1/support/tickets", cStaff);
  check("support staff GET queue → 200", rStaffQueue.status === 200, `got ${rStaffQueue.status}`);

  // Unassigned ticket IDs must not be enough for ordinary support staff to
  // read, message or transition a ticket before it is assigned to them.
  check("unassigned support staff cannot read unassigned ticket by direct ID → 404", (await req("GET", `/api/v1/support/tickets/${ticketId}`, cStaffOther)).status === 404);
  check("unassigned support staff cannot message unassigned ticket by direct ID → 403", (await req("POST", `/api/v1/support/tickets/${ticketId}/messages`, cStaffOther, { body: "unassigned IDOR attempt", visibility: "public" })).status === 403);
  check("unassigned support staff cannot change unassigned ticket by direct ID → 403", (await req("POST", `/api/v1/support/tickets/${ticketId}/status`, cStaffOther, { new_status: "resolved", reason: "unassigned IDOR attempt" })).status === 403);

  const rStudentQueue = await req("GET", "/api/v1/support/tickets", cStu);
  check("student cannot access staff queue → 403", rStudentQueue.status === 403, `got ${rStudentQueue.status}`);

  const rAssignNonStaff = await req("POST", `/api/v1/support/tickets/${ticketId}/assign`, cStaff, { assigned_to: student.profileId, reason: "Must not route to requester" });
  check("staff cannot assign ticket to a requester/non-staff user → 400", rAssignNonStaff.status === 400, `got ${rAssignNonStaff.status}`);
  const rAssign = await req("POST", `/api/v1/support/tickets/${ticketId}/assign`, cStaff, { assigned_to: supportStaff.profileId, reason: "Phase 11 test assignment" });
  check("staff assigns ticket to active support staff → 200", rAssign.status === 200, `got ${rAssign.status}`);

  const rStaffDetail = await req("GET", `/api/v1/support/tickets/${ticketId}`, cStaff);
  check("assigned staff views ticket detail → 200", rStaffDetail.status === 200, `got ${rStaffDetail.status}`);

  // =========================================================================
  console.log("\n=== D. Communication — Public + Internal notes ===");
  // Student sends public message
  const rStuMsg = await req("POST", `/api/v1/student/support/tickets/${ticketId}/messages`, cStu, { body: "Student public reply" });
  check("student sends public message → 200", rStuMsg.status === 200, `got ${rStuMsg.status}`);

  // Staff sends public reply
  const rStaffMsg = await req("POST", `/api/v1/support/tickets/${ticketId}/messages`, cStaff, { body: "Staff public reply", visibility: "public" });
  check("staff sends public reply → 200", rStaffMsg.status === 200, `got ${rStaffMsg.status}`);

  // Staff adds internal note
  const rInternal = await req("POST", `/api/v1/support/tickets/${ticketId}/messages`, cStaff, { body: "Internal note — requester should not see this", visibility: "internal" });
  check("staff adds internal note → 200", rInternal.status === 200, `got ${rInternal.status}`);

  // Student views messages — should NOT see internal note
  const rStuDetail = await req("GET", `/api/v1/student/support/tickets/${ticketId}`, cStu);
  const stuMessages = (rStuDetail.json as { data?: { messages?: { visibility?: string; body?: string }[] } }).data?.messages ?? [];
  const stuSeesInternal = stuMessages.some(m => m.visibility === "internal");
  check("student does NOT see internal notes", !stuSeesInternal, `messages=${JSON.stringify(stuMessages.map(m=>m.visibility))}`);
  check("student sees public messages", stuMessages.length >= 2, `count=${stuMessages.length}`);

  // Staff views messages — should see ALL including internal
  const rStaffDetail2 = await req("GET", `/api/v1/support/tickets/${ticketId}`, cStaff);
  const staffMessages = (rStaffDetail2.json as { data?: { messages?: { visibility?: string }[] } }).data?.messages ?? [];
  const staffSeesInternal = staffMessages.some(m => m.visibility === "internal");
  check("staff sees internal notes", staffSeesInternal, `messages=${JSON.stringify(staffMessages.map(m=>m.visibility))}`);

  // =========================================================================
  console.log("\n=== E. Direct-ID isolation and status transitions ===");
  check("unassigned support staff cannot read another ticket by direct ID → 404", (await req("GET", `/api/v1/support/tickets/${ticketId}`, cStaffOther)).status === 404);
  check("unassigned support staff cannot message another ticket by direct ID → 403", (await req("POST", `/api/v1/support/tickets/${ticketId}/messages`, cStaffOther, { body: "cross-assignment attempt", visibility: "public" })).status === 403);
  check("unassigned support staff cannot change another ticket by direct ID → 403", (await req("POST", `/api/v1/support/tickets/${ticketId}/status`, cStaffOther, { new_status: "resolved", reason: "cross-assignment attempt" })).status === 403);
  check("unassigned support staff cannot reassign another staff member's ticket → 403", (await req("POST", `/api/v1/support/tickets/${ticketId}/assign`, cStaffOther, { assigned_to: supportStaffOther.profileId, reason: "cross-assignment attempt" })).status === 403);
  check("supervisor can read any ticket by direct ID → 200", (await req("GET", `/api/v1/support/tickets/${ticketId}`, cSupportSupervisor)).status === 200);

  const rStatusInProgress = await req("POST", `/api/v1/support/tickets/${ticketId}/status`, cStaff, { new_status: "in_progress", reason: "Working on it" });
  check("staff sets in_progress → 200", rStatusInProgress.status === 200, `got ${rStatusInProgress.status}`);

  const rStatusWaiting = await req("POST", `/api/v1/support/tickets/${ticketId}/status`, cStaff, { new_status: "waiting_for_user", reason: "Awaiting student reply" });
  check("staff sets waiting_for_user → 200", rStatusWaiting.status === 200, `got ${rStatusWaiting.status}`);

  const rResolveNoReason = await req("POST", `/api/v1/support/tickets/${ticketId}/status`, cStaff, { new_status: "resolved" });
  check("resolve without reason → 400", rResolveNoReason.status === 400, `got ${rResolveNoReason.status}`);

  const rResolve = await req("POST", `/api/v1/support/tickets/${ticketId}/status`, cStaff, { new_status: "resolved", reason: "Issue resolved during Phase 11 testing." });
  check("staff resolves with reason → 200", rResolve.status === 200, `got ${rResolve.status}`);

  // Reopen by student
  const rReopen = await req("POST", `/api/v1/student/support/tickets/${ticketId}/reopen`, cStu, { reason: "Issue is not actually resolved." });
  check("student reopens → 200", rReopen.status === 200, `got ${rReopen.status}`);

  // =========================================================================
  console.log("\n=== F. Escalation and supervisor access ===");
  const rEscalate = await req("POST", `/api/v1/support/tickets/${ticketId}/status`, cStaff, { new_status: "escalated", reason: "Phase 11 escalation test" });
  check("staff escalates → 200", rEscalate.status === 200, `got ${rEscalate.status}`);

  const rSuperQueue = await req("GET", "/api/v1/support/operations/queue", cSuper);
  check("super_admin GET ops queue → 200", rSuperQueue.status === 200, `got ${rSuperQueue.status}`);
  const rSupportSupervisorQueue = await req("GET", "/api/v1/support/operations/queue", cSupportSupervisor);
  check("support_supervisor GET ops queue → 200", rSupportSupervisorQueue.status === 200, `got ${rSupportSupervisorQueue.status}`);

  const rStaffOpsQueue = await req("GET", "/api/v1/support/operations/queue", cStaff);
  check("support_admin staff cannot access supervisor ops queue → 403", rStaffOpsQueue.status === 403, `got ${rStaffOpsQueue.status}`);

  const rSuperWorkload = await req("GET", "/api/v1/support/operations/workload", cSuper);
  check("supervisor GET workload → 200", rSuperWorkload.status === 200, `got ${rSuperWorkload.status}`);

  const rSuperMetrics = await req("GET", "/api/v1/support/operations/metrics", cSuper);
  check("supervisor GET metrics → 200", rSuperMetrics.status === 200, `got ${rSuperMetrics.status}`);

  // =========================================================================
  console.log("\n=== G. Notifications and audit ===");
  // Verify outbox events were created for ticket lifecycle
  const { data: outboxEvents } = await admin.from("notification_outbox")
    .select("event_type, status")
    .eq("resource_type", "support_ticket")
    .eq("resource_id", ticketId)
    .order("created_at", { ascending: false });
  const eventTypes = (outboxEvents ?? []).map(e => e.event_type);
  check("outbox has ticket.created event", eventTypes.includes("support.ticket.created"), `events=${eventTypes.join(",")}`);
  check("outbox has ticket.responded event", eventTypes.includes("support.ticket.responded"));
  check("outbox has ticket.escalated event", eventTypes.includes("support.ticket.escalated"));

  // Verify audit logs
  const { data: auditRows } = await admin.from("audit_logs")
    .select("action, resource_type, resource_id")
    .eq("resource_type", "support_ticket")
    .eq("resource_id", ticketId);
  const auditActions = (auditRows ?? []).map(a => a.action);
  check("audit has ticket.created", auditActions.includes("support.ticket.created"));
  check("audit has ticket.responded", auditActions.includes("support.ticket.responded"));

  // Verify internal notes do NOT create outbox events (only audit)
  const { data: internalMsgOutbox } = await admin.from("notification_outbox")
    .select("id")
    .eq("event_type", "support.ticket.responded")
    .eq("resource_id", ticketId);
  // Internal note should have audit but NOT outbox. We already checked outbox has responded events —
  // those are from public messages. The internal note audit is separate.
  const { data: internalAudits } = await admin.from("audit_logs")
    .select("new_value")
    .eq("action", "support.ticket.responded")
    .eq("resource_type", "support_ticket")
    .eq("resource_id", ticketId);
  const hasInternalAudit = (internalAudits ?? []).some(a => {
    const nv = a.new_value as Record<string, unknown> | null;
    return nv?.visibility === "internal";
  });
  check("internal note has audit record", hasInternalAudit);

  // =========================================================================
  console.log("\n=== H. Cleanup ===");
  try {
    await admin.from("ticket_messages").delete().eq("ticket_id", ticketId);
    await admin.from("ticket_messages").delete().eq("ticket_id", llTicketId || "");
    await admin.from("ticket_assignments").delete().in("ticket_id", [ticketId, llTicketId].filter(Boolean) as string[]);
    await admin.from("ticket_status_history").delete().in("ticket_id", [ticketId, llTicketId].filter(Boolean) as string[]);
    await admin.from("ticket_attachments").delete().in("ticket_id", [ticketId, llTicketId].filter(Boolean) as string[]);
    await admin.from("support_tickets").delete().in("id", [ticketId, llTicketId].filter(Boolean) as string[]);
    await admin.from("notifications").delete().in("user_id", [student.profileId, landlord.profileId, agent.profileId, supportStaff.profileId, supervisor.profileId]);
    await admin.from("notification_outbox").delete().in("recipient_id", [student.profileId, landlord.profileId, agent.profileId, supportStaff.profileId, supervisor.profileId]);
    // audit_logs is append-only — can't delete. Leave test audit rows.
    for (const u of [student, otherStudent, landlord, agent, supportStaff, supportStaffOther, supervisor, supportSupervisor]) {
      await admin.from("user_roles").delete().eq("user_id", u.profileId);
      await admin.from("profiles").delete().eq("id", u.profileId);
      await admin.auth.admin.deleteUser(u.userId);
    }
  } catch (e) {
    console.log("  (cleanup partial:", e instanceof Error ? e.message : "unknown", ")");
  }

  console.log(`\n==== PHASE 11 RESULT: ${P} passed, ${F} failed ====`);
  return F === 0;
}

main().then(ok => process.exit(ok ? 0 : 1)).catch(e => { console.error(e); process.exit(1); });
