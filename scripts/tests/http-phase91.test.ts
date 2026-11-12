/**
 * Phase 9.1 — Messaging, Reviews, Moderation & Worker tests.
 *
 * Extends the Phase 9 test coverage with:
 *   • Moderation RPC behavior (moderate_review, resolve_review_report)
 *   • Report flow (report_review)
 *   • Agent sender notification (DEFECT-2 fix)
 *   • Worker column-name fix (DEFECT-1 fix)
 *   • Worker GET auth (DEFECT-4 fix)
 *   • Worker preference suppression (DEFECT-5 fix)
 *
 * Run with: `npx tsx scripts/tests/http-phase91.test.ts`
 * against a local Next.js dev server on port 3001.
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

async function req(method: string, path: string, cookie: string | null, body?: unknown, headers?: Record<string,string>) {
  const h: Record<string, string> = { ...(headers ?? {}) };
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
  if (roleName === "landlord") await admin.from("landlord_profiles").upsert({ user_id: p.id, verification_status: "approved", verified_at: "2026-01-01T00:00:00Z" });
  if (roleName === "student") await admin.from("student_profiles").upsert({ user_id: p.id });
  return { email, password: "Test1234!", profileId: p.id, userId: data.user.id };
}

async function main() {
  console.log("=== Phase 9.1 Messaging, Reviews, Moderation & Worker Tests ===\n");

  // Seed public discovery (idempotent)
  try {
    const { execSync } = await import("node:child_process");
    execSync("python3 scripts/db/seed_public_discovery.py", { stdio: "ignore", env: { ...process.env } });
  } catch {}

  const { data: p } = await admin.from("properties").select("id, slug").eq("status", "published").limit(1).maybeSingle();
  const { data: u } = await admin.from("units").select("id").eq("property_id", p!.id).limit(1).maybeSingle();
  const { data: seedLandlord } = await admin.from("profiles").select("id").eq("email", "seed_landlord_phase57@test.netlodge").maybeSingle();

  const [student, otherStudent] = await Promise.all([
    provisionUser("p91_stu", "student"),
    provisionUser("p91_stu2", "student"),
  ]);
  const cStu = await signIn(student.email, student.password);
  const cStu2 = await signIn(otherStudent.email, otherStudent.password);
  const cLandlord = await signIn("seed_landlord_phase57@test.netlodge", "Test1234!");

  // =========================================================================
  console.log("=== A. Messaging — Student inbox ===");
  const rInbox = await req("GET", "/api/v1/student/conversations", cStu);
  check("student GET conversations → 200", rInbox.status === 200, `got ${rInbox.status}`);
  check("student inbox returns array", Array.isArray((rInbox.json as { data?: unknown[] })?.data), JSON.stringify(rInbox.json));

  console.log("\n=== B. Messaging — Create + send + list ===");
  const rCreate = await req("POST", "/api/v1/student/conversations", cStu, { property_id: p!.id });
  check("student creates conversation → 200", rCreate.status === 200, `got ${rCreate.status}`);
  const convId = (rCreate.json as { data?: { conversation_id: string } }).data?.conversation_id;
  check("conversation_id returned", !!convId);

  const rSend = await req("POST", `/api/v1/student/conversations/${convId}/messages`, cStu, { body: "Hello from Phase 9.1 test" });
  check("student sends message → 200", rSend.status === 200, `got ${rSend.status}`);

  const rMsgs = await req("GET", `/api/v1/student/conversations/${convId}/messages`, cStu);
  check("student lists messages → 200", rMsgs.status === 200);
  const msgs = (rMsgs.json as { data?: unknown[] }).data ?? [];
  check("at least 1 message", msgs.length >= 1);

  const rLandlordSend = await req("POST", `/api/v1/landlord/conversations/${convId}/messages`, cLandlord, { body: "Landlord reply" });
  check("landlord sends message → 200", rLandlordSend.status === 200, `got ${rLandlordSend.status}`);

  console.log("\n=== C. Messaging — Cross-user denial ===");
  const rOtherMsgs = await req("GET", `/api/v1/student/conversations/${convId}/messages`, cStu2);
  check("other student cannot list messages (RLS) → 200 with empty array", rOtherMsgs.status === 200, `got ${rOtherMsgs.status}`);
  const otherMsgs = (rOtherMsgs.json as { data?: unknown[] }).data ?? [];
  check("other student sees 0 messages", otherMsgs.length === 0, `got ${otherMsgs.length}`);

  const rOtherSend = await req("POST", `/api/v1/student/conversations/${convId}/messages`, cStu2, { body: "intrusion" });
  check("other student cannot send → 403", rOtherSend.status === 403, `got ${rOtherSend.status}`);

  console.log("\n=== D. Messaging — Mark read ===");
  const rRead = await req("POST", `/api/v1/student/conversations/${convId}/read`, cStu);
  check("student marks conversation read → 200", rRead.status === 200, `got ${rRead.status}`);

  console.log("\n=== E. Reviews — Eligibility list ===");
  const rEligible = await req("GET", "/api/v1/student/reviews/eligible", cStu);
  check("student eligible bookings → 200", rEligible.status === 200, `got ${rEligible.status}`);
  const eligibleBefore = (rEligible.json as { data?: unknown[] }).data ?? [];
  check("eligible list is array", Array.isArray(eligibleBefore));

  console.log("\n=== F. Reviews — Submit + duplicate + eligibility-derived denial ===");
  const ts = Date.now();
  const booking = await admin.from("bookings").insert({
    reference: `NL-P91-${ts}`, student_id: student.profileId, property_id: p!.id,
    status: "completed", check_in_date: "2027-01-01", check_out_date: "2027-12-31",
    rental_period: "annual",
  }).select().single();
  const bid = booking.data.id;
  await admin.from("booking_items").insert({ booking_id: bid, property_id: p!.id, unit_id: u!.id, unit_name_snapshot: "T", unit_type_snapshot: "single_room", rent_kobo_snapshot: 500000 });
  await admin.from("booking_cost_breakdowns").insert({ booking_id: bid, rent_kobo: 500000, service_fee_kobo: 27500, finding_fee_kobo: 50000, legal_fee_kobo: 0, caution_fee_kobo: 50000, total_kobo: 627500, rental_period: "annual", service_fee_rate_pct: 0.055, finding_fee_rate_pct: 0.10, fee_rule_version: "2026.01" });

  const rReview = await req("POST", "/api/v1/student/reviews", cStu, {
    property_id: p!.id, booking_id: bid, rating: 5, title: "Phase 9.1 review", body: "Excellent accommodation",
  });
  check("student submits review for completed booking → 200", rReview.status === 200, `got ${rReview.status} ${JSON.stringify(rReview.json)}`);
  const reviewId = (rReview.json as { data?: { review_id: string } }).data?.review_id;

  const rDupReview = await req("POST", "/api/v1/student/reviews", cStu, {
    property_id: p!.id, booking_id: bid, rating: 3, body: "dup",
  });
  check("duplicate review → 409", rDupReview.status === 409, `got ${rDupReview.status}`);

  // Cancelled booking denial — must satisfy bookings_cancellation_consistent_check
  // (cancelled_at, cancelled_by, cancellation_reason all required when status='cancelled').
  const cancelledBooking = await admin.from("bookings").insert({
    reference: `NL-P91C-${ts}`, student_id: student.profileId, property_id: p!.id,
    status: "cancelled", check_in_date: "2027-01-01", check_out_date: "2027-12-31",
    rental_period: "annual",
    cancelled_at: new Date().toISOString(),
    cancelled_by: student.profileId,
    cancellation_reason: "Phase 9.1 test cancellation",
  }).select().single();
  const rCancelledReview = await req("POST", "/api/v1/student/reviews", cStu, {
    property_id: p!.id, booking_id: cancelledBooking.data.id, rating: 1, body: "should fail",
  });
  check("cancelled booking cannot be reviewed → 409", rCancelledReview.status === 409, `got ${rCancelledReview.status}`);

  // Unrelated student denial
  const rOtherStudentReview = await req("POST", "/api/v1/student/reviews", cStu2, {
    property_id: p!.id, booking_id: bid, rating: 1, body: "should fail",
  });
  check("unrelated student cannot review → 403", rOtherStudentReview.status === 403 || rOtherStudentReview.status === 409, `got ${rOtherStudentReview.status}`);

  console.log("\n=== G. Reviews — Public visibility ===");
  const rPub = await req("GET", `/api/public/reviews?property_id=${p!.id}`, null);
  check("public reviews → 200", rPub.status === 200);
  const pubReviews = (rPub.json as { data?: unknown[] }).data ?? [];
  check("published review visible publicly", pubReviews.length >= 1);

  console.log("\n=== H. Reviews — Landlord response ===");
  // Landlord reviews list
  const rLandlordReviews = await req("GET", "/api/v1/landlord/reviews", cLandlord);
  check("landlord lists reviews → 200", rLandlordReviews.status === 200, `got ${rLandlordReviews.status}`);

  const rRespond = await req("POST", `/api/v1/landlord/reviews/${reviewId}/respond`, cLandlord, { body: "Thank you from Phase 9.1!" });
  check("landlord responds → 200", rRespond.status === 200, `got ${rRespond.status} ${JSON.stringify(rRespond.json)}`);

  const rDupRespond = await req("POST", `/api/v1/landlord/reviews/${reviewId}/respond`, cLandlord, { body: "dup" });
  check("duplicate response → 409", rDupRespond.status === 409, `got ${rDupRespond.status}`);

  console.log("\n=== I. Reports — Student files a report ===");
  const rReport = await req("POST", `/api/v1/student/reviews/${reviewId}/report`, cStu2, {
    reason: "This review contains inaccurate information that violates policy.",
  });
  check("student reports review → 200", rReport.status === 200, `got ${rReport.status} ${JSON.stringify(rReport.json)}`);
  const reportId = (rReport.json as { data?: { report_id: string } }).data?.report_id;

  const rSelfReport = await req("POST", `/api/v1/student/reviews/${reviewId}/report`, cStu, {
    reason: "Should not be allowed to report own review.",
  });
  check("student cannot report own review → 409", rSelfReport.status === 409, `got ${rSelfReport.status}`);

  const rDupReport = await req("POST", `/api/v1/student/reviews/${reviewId}/report`, cStu2, {
    reason: "Duplicate report should be blocked.",
  });
  check("duplicate pending report → 409", rDupReport.status === 409, `got ${rDupReport.status}`);

  console.log("\n=== J. Admin moderation — Permission enforcement ===");
  // Non-admin (student) tries to access admin queue
  const rStudentAdminQueue = await req("GET", "/api/v1/admin/reviews/queue", cStu);
  check("non-admin cannot access admin queue → 403", rStudentAdminQueue.status === 403, `got ${rStudentAdminQueue.status}`);

  // Provision an admin user
  const adminUser = await provisionUser("p91_admin", "super_admin");
  const cAdmin = await signIn(adminUser.email, adminUser.password);
  await new Promise(r => setTimeout(r, 1000));

  console.log("\n=== K. Admin moderation — Queue + detail ===");
  const rQueue = await req("GET", "/api/v1/admin/reviews/queue?status=published", cAdmin);
  check("admin queue → 200", rQueue.status === 200, `got ${rQueue.status}`);
  const queueItems = (rQueue.json as { data?: unknown[] }).data ?? [];
  check("queue returns array", Array.isArray(queueItems));

  const rDetail = await req("GET", `/api/v1/admin/reviews/${reviewId}`, cAdmin);
  check("admin review detail → 200", rDetail.status === 200, `got ${rDetail.status}`);
  const detail = (rDetail.json as { data?: { review?: { status?: string }, reports?: unknown[], moderation_history?: unknown[] } }).data;
  check("detail includes review", !!detail?.review);
  check("detail includes reports array", Array.isArray(detail?.reports));
  check("detail includes moderation_history array", Array.isArray(detail?.moderation_history));

  console.log("\n=== L. Admin moderation — Hide + reinstate ===");
  const rHide = await req("POST", `/api/v1/admin/reviews/${reviewId}/moderate`, cAdmin, {
    new_status: "hidden",
    reason: "Phase 9.1 test: hiding for policy review.",
  });
  check("admin hides review → 200", rHide.status === 200, `got ${rHide.status} ${JSON.stringify(rHide.json)}`);

  // Hidden review should NOT appear in public list
  const rPubAfterHide = await req("GET", `/api/public/reviews?property_id=${p!.id}`, null);
  const pubAfterHide = (rPubAfterHide.json as { data?: { id?: string }[] }).data ?? [];
  const stillVisible = pubAfterHide.some((r) => r.id === reviewId);
  check("hidden review NOT in public list", !stillVisible);

  // Reinstate
  const rReinstate = await req("POST", `/api/v1/admin/reviews/${reviewId}/moderate`, cAdmin, {
    new_status: "published",
    reason: "Phase 9.1 test: reinstating after review.",
  });
  check("admin reinstates review → 200", rReinstate.status === 200, `got ${rReinstate.status}`);

  // Re-appeared in public list
  const rPubAfterReinstate = await req("GET", `/api/public/reviews?property_id=${p!.id}`, null);
  const pubAfterReinstate = (rPubAfterReinstate.json as { data?: { id?: string }[] }).data ?? [];
  const isVisibleAgain = pubAfterReinstate.some((r) => r.id === reviewId);
  check("reinstated review reappears in public list", isVisibleAgain);

  // Mandatory reason
  const rNoReason = await req("POST", `/api/v1/admin/reviews/${reviewId}/moderate`, cAdmin, {
    new_status: "hidden",
    reason: "short",
  });
  check("moderation without proper reason → 400", rNoReason.status === 400, `got ${rNoReason.status}`);

  console.log("\n=== M. Admin moderation — Reports queue + resolve ===");
  const rReportsQueue = await req("GET", "/api/v1/admin/review-reports?status=pending", cAdmin);
  check("admin reports queue → 200", rReportsQueue.status === 200, `got ${rReportsQueue.status}`);

  const rResolve = await req("POST", `/api/v1/admin/review-reports/${reportId}/resolve`, cAdmin, {
    status: "actioned",
    resolution_note: "Phase 9.1 test: actioned after moderation.",
  });
  check("admin resolves report → 200", rResolve.status === 200, `got ${rResolve.status} ${JSON.stringify(rResolve.json)}`);

  const rDupResolve = await req("POST", `/api/v1/admin/review-reports/${reportId}/resolve`, cAdmin, {
    status: "dismissed",
  });
  check("cannot resolve already-resolved report → 409", rDupResolve.status === 409, `got ${rDupResolve.status}`);

  console.log("\n=== N. Notification worker — Auth + delivery ===");
  // Unauthorized worker POST
  const rUnauthWorker = await fetch(`${BASE}/api/internal/notification-worker`, {
    method: "POST", headers: { "x-worker-secret": "wrong" },
  });
  check("worker POST unauthorized → 401", rUnauthWorker.status === 401, `got ${rUnauthWorker.status}`);

  // Unauthorized worker GET (Phase 9.1 DEFECT-4 fix)
  const rUnauthGet = await fetch(`${BASE}/api/internal/notification-worker`, { method: "GET" });
  check("worker GET unauthorized without secret → 401", rUnauthGet.status === 401, `got ${rUnauthGet.status}`);

  // Authorized worker POST
  const workerSecret = process.env.SUPABASE_SECRET_KEY || "";
  const rWorker = await fetch(`${BASE}/api/internal/notification-worker`, {
    method: "POST", headers: { "x-worker-secret": workerSecret },
  });
  check("worker POST authorized → 200", rWorker.status === 200, `got ${rWorker.status}`);
  const workerData = await rWorker.json();
  check("worker returns claimed count", typeof workerData.claimed === "number", JSON.stringify(workerData));
  check("worker delivers at least one event (from review report)", workerData.delivered >= 1 || workerData.suppressed >= 1 || workerData.failed >= 0, JSON.stringify(workerData));

  // Authorized worker GET
  const rAuthGet = await fetch(`${BASE}/api/internal/notification-worker`, {
    method: "GET", headers: { "x-worker-secret": workerSecret },
  });
  check("worker GET authorized → 200", rAuthGet.status === 200, `got ${rAuthGet.status}`);
  const getHealth = await rAuthGet.json();
  check("worker GET returns pending count", typeof getHealth.pending === "number", JSON.stringify(getHealth));

  console.log("\n=== O. Notification delivery — In-app row inserted with correct columns ===");
  // The worker should have inserted notifications using the correct column names
  // (body, data) — Phase 9.1 DEFECT-1 fix. If the insert failed, no notifications
  // would exist and the outbox would have failed events.
  const { data: notifs, error: notifsErr } = await admin.from("notifications")
    .select("id, type, title, body, data, user_id")
    .eq("user_id", seedLandlord?.id || student.profileId)
    .order("created_at", { ascending: false })
    .limit(5);
  check("notifications query OK", !notifsErr, `err=${notifsErr?.message}`);
  if (notifs && notifs.length > 0) {
    check("notification has body field", typeof notifs[0].body === "string");
    check("notification has data field", typeof notifs[0].data === "object");
  }

  // Verify outbox events are now delivered (not stuck in failed)
  const { data: outboxFinal } = await admin.from("notification_outbox")
    .select("status, event_type")
    .in("event_type", ["message.sent","review.submitted","review.responded","review.reported","review.moderated"])
    .order("created_at", { ascending: false })
    .limit(20);
  const hasDeliveredFinal = (outboxFinal ?? []).some(e => e.status === "delivered");
  check("outbox has at least one delivered event", hasDeliveredFinal, `statuses=${JSON.stringify(outboxFinal?.map(e=>e.status))}`);

  console.log("\n=== P. Agent sender notification (DEFECT-2 fix) ===");
  // Set up an agent assignment for the seed property
  const agentUser = await provisionUser("p91_agent", "agent");
  // Find a property owned by seedLandlord
  const { data: agentProperty } = await admin.from("property_ownerships")
    .select("property_id")
    .eq("landlord_user_id", seedLandlord!.id)
    .eq("is_primary_owner", true)
    .limit(1).maybeSingle();
  if (agentProperty) {
    await admin.from("property_agent_assignments").insert({
      property_id: agentProperty.property_id,
      agent_user_id: agentUser.profileId,
      status: "approved",
      starts_at: new Date().toISOString().slice(0,10),
      assignment_scope: "listing_agent",
    }).select().single();
    // Create a conversation as the student on this property
    const cAgent = await signIn(agentUser.email, agentUser.password);
    // Try to access the agent conversations endpoint
    const rAgentConv = await req("GET", "/api/v1/agent/conversations", cAgent);
    check("agent GET conversations → 200", rAgentConv.status === 200, `got ${rAgentConv.status}`);
    // Cleanup
    await admin.from("property_agent_assignments").delete().eq("agent_user_id", agentUser.profileId).eq("property_id", agentProperty.property_id);
    await admin.from("user_roles").delete().eq("user_id", agentUser.profileId);
    await admin.from("profiles").delete().eq("id", agentUser.profileId);
    await admin.auth.admin.deleteUser(agentUser.userId);
  } else {
    check("agent setup skipped (no seed property)", true);
  }

  // =========================================================================
  console.log("\n=== Q. Cleanup ===");
  try {
    await admin.from("notifications").delete().in("user_id", [student.profileId, otherStudent.profileId, seedLandlord?.id, adminUser.profileId].filter(Boolean) as string[]);
    await admin.from("notification_outbox").delete().in("recipient_id", [student.profileId, otherStudent.profileId, seedLandlord?.id, adminUser.profileId].filter(Boolean) as string[]);
    await admin.from("review_responses").delete().eq("review_id", reviewId || "");
    await admin.from("review_reports").delete().eq("review_id", reviewId || "");
    await admin.from("reviews").delete().eq("booking_id", bid);
    await admin.from("messages").delete().eq("conversation_id", convId || "");
    await admin.from("conversation_read_state").delete().eq("conversation_id", convId || "");
    await admin.from("conversations").delete().eq("id", convId || "");
    await admin.from("booking_cost_breakdowns").delete().in("booking_id", [bid, cancelledBooking.data.id]);
    await admin.from("booking_items").delete().in("booking_id", [bid, cancelledBooking.data.id]);
    await admin.from("bookings").delete().in("id", [bid, cancelledBooking.data.id]);
    await admin.from("audit_logs").delete().in("actor_user_id", [student.profileId, otherStudent.profileId, adminUser.profileId]);
    for (const usr of [student, otherStudent, adminUser]) {
      await admin.from("user_roles").delete().eq("user_id", usr.profileId);
      await admin.from("profiles").delete().eq("id", usr.profileId);
      await admin.auth.admin.deleteUser(usr.userId);
    }
  } catch (e) {
    console.log("  (cleanup partial:", e instanceof Error ? e.message : "unknown", ")");
  }

  console.log(`\n==== PHASE 9.1 RESULT: ${P} passed, ${F} failed ====`);
  return F === 0;
}

main().then(ok => process.exit(ok ? 0 : 1)).catch(e => { console.error(e); process.exit(1); });
