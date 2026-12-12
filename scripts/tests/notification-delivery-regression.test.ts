/**
 * Disposable-DB regression checks for notification idempotency, concurrent
 * channel claims and cross-account isolation. Uses only seeded TEST accounts.
 */
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const SVC = process.env.SUPABASE_SECRET_KEY!;
const studentEmail = process.env.NETLODGE_TEST_STUDENT_EMAIL ?? "seed_student_phase57@test.netlodge";
const otherEmail = process.env.NETLODGE_TEST_LANDLORD_EMAIL ?? "seed_landlord_phase57@test.netlodge";
const password = process.env.NETLODGE_TEST_ACCOUNT_PASSWORD ?? "Test1234!";
const admin = createClient(URL, SVC, { auth: { persistSession: false, autoRefreshToken: false } }) as any;
const student = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
const other = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });

let passed = 0;
let failed = 0;
function check(label: string, condition: boolean, detail = "") {
  if (condition) { passed++; console.log(`  PASS  ${label}`); }
  else { failed++; console.error(`  FAIL  ${label} ${detail}`); }
}

async function main() {
  const [studentAuth, otherAuth] = await Promise.all([
    student.auth.signInWithPassword({ email: studentEmail, password }),
    other.auth.signInWithPassword({ email: otherEmail, password }),
  ]);
  if (studentAuth.error || otherAuth.error) {
    throw new Error(studentAuth.error?.message ?? otherAuth.error?.message ?? "TEST account sign-in failed");
  }
  const [{ data: studentProfile }, { data: otherProfile }] = await Promise.all([
    admin.from("profiles").select("id").eq("email", studentEmail).single(),
    admin.from("profiles").select("id").eq("email", otherEmail).single(),
  ]);
  if (!studentProfile || !otherProfile) throw new Error("Seeded notification test profiles were not found");

  const eventId = randomUUID();
  const resourceId = randomUUID();
  let outboxId: string | null = null;
  let notificationId: string | null = null;

  try {
    console.log("=== Notification delivery and isolation regressions ===");

    const { data: outbox, error: outboxError } = await admin.from("notification_outbox").insert({
      event_type: "notification_test",
      resource_type: "test_fixture",
      resource_id: resourceId,
      recipient_id: studentProfile.id,
      payload: { title: "Notification regression fixture", message: "TEST only" },
    }).select("id").single();
    if (outboxError || !outbox) throw new Error(outboxError?.message ?? "Could not create test outbox event");
    outboxId = outbox.id;

    const { data: ledger, error: ledgerError } = await admin.from("notification_delivery_logs").insert({
      outbox_event_id: outboxId, recipient_id: studentProfile.id, channel: "email",
    }).select("id").single();
    check("first per-channel ledger record is created", !ledgerError && Boolean(ledger), ledgerError?.message ?? "");

    const duplicateLedger = await admin.from("notification_delivery_logs").insert({
      outbox_event_id: outboxId, recipient_id: studentProfile.id, channel: "email",
    });
    check("duplicate event/channel ledger record is rejected", duplicateLedger.error?.code === "23505", duplicateLedger.error?.code ?? "duplicate was accepted");

    const concurrentClaims = await Promise.all([
      admin.rpc("claim_notification_delivery_logs", { p_limit: 1, p_lease_seconds: 120 }),
      admin.rpc("claim_notification_delivery_logs", { p_limit: 1, p_lease_seconds: 120 }),
    ]);
    const claimErrors = concurrentClaims.filter((result) => result.error);
    const claimedIds = concurrentClaims.flatMap((result) => (result.data ?? []).map((row: { id: string }) => row.id));
    check("concurrent workers claim the same channel at most once",
      claimErrors.length === 0 && claimedIds.length === 1 && claimedIds[0] === ledger?.id,
      JSON.stringify({ errors: claimErrors.map(x => x.error?.message), claimedIds }));

    const { data: inbox, error: inboxError } = await admin.from("notifications").insert({
      user_id: studentProfile.id,
      type: "notification_test",
      title: "Notification isolation fixture",
      body: "TEST only",
      data: { outbox_event_id: eventId },
    }).select("id").single();
    if (inboxError || !inbox) throw new Error(inboxError?.message ?? "Could not create test inbox row");
    notificationId = inbox.id;

    const duplicateInbox = await admin.from("notifications").insert({
      user_id: studentProfile.id,
      type: "notification_test",
      title: "Duplicate fixture",
      body: "TEST only",
      data: { outbox_event_id: eventId },
    });
    check("duplicate inbox event is rejected by unique event key", duplicateInbox.error?.code === "23505", duplicateInbox.error?.code ?? "duplicate was accepted");

    const otherRead = await other.from("notifications").select("id").eq("id", notificationId);
    check("another account cannot read the notification", !otherRead.error && (otherRead.data ?? []).length === 0, otherRead.error?.message ?? JSON.stringify(otherRead.data));

    const otherUpdate = await other.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", notificationId).select("id");
    const ownerRead = await student.from("notifications").select("id,read_at").eq("id", notificationId).maybeSingle();
    check("another account cannot mark the notification as read",
      !otherUpdate.error && (otherUpdate.data ?? []).length === 0 && ownerRead.data?.read_at === null,
      JSON.stringify({ updateError: otherUpdate.error?.message, updateRows: otherUpdate.data, ownerRead: ownerRead.data }));

    const privateLedger = await other.from("notification_delivery_logs").select("id").limit(1);
    check("authenticated users cannot read provider delivery ledger", Boolean(privateLedger.error), privateLedger.error?.message ?? "ledger was readable");
  } finally {
    if (notificationId) await admin.from("notifications").delete().eq("id", notificationId);
    if (outboxId) await admin.from("notification_outbox").delete().eq("id", outboxId);
    await student.auth.signOut();
    await other.auth.signOut();
  }

  console.log(`\n==== NOTIFICATION DELIVERY RESULT: ${passed} passed, ${failed} failed ====`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
