/**
 * Phase 6 — Booking Engine HTTP integration tests.
 * ===========================================================================
 * Tests the student, landlord, and agent booking APIs against the live
 * Next.js server + real TEST Supabase project. Covers:
 *   - Authentication & authorization (401 / 403 / permission checks).
 *   - Student booking creation, retrieval, cancellation.
 *   - Landlord booking visibility + check-in/check-out.
 *   - Agent read-only booking access (no mutation endpoints).
 *   - Cost snapshot correctness + immutability.
 *   - Idempotency (replay returns same booking; conflict on different payload).
 *   - Concurrency (overlapping dates, cross-unit independence, expired holds).
 *   - Lifecycle transitions (allowed + invalid).
 *   - Security (no IDOR, no client-controlled status/cost/student_id).
 */
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { createHash } from "node:crypto";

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
  const s = createServerClient(URL, ANON, {
    cookies: {
      getAll: () => Array.from(jar.entries()).map(([n, v]) => ({ name: n, value: v })),
      setAll: (ts) => ts.forEach(({ name, value }) => jar.set(name, value)),
    },
  });
  const { error } = await s.auth.signInWithPassword({ email, password: pw });
  if (error) throw new Error(`signin ${email}: ${error.message}`);
  return Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join("; ");
}

async function req(method: string, path: string, cookie: string | null, body?: unknown, headers?: Record<string, string>) {
  const h: Record<string, string> = {};
  if (cookie) h["cookie"] = cookie;
  if (body) h["content-type"] = "application/json";
  if (headers) Object.assign(h, headers);
  const r = await fetch(`${BASE}${path}`, {
    method, headers: h, body: body ? JSON.stringify(body) : undefined,
  });
  let j: unknown = null;
  try { j = JSON.parse(await r.text()); } catch {}
  return { status: r.status, json: j };
}

async function provisionUser(suffix: string, roleName: string) {
  const ts = Date.now();
  const email = `${suffix}_${ts}@test.netlodge`;
  const { data, error } = await admin.auth.admin.createUser({
    email, password: "Test1234!", email_confirm: true,
  });
  if (error) throw new Error(`createUser ${suffix}: ${error.message}`);
  const userId = data.user.id;
  let profileId: string | null = null;
  for (let i = 0; i < 20; i++) {
    const { data: p } = await admin.from("profiles").select("id").eq("auth_user_id", userId).maybeSingle();
    if (p) { profileId = p.id; break; }
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!profileId) throw new Error(`profile not provisioned for ${suffix}`);
  await admin.from("profiles").update({ account_status: "active" }).eq("id", profileId);
  const { data: r } = await admin.from("roles").select("id").eq("name", roleName).single();
  if (!r) throw new Error(`role ${roleName} not found`);
  await admin.from("user_roles").insert({
    user_id: profileId, role_id: r.id, status: "active", assigned_by: profileId,
  });
  if (roleName === "landlord") {
    await admin.from("landlord_profiles").upsert({
      user_id: profileId, verification_status: "approved", verified_at: "2026-01-01T00:00:00Z",
    });
  }
  if (roleName === "student") {
    // Booking integration cases exercise the post-KYC booking lifecycle.
    // Keep KYC approval explicit in this disposable fixture.
    const { error: studentProfileError } = await admin.from("student_profiles").update({
      verification_status: "approved",
      verified_at: "2026-01-01T00:00:00Z",
    }).eq("user_id", profileId);
    if (studentProfileError) throw new Error(`student KYC fixture failed: ${studentProfileError.message}`);
    const { data: isStudentVerified, error: verificationCheckError } = await (admin as any).rpc("is_verified", {
      p_user: profileId,
      p_type: "student",
    });
    if (verificationCheckError || isStudentVerified !== true) {
      throw new Error(`student KYC fixture is not approved: ${verificationCheckError?.message ?? String(isStudentVerified)}`);
    }
  }
  if (roleName === "agent") {
    await admin.from("agent_profiles").upsert({ user_id: profileId, verification_status: "approved", verified_at: "2026-01-01T00:00:00Z" });
  }
  return { email, password: "Test1234!", profileId, userId };
}

async function main() {
  console.log("=== Phase 6 Booking Engine HTTP Tests ===\n");

  // Seed reference data + a landlord with a published property + units, if not already present.
  // Reuse the Phase 5.7 seed (idempotent).
  console.log("seeding reference data...");
  if (process.env.NETLODGE_SKIP_TEST_SEED !== "true") {
    const { execSync } = await import("node:child_process");
    execSync("python3 scripts/db/seed_public_discovery.py", { stdio: "inherit", env: { ...process.env } });
  }

  // Fetch the seed landlord + first published property + its units.
  const { data: seedLandlord } = await admin.from("profiles")
    .select("id, email").eq("email", "seed_landlord_phase57@test.netlodge").maybeSingle();
  if (!seedLandlord) throw new Error("seed landlord not found — run seed_public_discovery.py first");
  // Sign in as the seed landlord (we know the password).

  const { data: seedProps } = await admin.from("properties")
    .select("id, slug, name").eq("status", "published").order("created_at").limit(2);
  if (!seedProps || seedProps.length < 1) throw new Error("no published seed properties");
  const property = seedProps[0];

  const { data: seedUnits } = await admin.from("units")
    .select("id, name, unit_type, status, rent_kobo, property_id")
    .eq("property_id", property.id).order("name");
  if (!seedUnits || seedUnits.length < 2) throw new Error("need at least 2 units on the seed property");
  // Find two 'available' units (or just take the first two regardless of status for the test).
  const unit1 = seedUnits[0];
  const unit2 = seedUnits[1];

  // Provision fresh users.
  const [student1, student2, otherLandlord, agentUser] = await Promise.all([
    provisionUser("stu1_p6", "student"),
    provisionUser("stu2_p6", "student"),
    provisionUser("landlord2_p6", "landlord"),
    provisionUser("agent_p6", "agent"),
  ]);
  const cStu1 = await signIn(student1.email, student1.password);
  const cStu2 = await signIn(student2.email, student2.password);
  const cOtherLandlord = await signIn(otherLandlord.email, otherLandlord.password);
  const cAgent = await signIn(agentUser.email, agentUser.password);

  // Assign the agent to the seed property.
  const { data: agentAssignment, error: agentAssignmentError } = await admin
    .from("property_agent_assignments")
    .insert({
      property_id: property.id,
      landlord_user_id: seedLandlord.id,
      agent_user_id: agentUser.profileId,
      scope: "property_manager",
      status: "approved",
      approved_by: seedLandlord.id,
      approved_at: new Date().toISOString(),
      starts_at: new Date().toISOString().slice(0, 10),
    })
    .select("id, property_id, agent_user_id, status, starts_at, expires_at")
    .single();
  if (agentAssignmentError || !agentAssignment) {
    throw new Error(`agent assignment fixture failed: ${agentAssignmentError?.message ?? "no row returned"}`);
  }
  const { data: readPermission, error: readPermissionError } = await admin
    .from("permissions")
    .select("id")
    .eq("code", "agent.units.manage_assigned")
    .single();
  if (readPermissionError || !readPermission) {
    throw new Error(`agent assignment permission fixture missing: ${readPermissionError?.message ?? "no permission row"}`);
  }
  const assignmentOwnerClient = createClient(URL, ANON, { auth: { persistSession: false } });
  const { error: assignmentOwnerSignInError } = await assignmentOwnerClient.auth.signInWithPassword({
    email: "seed_landlord_phase57@test.netlodge",
    password: "Test1234!",
  });
  if (assignmentOwnerSignInError) {
    throw new Error(`assignment owner sign-in failed: ${assignmentOwnerSignInError.message}`);
  }
  const { error: assignmentGrantError } = await assignmentOwnerClient
    .from("property_agent_assignment_permissions")
    .insert({
      assignment_id: agentAssignment.id,
      permission_id: readPermission.id,
      granted_by: seedLandlord.id,
    });
  await assignmentOwnerClient.auth.signOut();
  if (assignmentGrantError) {
    throw new Error(`agent assignment current-owner grant fixture failed: ${assignmentGrantError.message}`);
  }
  // Sign in for HTTP-cookie tests after the grant client has completed its
  // separate Auth session, avoiding refresh-token rotation of this cookie jar.
  const cLandlord = await signIn("seed_landlord_phase57@test.netlodge", "Test1234!");
  const { data: assignmentIsActive, error: assignmentCheckError } = await admin
    .from("property_agent_assignments")
    .select("id,status,starts_at,expires_at")
    .eq("id", agentAssignment.id)
    .eq("status", "approved")
    .lte("starts_at", new Date().toISOString().slice(0, 10))
    .or(`expires_at.is.null,expires_at.gte.${new Date().toISOString().slice(0, 10)}`)
    .maybeSingle();
  if (assignmentCheckError || !assignmentIsActive) {
    throw new Error(`agent assignment fixture is not active: ${assignmentCheckError?.message ?? "assignment not found or outside effective dates"}`);
  }

  // =========================================================================
  console.log("=== A. Authentication & authorization ===");
  const rUnauth = await req("GET", "/api/v1/student/bookings", null);
  check("unauthenticated GET student/bookings → 401", rUnauth.status === 401, `got ${rUnauth.status}`);

  const rLandlordList = await req("GET", "/api/v1/student/bookings", cLandlord);
  check("landlord GET student/bookings → 403 (no student.bookings.read_own)", rLandlordList.status === 403, `got ${rLandlordList.status}`);

  const rStuList = await req("GET", "/api/v1/student/bookings", cStu1);
  check("student GET student/bookings → 200", rStuList.status === 200, `got ${rStuList.status}`);

  // Agent booking list (read-only)
  const rAgentList = await req("GET", "/api/v1/agent/bookings?property_id=" + property.id, cAgent);
  check("agent GET agent/bookings → 200", rAgentList.status === 200, `got ${rAgentList.status}`);
  const noDelegatedBookingRead = (rAgentList.json as { data?: unknown[] })?.data ?? [];
  check("active assignment without agent.bookings.read_assigned grant exposes no bookings", noDelegatedBookingRead.length === 0, `got ${noDelegatedBookingRead.length}`);

  const rStuAgentList = await req("GET", "/api/v1/agent/bookings", cStu1);
  check("student GET agent/bookings → 403", rStuAgentList.status === 403, `got ${rStuAgentList.status}`);
  const forbiddenBody = JSON.stringify(rStuAgentList.json ?? {});
  check("cross-role denial omits database and schema diagnostics", !/(public\\.|auth\\.|storage\\.|schema|postgres|permission denied for table)/i.test(forbiddenBody));

  // Landlord booking list
  const rLandlordOwnList = await req("GET", "/api/v1/landlord/bookings", cLandlord);
  check("landlord GET landlord/bookings → 200", rLandlordOwnList.status === 200, `got ${rLandlordOwnList.status}`);

  // =========================================================================
  console.log("\n=== B. Booking creation ===");
  const checkIn = "2027-02-01";
  const checkOut = "2028-01-31";

  // Invalid unit ID
  const rBadUnit = await req("POST", "/api/v1/student/bookings", cStu1, {
    unit_id: "00000000-0000-0000-0000-000000000000",
    property_id: property.id,
    check_in: checkIn, check_out: checkOut,
  });
  check("invalid unit_id → 404", rBadUnit.status === 404 || rBadUnit.status === 400, `got ${rBadUnit.status}`);

  // Unit/property mismatch — use a unit from a DIFFERENT property.
  const { data: otherPropUnit } = await admin.from("units")
    .select("id, property_id").neq("property_id", property.id).limit(1).maybeSingle();
  if (otherPropUnit) {
    const rMismatch = await req("POST", "/api/v1/student/bookings", cStu1, {
      unit_id: otherPropUnit.id,
      property_id: property.id,
      check_in: checkIn, check_out: checkOut,
    });
    check("unit/property mismatch → 409 conflict", rMismatch.status === 409, `got ${rMismatch.status}`);
  }

  // Invalid dates (check_in after check_out)
  const rBadDates = await req("POST", "/api/v1/student/bookings", cStu1, {
    unit_id: unit1.id, property_id: property.id,
    check_in: "2028-01-31", check_out: "2027-02-01",
  });
  check("invalid dates (check_in after check_out) → 400", rBadDates.status === 400, `got ${rBadDates.status}`);

  // Past check_in
  const rPastDate = await req("POST", "/api/v1/student/bookings", cStu1, {
    unit_id: unit1.id, property_id: property.id,
    check_in: "2020-01-01", check_out: "2020-12-31",
  });
  check("past check_in → 400", rPastDate.status === 400, `got ${rPastDate.status}`);

  // Valid booking creation
  const rCreate = await req("POST", "/api/v1/student/bookings", cStu1, {
    unit_id: unit1.id, property_id: property.id,
    check_in: checkIn, check_out: checkOut,
    rental_period: "annual",
  });
  check("student creates valid booking → 200", rCreate.status === 200, `got ${rCreate.status} ${JSON.stringify(rCreate.json)}`);
  const bookingId = (rCreate.json as { data?: { booking_id: string } }).data?.booking_id;
  check("booking returns booking_id", !!bookingId);

  if (bookingId) {
    const { data: studentBookingNotice, error: studentNoticeError } = await admin.from("notification_outbox")
      .select("event_type,recipient_id,payload")
      .eq("resource_type", "booking").eq("resource_id", bookingId)
      .eq("event_type", "booking.created").eq("recipient_id", student1.profileId).maybeSingle();
    check("booking creation enqueues a student-owned notification", !studentNoticeError && !!studentBookingNotice, studentNoticeError?.message ?? "student outbox event missing");
    check("student booking notice uses student-facing copy and destination",
      !!studentBookingNotice
      && (studentBookingNotice.payload as Record<string, unknown>).message === "Your booking request has been submitted."
      && (studentBookingNotice.payload as Record<string, unknown>).href === "/student/bookings");

    const { data: landlordBookingNotice, error: landlordNoticeError } = await admin.from("notification_outbox")
      .select("event_type,recipient_id,payload")
      .eq("resource_type", "booking").eq("resource_id", bookingId)
      .eq("event_type", "booking_update").eq("recipient_id", seedLandlord.id).maybeSingle();
    check("booking creation still notifies the property owner", !landlordNoticeError && !!landlordBookingNotice, landlordNoticeError?.message ?? "landlord outbox event missing");
    check("property owner booking notice retains action-required copy",
      !!landlordBookingNotice
      && (landlordBookingNotice.payload as Record<string, unknown>).category === "action_required");
  }

  // The assignment initially has unit-management only. Booking visibility
  // remains denied until the landlord grants the explicit read capability.
  if (!bookingId) throw new Error("Booking fixture was not created");
  const bookingReadGrant = await req(
    "PUT",
    `/api/v1/landlord/agents/${agentAssignment.id}/permissions`,
    cLandlord,
    { permissions: ["agent.units.manage_assigned", "agent.bookings.read_assigned"] },
  );
  check("landlord explicitly delegates Agent booking reads → 200", bookingReadGrant.status === 200, `got ${bookingReadGrant.status}`);

  const rAgentAfterGrant = await req("GET", "/api/v1/agent/bookings?property_id=" + property.id, cAgent);
  const agentBookings = (rAgentAfterGrant.json as { data?: Array<Record<string, unknown>> })?.data ?? [];
  check("explicit booking-read grant exposes assigned-property booking → 200", rAgentAfterGrant.status === 200 && agentBookings.some((b) => b.id === bookingId), `got ${rAgentAfterGrant.status}, rows ${agentBookings.length}`);
  check("Agent booking list omits student identity", agentBookings.every((b) => !("student_id" in b) && !("student" in b)));
  if (otherPropUnit?.property_id) {
    const rAgentOtherProperty = await req("GET", "/api/v1/agent/bookings?property_id=" + otherPropUnit.property_id, cAgent);
    const otherPropertyBookings = (rAgentOtherProperty.json as { data?: unknown[] })?.data ?? [];
    check("Agent cannot enumerate bookings for an unassigned property", rAgentOtherProperty.status === 200 && otherPropertyBookings.length === 0, `got ${rAgentOtherProperty.status}, rows ${otherPropertyBookings.length}`);
  }
  const rAgentDetail = await req("GET", `/api/v1/agent/bookings/${bookingId}`, cAgent);
  const agentBookingDetail = (rAgentDetail.json as { data?: Record<string, unknown> })?.data;
  check("explicitly delegated Agent can read assigned booking detail", rAgentDetail.status === 200);
  check("Agent booking detail omits tenant identity and financial breakdown", !!agentBookingDetail && !("student_id" in agentBookingDetail) && !("student" in agentBookingDetail) && !("booking_cost_breakdowns" in agentBookingDetail) && !("cancellation_reason" in agentBookingDetail));
  const agentCheckInWithoutCoordination = await req("POST", `/api/v1/agent/bookings/${bookingId}/check-in`, cAgent, {});
  const agentCheckOutWithoutCoordination = await req("POST", `/api/v1/agent/bookings/${bookingId}/check-out`, cAgent, {});
  check("booking-read grant does not permit Agent check-in mutation → 403", agentCheckInWithoutCoordination.status === 403, `got ${agentCheckInWithoutCoordination.status}`);
  check("booking-read grant does not permit Agent check-out mutation → 403", agentCheckOutWithoutCoordination.status === 403, `got ${agentCheckOutWithoutCoordination.status}`);
  const prohibitedCoordinationGrant = await req(
    "PUT",
    `/api/v1/landlord/agents/${agentAssignment.id}/permissions`,
    cLandlord,
    { permissions: ["agent.units.manage_assigned", "agent.bookings.read_assigned", "agent.bookings.coordinate_assigned"] },
  );
  check("landlord cannot delegate prohibited Agent booking coordination → 400/403", prohibitedCoordinationGrant.status === 400 || prohibitedCoordinationGrant.status === 403, `got ${prohibitedCoordinationGrant.status}`);

  // Verify cost snapshot is correct: rent from unit, fees 5.5% + 10%.
  const { data: costRow } = await admin.from("booking_cost_breakdowns").select("*").eq("booking_id", bookingId).maybeSingle();
  if (costRow && unit1) {
    const expectedService = Math.round(Number(unit1.rent_kobo) * 0.055);
    const expectedFinding = Math.round(Number(unit1.rent_kobo) * 0.10);
    check("cost.rent_kobo = unit.rent_kobo", Number(costRow.rent_kobo) === Number(unit1.rent_kobo), `got ${costRow.rent_kobo} vs ${unit1.rent_kobo}`);
    check("cost.service_fee_kobo = round(rent * 0.055)", Number(costRow.service_fee_kobo) === expectedService, `got ${costRow.service_fee_kobo} vs ${expectedService}`);
    check("cost.finding_fee_kobo = round(rent * 0.10)", Number(costRow.finding_fee_kobo) === expectedFinding, `got ${costRow.finding_fee_kobo} vs ${expectedFinding}`);
    check("cost.total = rent + service + finding + legal + caution", Number(costRow.total_kobo) === Number(costRow.rent_kobo) + Number(costRow.service_fee_kobo) + Number(costRow.finding_fee_kobo) + Number(costRow.legal_fee_kobo) + Number(costRow.caution_fee_kobo));
  } else {
    check("cost snapshot row exists", false, "missing");
  }

  // Status history
  const { data: history } = await admin.from("booking_status_history").select("*").eq("booking_id", bookingId).order("changed_at");
  check("status history has 1 entry (initial)", (history ?? []).length === 1, `got ${(history ?? []).length}`);
  check("status history new_status = pending_payment", history?.[0]?.new_status === "pending_payment");
  check("status history source = student_api", history?.[0]?.source === "student_api");

  // Audit events
  const { data: auditCreated } = await admin.from("audit_logs").select("*").eq("action", "booking.created").eq("resource_id", bookingId).maybeSingle();
  check("booking.created audit event exists", !!auditCreated);
  const { data: auditHold } = await admin.from("audit_logs").select("*").eq("action", "hold.created").eq("resource_id", bookingId).maybeSingle();
  check("hold.created audit event exists", !!auditHold);

  // =========================================================================
  console.log("\n=== C. Booking retrieval ===");
  const rGet = await req("GET", `/api/v1/student/bookings/${bookingId}`, cStu1);
  check("student fetches own booking → 200", rGet.status === 200, `got ${rGet.status}`);

  // Cross-user access (student2 tries to fetch student1's booking) → 404
  const rOtherGet = await req("GET", `/api/v1/student/bookings/${bookingId}`, cStu2);
  check("student2 cannot fetch student1's booking → 404", rOtherGet.status === 404, `got ${rOtherGet.status}`);

  // Landlord fetches the booking (they own the property)
  const rLandlordGet = await req("GET", `/api/v1/landlord/bookings/${bookingId}`, cLandlord);
  check("landlord fetches booking for owned property → 200", rLandlordGet.status === 200, `got ${rLandlordGet.status}`);

  // Other landlord (does not own the property) → 404
  const rOtherLandlordGet = await req("GET", `/api/v1/landlord/bookings/${bookingId}`, cOtherLandlord);
  check("other landlord cannot fetch booking → 404", rOtherLandlordGet.status === 404, `got ${rOtherLandlordGet.status}`);

  // Agent fetches the booking (assigned to the property)
  const rAgentGet = await req("GET", `/api/v1/agent/bookings/${bookingId}`, cAgent);
  check("agent fetches booking for assigned property → 200", rAgentGet.status === 200, `got ${rAgentGet.status} ${JSON.stringify(rAgentGet.json)}`);

  // =========================================================================
  console.log("\n=== D. Idempotency ===");
  const reqHash = createHash("sha256")
    .update(JSON.stringify({ unit_id: unit2.id, property_id: property.id, check_in: checkIn, check_out: checkOut, rental_period: "annual" }))
    .digest("hex");
  const idempKey = `test-idemp-${Date.now()}`;

  const rIdemp1 = await req("POST", "/api/v1/student/bookings", cStu1, {
    unit_id: unit2.id, property_id: property.id,
    check_in: checkIn, check_out: checkOut, rental_period: "annual",
  }, { "idempotency-key": idempKey });
  check("first idempotent request → 200", rIdemp1.status === 200, `got ${rIdemp1.status}`);
  const idempBookingId = (rIdemp1.json as { data?: { booking_id: string } }).data?.booking_id;

  const rIdemp2 = await req("POST", "/api/v1/student/bookings", cStu1, {
    unit_id: unit2.id, property_id: property.id,
    check_in: checkIn, check_out: checkOut, rental_period: "annual",
  }, { "idempotency-key": idempKey });
  check("replay with same idempotency key → 200 (returns same booking_id)", rIdemp2.status === 200 && (rIdemp2.json as { data?: { booking_id: string } }).data?.booking_id === idempBookingId, `got ${rIdemp2.status} ${JSON.stringify(rIdemp2.json)}`);

  // Different payload with same key → conflict
  const rIdempConflict = await req("POST", "/api/v1/student/bookings", cStu1, {
    unit_id: unit1.id, property_id: property.id,
    check_in: checkIn, check_out: checkOut, rental_period: "quarterly",
  }, { "idempotency-key": idempKey });
  check("different payload with same idempotency key → 409 conflict", rIdempConflict.status === 409, `got ${rIdempConflict.status}`);

  // Concurrent first-use replay: two requests with the same new key must
  // serialize in the database and return the same committed booking.
  const concurrentKey = `test-idemp-concurrent-${Date.now()}`;
  const concurrentPayload = {
    unit_id: unit1.id, property_id: property.id,
    check_in: "2029-03-01", check_out: "2030-02-28", rental_period: "annual",
  };
  const concurrentIdempotentResults = await Promise.all([
    req("POST", "/api/v1/student/bookings", cStu1, concurrentPayload, { "idempotency-key": concurrentKey }),
    req("POST", "/api/v1/student/bookings", cStu1, concurrentPayload, { "idempotency-key": concurrentKey }),
  ]);
  const concurrentIds = concurrentIdempotentResults.map(r =>
    (r.json as { data?: { booking_id?: string } })?.data?.booking_id,
  );
  check(
    "simultaneous first-use idempotency requests both succeed",
    concurrentIdempotentResults.every(r => r.status === 200),
    concurrentIdempotentResults.map(r => `${r.status} ${JSON.stringify(r.json)}`).join(" | "),
  );
  check(
    "simultaneous first-use idempotency requests return one booking id",
    !!concurrentIds[0] && concurrentIds[0] === concurrentIds[1],
    JSON.stringify(concurrentIds),
  );
  const { count: concurrentKeyRows } = await admin.from("booking_idempotency_keys")
    .select("key", { count: "exact", head: true })
    .eq("user_id", student1.profileId).eq("key", concurrentKey).eq("operation", "create_booking");
  check("simultaneous first-use requests persist exactly one idempotency row", concurrentKeyRows === 1, `got ${concurrentKeyRows}`);

  // =========================================================================
  console.log("\n=== E. Cancellation ===");
  // Cancel the first booking
  const rCancel = await req("POST", `/api/v1/student/bookings/${bookingId}/cancel`, cStu1, { reason: "Changed my mind" });
  check("student cancels own unpaid booking → 200", rCancel.status === 200, `got ${rCancel.status}`);

  // Verify status changed to 'cancelled' in DB
  const { data: cancelledBooking } = await admin.from("bookings").select("status, cancelled_at, cancelled_by, cancellation_reason").eq("id", bookingId).maybeSingle();
  check("DB booking status = cancelled", cancelledBooking?.status === "cancelled");
  check("DB cancelled_by = student1", cancelledBooking?.cancelled_by === student1.profileId);

  // Cancellation audit event
  const { data: auditCancel } = await admin.from("audit_logs").select("*").eq("action", "booking.cancelled").eq("resource_id", bookingId).maybeSingle();
  check("booking.cancelled audit event exists", !!auditCancel);

  // Cancellation history entry
  const { data: cancelHistory } = await admin.from("booking_status_history").select("*").eq("booking_id", bookingId).order("changed_at");
  check("status history now has 2 entries", (cancelHistory ?? []).length === 2, `got ${(cancelHistory ?? []).length}`);
  check("latest history new_status = cancelled", cancelHistory?.[cancelHistory.length - 1]?.new_status === "cancelled");

  // Cancel again → conflict (already cancelled)
  const rCancelAgain = await req("POST", `/api/v1/student/bookings/${bookingId}/cancel`, cStu1, { reason: "again" });
  check("re-cancel already-cancelled booking → 409 or 404", rCancelAgain.status === 409 || rCancelAgain.status === 404, `got ${rCancelAgain.status}`);

  // Cancel without reason
  const rNoReason = await req("POST", `/api/v1/student/bookings/${bookingId}/cancel`, cStu1, {});
  check("cancel without reason → 400", rNoReason.status === 400, `got ${rNoReason.status}`);

  // =========================================================================
  console.log("\n=== F. Agent read-only enforcement ===");
  // Agent tries to cancel → no endpoint (404 or 405)
  const rAgentCancel = await req("POST", `/api/v1/agent/bookings/${bookingId}/cancel`, cAgent, { reason: "agent attempt" });
  check("agent cancel attempt → 404 (no endpoint)", rAgentCancel.status === 404, `got ${rAgentCancel.status}`);

  // Agent tries to check in → no endpoint
  const rAgentCheckIn = await req("POST", `/api/v1/agent/bookings/${bookingId}/check-in`, cAgent);
  check("agent check-in without delegated booking permission → 403", rAgentCheckIn.status === 403, `got ${rAgentCheckIn.status}`);

  // =========================================================================
  console.log("\n=== G. Concurrency — overlapping dates on same unit ===");
  // Use a fresh unit (or the same unit1 after the cancelled booking freed it).
  // The cancelled booking doesn't block availability. Try 5 concurrent bookings on unit1.
  const concResults = await Promise.all(Array.from({ length: 5 }, (_, i) =>
    req("POST", "/api/v1/student/bookings", i % 2 === 0 ? cStu1 : cStu2, {
      unit_id: unit1.id, property_id: property.id,
      // Use overlapping but slightly shifted date ranges to test overlap detection.
      check_in: i === 0 ? "2027-03-01" : "2027-03-15",
      check_out: i === 0 ? "2028-02-28" : "2027-09-15",
      rental_period: "annual",
    })
  ));
  console.log("  concurrent statuses:", concResults.map((r) => r.status).sort());
  const okCount = concResults.filter((r) => r.status === 200).length;
  const conflictCount = concResults.filter((r) => r.status === 409).length;
  check("at most one concurrent booking succeeds on overlapping dates", okCount <= 1, `got ${okCount} ok`);
  check("remaining concurrent attempts conflict or fail", okCount + conflictCount === 5 || okCount <= 1, `ok=${okCount} conflict=${conflictCount}`);

  // Different units remain independently bookable — use a fresh student to
  // avoid the rate-limit budget consumed by the concurrency test above.
  const stu3 = await provisionUser("stu3_p6", "student");
  const cStu3 = await signIn(stu3.email, stu3.password);
  const rIndependent = await req("POST", "/api/v1/student/bookings", cStu3, {
    unit_id: unit2.id, property_id: property.id,
    check_in: "2027-03-01", check_out: "2028-02-28", rental_period: "annual",
  });
  check("different unit independently bookable (200 or 409 if already booked)", rIndependent.status === 200 || rIndependent.status === 409, `got ${rIndependent.status}`);

  // =========================================================================
  console.log("\n=== H. Cost snapshot immutability ===");
  // Attempt direct UPDATE on cost breakdown via service-role — should be blocked
  // by RLS (no UPDATE policy) — actually service_role bypasses RLS, so the test
  // is whether the API exposes any endpoint to mutate it. There is no such endpoint.
  // Verify the cost row is unchanged after the booking was cancelled.
  const { data: costAfterCancel } = await admin.from("booking_cost_breakdowns").select("*").eq("booking_id", bookingId).maybeSingle();
  check("cost snapshot unchanged after cancellation", costAfterCancel && Number(costAfterCancel.rent_kobo) === Number(costRow?.rent_kobo), "cost changed");

  // =========================================================================
  console.log("\n=== I. Lifecycle — invalid transitions ===");
  // Booking cannot be confirmed via untrusted endpoint (no endpoint exists).
  // Landlord check-in requires status='confirmed' — booking is in 'pending_payment' or 'cancelled'.
  // Try to check in the cancelled booking → conflict.
  const rCheckInCancelled = await req("POST", `/api/v1/landlord/bookings/${bookingId}/check-in`, cLandlord);
  check("landlord cannot check in cancelled booking → 404 or 409", rCheckInCancelled.status === 404 || rCheckInCancelled.status === 409, `got ${rCheckInCancelled.status}`);

  // Cleanup
  // Delete all bookings created by the test students (cascade to items/cost/history).
  await admin.from("bookings").delete().in("student_id", [student1.profileId, student2.profileId, stu3.profileId]);
  // Delete the agent assignment
  await admin.from("property_agent_assignments").delete().eq("agent_user_id", agentUser.profileId).eq("property_id", property.id);
  // Delete test users
  for (const u of [student1, student2, stu3, otherLandlord, agentUser]) {
    await admin.from("user_roles").delete().eq("user_id", u.profileId);
    await admin.from("audit_logs").delete().eq("actor_user_id", u.profileId);
    await admin.from("profiles").delete().eq("id", u.profileId);
    await admin.auth.admin.deleteUser(u.userId);
  }

  console.log(`\n==== PHASE 6 BOOKING RESULT: ${P} passed, ${F} failed ====`);
  return F === 0;
}

main().then((ok) => process.exit(ok ? 0 : 1)).catch((e) => { console.error(e); process.exit(1); });
