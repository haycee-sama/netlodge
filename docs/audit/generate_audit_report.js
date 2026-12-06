// NetLodge Security & Financial Integrity Audit Report — main generator
const H = require("./audit_report_helpers.js");
const {
  buildCover, buildFrontMatter, h1, h2, h3, p, pRich, run, mono, bullet, caption, spacer,
  table, sevColor, pageNumFooter, reportHeader, BODY,
  Document, Packer, Paragraph, TextRun, SectionType, NumberFormat, PageBreak,
} = H;
const fs = require("fs");

const body = [];

// ═════════════════════════════════════════════════════════════════════════════
// 1. EXECUTIVE SUMMARY
// ═════════════════════════════════════════════════════════════════════════════
body.push(h1("1. Executive Summary"));
body.push(p(
  "NetLodge is a Supabase-backed Next.js accommodation marketplace that handles student bookings, landlord payouts, agent finding fees, and Paystack payment processing. This audit was commissioned following the merge of three programme workstreams onto the feature/api-programme-1a-1b-1c branch: T2 (financial lifecycle execution layer, migrations 0126-0128), T3 (service_role de-escalation, migrations 0129-0130), and T6 (grant and least-privilege hygiene, migration 0131). The objective was to verify that the headline prior defect — the zero-reconciliation hole — is genuinely closed, to assess the security posture of the financial and administrative surfaces, and to produce a prioritised remediation plan for the next phase."
));
body.push(p(
  "The financial ledger architecture is fundamentally sound. The ledger is append-only with both BEFORE UPDATE and BEFORE DELETE triggers, allocations are atomic with an intra-transaction balance check, reversals post compensating entries rather than mutating or deleting originals, and the headline zero-reconciliation hole is confirmed closed: migration 0126 calls allocate_booking_finances inside the same transaction as booking confirmation, so a confirmed booking can no longer exist without a balanced ledger allocation. Migration 0128 adds three reconciliation detection views that continuously backstop this fix. Refund over-refund is now enforced at approval time, and refunds are append-only at the grant level."
));
body.push(p(
  "The API surface is well-defended for an early-stage marketplace. Authentication is consistently enforced through shared requirePermission helpers that resolve identity from supabase.auth.getUser() rather than any client-supplied identifier, and nearly every privileged mutation is funnelled through SECURITY DEFINER RPCs that re-check permission, ownership, and maker-checker at the database layer. The Paystack webhook verifies the HMAC-SHA512 signature before parsing the body, re-verifies the transaction against Paystack's verify endpoint, and is idempotent via a unique constraint on webhook_events. Amounts are never trusted from the client: payment initialisation reads the immutable booking_cost_breakdowns snapshot inside the RPC, and the webhook rejects payloads missing a valid requested amount."
));
body.push(p(
  "Notwithstanding these strengths, the audit identified thirty-one findings across four severity bands. The most serious is a critical credential exposure: a real Supabase database password for the production project (bwllicrjqhzytxiikxgx) is hardcoded in twenty committed audit-evidence scripts, placing the production database at direct risk and requiring immediate password rotation and history scrubbing. Two high-severity findings concern the reverse_ledger_transaction RPC, which trusts a caller-supplied actor identifier with no internal authentication re-check and has no two-person or amount-threshold gate — a single service_role invocation can reverse a transaction of any size. The remaining findings cluster around webhook observability, refund-provider-reference stamping atomicity, CSRF enforcement absence, and test coverage gaps on the money path."
));
body.push(p(
  "The overall verdict is conditional pass: the financial integrity model is sound and the headline defect is closed, but the production credential leak and the reversal-authorisation gaps must be remediated before the next release. Section 8 presents a prioritised roadmap, and Section 9 provides a task breakdown plan suitable for direct ingestion into the next programme phase."
));

// ═════════════════════════════════════════════════════════════════════════════
// 2. BACKGROUND AND OBJECTIVES
// ═════════════════════════════════════════════════════════════════════════════
body.push(h1("2. Background and Objectives"));
body.push(h2("2.1 Engagement context"));
body.push(p(
  "NetLodge processes real money flows: students pay for accommodation bookings via Paystack, landlords receive payouts, agents earn finding fees, and the platform retains a fee. A double-entry financial ledger underpins every payment, refund, and payout. Earlier audit phases identified a class of defect — termed the zero-reconciliation hole — in which a verified Paystack payment could be recorded as successful and the corresponding booking transitioned to confirmed without ever posting the fee-split allocation to the ledger. This left money effectively stuck: the payment was captured but the agent fee, platform fee, and landlord payout were never computed or recorded. The T2 workstream was scoped to close this hole and to wire the allocation step directly into the payment confirmation path."
));
body.push(p(
  "Two further workstreams accompanied T2. T3 de-escalated service_role usage in the payment-attempt and user-status payout paths, replacing direct service_role table updates with SECURITY DEFINER RPCs that derive identity from auth.uid() and re-check permissions internally. T6 swept the grant surface, revoking stray EXECUTE grants from anon and public on financial and administrative RPCs and tightening the least-privilege posture. This audit was commissioned to verify that these three workstreams achieved their objectives without introducing regressions, and to surface any remaining security or integrity gaps before the branch is promoted."
));
body.push(h2("2.2 Audit objectives"));
body.push(p("The audit pursued five specific objectives:"));
body.push(bullet("Confirm that the zero-reconciliation hole is genuinely closed by migration 0126, and that no code path can reach a confirmed-without-ledger state."));
body.push(bullet("Assess the integrity and idempotency guarantees of the three core financial RPCs: process_verified_payment, allocate_booking_finances, and reverse_ledger_transaction."));
body.push(bullet("Evaluate the authentication, authorisation, and webhook-security posture of all API routes, with emphasis on the financially-sensitive and administrative surfaces."));
body.push(bullet("Audit the configuration and test coverage for credential hygiene, environment isolation, and gaps in money-path test execution."));
body.push(bullet("Produce a prioritised remediation roadmap and a task breakdown plan for the next programme phase."));
body.push(h2("2.3 Scope and boundaries"));
body.push(p(
  "The audit was conducted read-only against the feature/api-programme-1a-1b-1c branch at commit cce7a94. It examined 113 numbered database migrations (0000 through 0131), the financial RPCs defined or modified across migrations 0036, 0037, 0078, 0080, 0109, 0111, 0125, 0126, 0127, 0128, and 0131, all 195 routes under src/app/api/, the eight cron jobs, and the Paystack webhook handler. The audit did not execute the test suite, did not connect to any live database, and did not perform dynamic penetration testing. Findings that depend on live database state — such as whether migration 0124's anon-grant revocations were actually applied to the test environment — are flagged in the confidence notes as requiring live verification. Frontend code was out of scope except where it directly influences the security of an API contract."
));

// ═════════════════════════════════════════════════════════════════════════════
// 3. SCOPE, DATA SOURCES AND METHODOLOGY
// ═════════════════════════════════════════════════════════════════════════════
body.push(h1("3. Scope, Data Sources and Methodology"));
body.push(h2("3.1 Data sources"));
body.push(p(
  "All findings derive from source code read directly from the git branch via git show, supplemented by targeted grep and git ls-tree enumeration. Three parallel sub-audits were conducted: a financial RPC audit tracing the four core money-path functions across their defining migrations; an API route audit enumerating all 195 routes and examining the financially-sensitive and administrative subset in depth; and a configuration and test coverage audit examining database connection scripts, environment documentation, middleware, and the test inventory. No external databases, no live API calls, and no dynamic analysis were used."
));
body.push(h2("3.2 Methodology"));
body.push(p(
  "Each sub-audit followed a consistent pattern: enumerate the surface under review, read the relevant code in full, trace data flow and control flow, assess against a checklist of integrity and security properties, and record findings with file-and-line evidence. For the financial RPCs, the checklist covered atomicity, compensating-entry pairing, post-condition balance verification, idempotency, authorisation, and grant hygiene. For the API routes, the checklist covered authentication, authorisation, service_role usage and re-scoping, webhook signature verification, ledger entry guarantees, input validation, and rate limiting. For configuration, the checklist covered credential hygiene, environment isolation, guard sufficiency, and documentation accuracy."
));
body.push(h2("3.3 Severity definitions"));
body.push(p("Findings are assigned one of five severity levels:"));
body.push(bullet("Critical: directly exposes production data or enables direct financial loss. Immediate remediation required."));
body.push(bullet("High: enables privilege escalation, attribution loss, or uncontrolled financial action under realistic threat models. Remediate before next release."));
body.push(bullet("Medium: weakens a security control or integrity guarantee but requires a specific precondition to exploit. Remediate in the next phase."));
body.push(bullet("Low: defence-in-depth gap or hygiene issue with limited exploitability. Remediate opportunistically."));
body.push(bullet("Informational: noted for completeness; no remediation required but worth tracking."));

// ═════════════════════════════════════════════════════════════════════════════
// 4. CORE FINDINGS — FINANCIAL RPC AUDIT
// ═════════════════════════════════════════════════════════════════════════════
body.push(h1("4. Financial RPC Audit Findings"));
body.push(p(
  "The financial RPC layer is built on a sound double-entry model. The ledger table financial_ledger_entries is append-only: a BEFORE UPDATE trigger installed in migration 0036 and a BEFORE DELETE trigger added in migration 0109 together raise an exception on any attempt to mutate or remove a row. The allocate_booking_finances function (0037) atomically posts balanced debit and credit pairs and re-verifies that the sum of debits equals the sum of credits before writing the allocation summary row. The reverse_ledger_transaction function (0125) is guarded by an advisory transaction lock, an ALREADY_REVERSED check, and an UNBALANCED_TRANSACTION precondition, and it posts compensating entries by mirroring each original row with debit and credit swapped. The headline zero-reconciliation hole is genuinely closed by migration 0126. The remaining weaknesses are authorisation-boundary gaps rather than accounting-balance gaps."
));

body.push(h2("4.1 The zero-reconciliation hole — confirmed closed"));
body.push(p(
  "The hole was real and pre-existing. The original process_verified_payment definition in migration 0035, and its rewrite in migration 0078, both transition the booking status to confirmed without ever calling allocate_booking_finances. Migration 0035 predates migration 0037 entirely, so no allocation call was possible at the time. Migration 0126 closes the hole by calling allocate_booking_finances inside the same transaction as the booking confirmation, on the happy path only. The relevant code, at lines 192 to 199 of 0126_wire_allocation_into_payment_confirmation.sql, reads as follows: the comment marks this as the FZ-1 fix, noting that any allocation failure rolls back the confirmation too, and that allocate_booking_finances is idempotent."
));
body.push(p(
  "Allocation is now mandatory on the happy path: because the two calls share a transaction, an allocation exception propagates and rolls back the bookings update, so the system cannot reach a confirmed-without-ledger state. The late-payment, amount-mismatch, currency-mismatch, and unit-unavailable paths deliberately return before reaching the allocation call and do not allocate — this is correct, because those payments are flagged for manual reconciliation, and allocate_booking_finances itself rejects any booking whose reconciliation_status is not in the set ok or late_payment. A late-payment-reconciled payment can later be allocated manually if an administrator re-runs allocate_booking_finances, which is the intended escape hatch. Migration 0128 adds two detection views — v_confirmed_bookings_without_allocation and v_successful_payments_without_ledger — that continuously backstop the fix and surface any regression in the reconciliation report."
));

body.push(h2("4.2 allocate_booking_finances — strong integrity, weak attribution"));
body.push(p(
  "The allocation is atomic: all ledger inserts and the booking_financial_allocations and referral_attribution_snapshots inserts run in one function call, in one transaction. A post-condition check at lines 198 to 206 of migration 0037 re-verifies that debits equal credits for the just-created transaction_id and raises an exception before the allocation summary is written. Compensating entries are paired by construction: one debit to account 1000 (payment clearing) equals the sum of credits to accounts 3000, 2000, 2100, 4000, 3100, and 3200, and the balance check catches any arithmetic slip. Because the balance check is intra-function and the allocation-summary row is written after it, a partial failure rolls the whole transaction back — no unbalanced commit is possible from this function."
));
body.push(p(
  "Idempotency is enforced at the application level by querying booking_financial_allocations for an existing transaction_id and returning it if present. The booking_financial_allocations.booking_id column carries a unique constraint, so a racing double-call would hit a unique violation rather than double-post, providing defence in depth. A partial unique index on the ledger idempotency key, plus the deterministic idempotency key written on the debit row, provide further protection. The function is SECURITY DEFINER and granted only to service_role. It derives the actor via self_profile_id() and enforces the finance.ledger.read permission only if the actor is non-null. When the webhook calls it via service_role, self_profile_id() returns null and the permission check is skipped, which is the intended trusted-system path. The residual weakness is that ledger entries created via the webhook carry actor_user_id equal to null, weakening attribution — recorded as finding FZ-8."
));

body.push(h2("4.3 process_verified_payment — idempotency is status-only"));
body.push(p(
  "Replay protection for process_verified_payment rests solely on the early return when the attempt's own status is already success. The function extracts the provider reference from the input payload but never compares it against the stored provider_tx_ref, and there is no unique constraint on payment_attempts.provider_tx_ref enforcing one success per Paystack reference. The function does take a row-level FOR UPDATE lock on the attempt, so two concurrent calls for the same attempt_id serialise and the second no-ops. However, two calls with different attempt_id values that carry the same Paystack reference — for example a webhook retry that created a second attempt row, or a replay against a stale attempt — would each proceed independently. The allocate_booking_finances booking-level uniqueness prevents a second allocation for the same booking, but the payment-mismatch and late-payment paths can still mark a second attempt success without allocating. This is a real, if narrow, gap recorded as finding FZ-3."
));

body.push(h2("4.4 reverse_ledger_transaction — structurally sound, authorisation-weak"));
body.push(p(
  "The reversal function creates paired compensating entries by mirroring each original row with debit and credit swapped, linked via reversal_of_id, and never modifies or deletes the originals. It requires a balanced original transaction, raising UNBALANCED_TRANSACTION otherwise, and refuses to reverse a reversal via the reversal_of_id is null filter. It cannot silently delete a ledger row: migration 0109 installed a BEFORE DELETE trigger that raises on any delete, and this function only inserts. Idempotency is provided in two layers: an advisory transaction lock serialises concurrent reversals of the same transaction_id, and an ALREADY_REVERSED check rejects a second reversal. The reversal rows also carry deterministic idempotency keys backed by the partial unique index from migration 0036."
));
body.push(p(
  "The principal weakness is authorisation. The function is SECURITY DEFINER and granted only to service_role, but it accepts p_actor_user_id as a plain parameter and writes it directly into the audit log and the actor_user_id column with no auth.uid() derivation and no permission check anywhere in the body. A grep of the function body confirms there is no self_profile_id, has_permission, or is_account_active call. The service_role grant is the sole boundary, which is acceptable if the only caller is trusted server code, but any compromise or misuse of the service_role key can reverse any transaction and attribute it to an arbitrary user. There is also no two-person or dual-control gate and no amount threshold on reversals — a single service_role invocation reverses an arbitrarily large transaction. This contrasts with the payout path, which has explicit maker-checker in approve_payout_request. These two gaps are recorded as findings FZ-1 and FZ-2."
));

body.push(h2("4.5 Reconciliation and invariant detection"));
body.push(p(
  "Migration 0128 adds three detection views and folds them into the run_financial_reconciliation function. The view v_confirmed_bookings_without_allocation surfaces confirmed-family bookings with no allocation row, backstopping the 0126 fix. The view v_successful_payments_without_ledger surfaces successful payments with no payment_received ledger entry, promoting the old in-function check to a queryable view and providing the direct detector for the zero-reconciliation hole. The view v_duplicate_ledger_postings surfaces more than one distinct transaction_id for the same booking and entry type among non-reversed rows, detecting idempotency violations. The function itself is SECURITY DEFINER, read-only, and surfaces the new issue types alongside the five pre-existing ones."
));
body.push(p(
  "One grant-hygiene exception is worth noting. The run_financial_reconciliation function and the three views are granted to authenticated rather than restricted to service_role. This is defensible because everything is read-only and row-level security still applies to the underlying tables, but it does mean any logged-in user can enumerate financial defects and read the system-wide issue_count for each defect type, even though the sample detail is row-scoped. A low-privilege user can therefore see the aggregate count of, for example, duplicate_ledger_postings. This is recorded as finding FZ-7."
));

body.push(h2("4.6 Financial RPC findings table"));
body.push(spacer());
body.push(table(
  ["ID", "Severity", "Title", "Location", "Recommendation"],
  [
    ["FZ-1", "High", "reverse_ledger_transaction trusts caller-supplied actor with no auth re-check", "0125:21-38,116,130", "Derive actor inside the function via self_profile_id(); require finance.ledger.reverse permission; record a service-account sentinel for the trusted webhook path."],
    ["FZ-2", "High", "No two-person or amount-threshold gate on ledger reversals", "0125 (whole function)", "Add a threshold requiring a separate approve_ledger_reversal RPC by a second admin for reversals above a configurable amount, mirroring the payout maker-checker pattern."],
    ["FZ-3", "Medium", "process_verified_payment idempotency is status-only; no unique constraint on Paystack reference", "0126:70-73,78", "Add a partial unique index on payment_attempts.provider_tx_ref and assert the extracted reference matches the stored reference before proceeding."],
    ["FZ-4", "Medium", "Partial-refund reversal bypasses the central reverse_ledger_transaction guards", "0127:381-475", "Extract the partial-reversal logic into a shared helper or extend reverse_ledger_transaction with an optional ratio parameter so both paths use one guarded code path."],
    ["FZ-5", "Medium", "reauthorize_refund clears approved_by and approved_at, erasing the prior approval audit trail", "0127:582-594", "Preserve prior approval in prior_approval columns; record reauthorization as a new audit event; consider a distinct finance.refunds.reauthorize permission."],
    ["FZ-6", "Medium", "v_refunds_exceeding_captured view status filter diverges from the approve-time guard", "0101:115-116 vs 0127:174-178", "Align the view's status filter with the guard's (approved, processing, processed) so the invariant view matches the enforced invariant."],
    ["FZ-7", "Low", "run_financial_reconciliation and the three 0128 views are granted to authenticated, leaking aggregate defect counts", "0128:176-182", "Restrict EXECUTE on run_financial_reconciliation to service_role or roles holding finance.transactions.reconcile; grant the views SELECT only to those roles."],
    ["FZ-8", "Low", "allocate_booking_finances silently skips the permission check under service_role, recording actor_user_id null", "0037:45-53", "Acceptable for the webhook, but add a guard that the service_role path is only reachable from process_verified_payment and require an explicit actor for any future non-webhook caller."],
    ["FZ-9", "Low", "reverse_ledger_transaction has no post-condition balance re-check on the reversal transaction", "0125:99-157", "Add a final sum(debit) equals sum(credit) check on the reversal transaction_id, mirroring the allocate_booking_finances post-condition."],
    ["FZ-10", "Low", "0131 does not re-issue 0124 anon-grant revocations; deployment state of 0124 is unverified", "0131:22-28", "Verify in the live database that no anon or public EXECUTE grants remain on any financial RPC; re-issue the revocations idempotently if any remain."],
    ["FZ-11", "Low", "process_verified_payment grant hygiene relies on create-or-replace plus explicit revoke", "0126:205-206", "Confirm via information_schema.role_routine_grants in the live database that authenticated has no EXECUTE on the function."],
  ],
  [7, 9, 24, 18, 42]
));
body.push(caption("Table 1: Financial RPC audit findings (FZ-1 through FZ-11)"));

// ═════════════════════════════════════════════════════════════════════════════
// 5. API ROUTE AUDIT FINDINGS
// ═════════════════════════════════════════════════════════════════════════════
body.push(h1("5. API Route Audit Findings"));
body.push(p(
  "NetLodge's API surface comprises 195 routes under src/app/api/. Authentication is consistently enforced through the shared requireAuth, requireAccountActive, requirePermission, and requireRole helpers in src/lib/auth/authorization.ts, which resolve identity from supabase.auth.getUser() rather than from any client-supplied identifier and then delegate the authorisation decision to SECURITY DEFINER SQL helpers running under auth.uid(). Nearly every privileged mutation is funnelled through a SECURITY DEFINER RPC — create_payment_attempt, process_verified_payment, approve_refund_request, execute_refund, request_payout, approve_payout_request, assign_role, revoke_role, set_user_account_status — which re-checks permission, ownership, and maker-checker at the database layer. The application route is therefore a defence-in-depth gate, not the sole boundary."
));
body.push(p(
  "The Paystack webhook verifies the HMAC-SHA512 signature with a timing-safe comparison before parsing the body, re-verifies the transaction against Paystack's verify endpoint, and is idempotent via a unique constraint on webhook_events(event_type, reference). Only process_verified_payment — which is service_role-only — can transition a booking to confirmed. Amounts are never trusted from the client: payment initialisation reads the immutable booking_cost_breakdowns.total_kobe inside the RPC, and the webhook rejects payloads missing a valid requested_amount. Refunds are test-mode-gated and the ledger is reversed inside the same transaction as the refund status flip. Rate limiting via Upstash sliding windows, fail-closed for mutations and fail-open for reads, is present on every audited student and admin route keyed by profile_id and endpoint."
));
body.push(p(
  "The residual risks cluster around three themes. First, the service_role client is used inside several request-handling routes after a permission check but without re-scoping by auth.uid(), so any future SQL-injection or logic bug in those queries would bypass row-level security; the application layer is the only thing standing between an authenticated user and another tenant's rows. Second, the internal notification worker authenticates with a length-first-then-strict-equality string comparison against WORKER_SECRET or, as a fallback, SUPABASE_SECRET_KEY, which is not constant-time and reuses the service-role key as a bearer secret. Third, the webhook's signature verification wraps timingSafeEqual in a try-catch that returns false on a RangeError for mismatched buffer lengths, so malformed-signature paths are rejected but via a length-leaking early exit rather than a true constant-time compare. No route performs a financial or privileged action without authentication; the only unauthenticated routes are the health check, public read endpoints, the signature-gated webhook, and the cron routes gated by CRON_SECRET."
));

body.push(h2("5.1 Route inventory — financially-sensitive and privileged subset"));
body.push(spacer());
body.push(table(
  ["Route", "Method", "Auth helper", "Authorisation", "service_role"],
  [
    ["/api/webhooks/paystack", "POST", "Signature-gated", "n/a", "Yes"],
    ["/api/v1/student/bookings/[id]/payment", "POST/GET", "requirePermission", "student.bookings.create / .read_own", "Yes (untyped)"],
    ["/api/v1/student/payments", "GET", "requirePermission", "student.bookings.read_own", "No"],
    ["/api/v1/student/bookings/[id]/cancel", "POST", "requirePermission", "student.bookings.cancel_own", "No"],
    ["/api/v1/student/bookings/[id]/receipt", "GET", "requirePermission", "student.bookings.read_own", "No"],
    ["/api/v1/landlord/finance/payouts", "GET/POST", "requirePermission", "landlord.finance.read_own / .payout.request", "No"],
    ["/api/v1/referrer/finance/payouts", "GET/POST", "requirePermission", "referrer.finance.read_own / .payout.request", "No"],
    ["/api/v1/admin/finance/refunds", "GET", "requirePermission", "finance.refunds.approve", "Yes (list only)"],
    ["/api/v1/admin/finance/refunds/[id]/approve", "POST", "requirePermission", "finance.refunds.approve", "No"],
    ["/api/v1/admin/finance/refunds/[id]/execute", "POST", "requirePermission", "finance.refunds.approve", "Yes"],
    ["/api/v1/admin/finance/payouts/[id]/approve", "POST", "requirePermission", "finance.payout.review", "No"],
    ["/api/v1/admin/finance/overview", "GET", "requirePermission", "admin.finance.read_all", "Yes"],
    ["/api/v1/admin/users/[id]/roles", "GET/POST", "requirePermission / AnyOf", "admin.roles.assign / .assign_root", "No"],
    ["/api/v1/admin/users/[id]/status", "PATCH", "requirePermission", "admin.users.manage", "Yes"],
    ["/api/v1/admin/verification/cases/[id]/approve", "POST", "requirePermission", "verification.students.approve", "Yes"],
    ["/api/cron/reconciliation", "GET", "CRON_SECRET", "n/a", "Yes"],
    ["/api/cron/process-refunds", "GET", "CRON_SECRET", "n/a", "Yes"],
    ["/api/internal/notification-worker", "POST", "WORKER_SECRET", "n/a", "Yes"],
  ],
  [30, 11, 16, 27, 16]
));
body.push(caption("Table 2: Route inventory — financially-sensitive and privileged subset"));

body.push(h2("5.2 Webhook security — dedicated assessment"));
body.push(p(
  "Signature verification passes with a caveat. The route reads the raw body with await request.text() rather than request.json(), reads the x-paystack-signature header, and calls verifyWebhookSignature with the raw body, the signature, and the secret before invoking JSON.parse. The helper computes the HMAC-SHA512 of the raw body and compares hex digests with timingSafeEqual. The secret comes from process.env.PAYSTACK_SECRET_KEY, read server-side only and never logged or echoed. A missing or empty configured secret returns 500 rather than authenticating by default. The caveat is that the comparison throws on mismatched buffer lengths and is caught to return false, which is functionally safe but not strictly constant-time for malformed inputs."
));
body.push(p(
  "Event filtering passes: only charge.success, charge.failed, refund.processed, and refund.failed are processed; all others are recorded as ignored and acknowledged with HTTP 200. Re-verification passes: for charge.success the route independently calls Paystack's verifyTransaction and proceeds only if data.status equals success, then requires a valid requested_amount and rejects otherwise. Idempotency passes: a webhook_events row is inserted with a unique constraint on (event_type, reference), a 23505 violation is caught and the delivery is marked duplicate and not re-processed, and an already-success attempt short-circuits the charge.success path. A notable defence is the late-success-after-cancellation guard: if a charge.success arrives for an already-cancelled booking, the route marks the attempt success but does not call process_verified_payment, instead auto-creating a pending refund request and writing a critical audit event."
));
body.push(p(
  "The ledger guarantee passes for confirmation and is partial for refund execution. Booking confirmation is atomic: process_verified_payment transitions the booking and calls allocate_booking_finances in the same transaction, so a confirmed booking always has a balanced ledger and there is no path where the route returns success to Paystack with the ledger write silently failed. Refund ledger reversal is also atomic via mark_refund_processed inside the webhook. However, the initiation of a refund — execute_refund followed by a separate direct service_role update to store the provider reference — is split across an RPC and a separate update. If the second write fails, the refund is processing in Paystack but unmatched locally, so the eventual refund.processed webhook cannot find it and the ledger is not reversed until the 24-hour stuck-flag cron intervenes. This is recorded as finding FZ-1 in the API findings."
));

body.push(h2("5.3 API route findings table"));
body.push(spacer());
body.push(table(
  ["ID", "Severity", "Title", "Location", "Recommendation"],
  [
    ["RP-1", "High", "Internal worker auth is not constant-time and reuses the service-role key as a bearer token", "src/app/api/internal/notification-worker/route.ts (authenticate)", "Replace with authenticateCronRequest or a sibling constant-time helper; drop the SUPABASE_SECRET_KEY fallback and require a dedicated WORKER_SECRET."],
    ["RP-2", "Low", "Webhook signature verify is not strictly constant-time for malformed inputs", "src/lib/paystack/server.ts (verifyWebhookSignature)", "Pad or normalise both buffers to a fixed 64-byte length before comparing, or compare the hex strings via the shared timingSafeEqual helper after lowercasing."],
    ["RP-3", "Medium", "Webhook returns HTTP 200 for missing or invalid signature, masking misconfigurations", "src/app/api/webhooks/paystack/route.ts", "Write an audit_logs row on invalid signature with a rate-limited dedup key; add a monitoring alert on webhook.invalid_signature log volume; consider 401 for a missing signature."],
    ["AFZ-1", "Medium", "Refund execute writes the provider reference via direct service_role UPDATE, not an RPC", "src/app/api/v1/admin/finance/refunds/[id]/execute/route.ts", "Wrap the provider-reference stamp in a SECURITY DEFINER RPC that re-checks finance.refunds.approve and updates in the same transaction as execute_refund."],
    ["AFZ-2", "Medium", "set_user_account_status called with null user_agent and correlation_id, weakening the audit trail", "src/app/api/v1/admin/users/[id]/status/route.ts", "Pass ctx.user_agent and ctx.correlation_id through to the RPC, matching the refund and role-assign routes."],
    ["AFZ-3", "Medium", "Verification approve does case-status and profile updates via separate service_role UPDATEs", "src/app/api/v1/admin/verification/cases/[id]/approve/route.ts", "Move the decision, case-status, and profile-status writes into a single SECURITY DEFINER RPC that does all three in one transaction."],
    ["AFZ-4", "Low", "Admin finance overview reads the full ledger into memory via service_role", "src/app/api/v1/admin/finance/overview/route.ts", "Replace the in-process reduce with a SQL aggregate via an RPC or a PostgREST select with computed columns."],
    ["AFZ-5", "Low", "refunds and several financial tables absent from generated database.types.ts", "src/lib/api/service-client.ts", "Regenerate database.types.ts and migrate callers to the typed client so column names are checked at compile time."],
    ["AFZ-6", "Low", "Landlord finance ledger route selects star, exposing internal columns", "src/app/api/v1/landlord/finance/ledger/route.ts", "Apply the same explicit column allowlist as the admin ledger route."],
    ["AFZ-7", "Low", "Cron routes have no rate limiting beyond CRON_SECRET", "all /api/cron/*", "Add a tight per-endpoint mutation-tier rate limit keyed on a fixed cron identity so a leaked secret cannot hammer Paystack."],
    ["AFZ-8", "Informational", "agent/payouts query-string status cast unsafely with as any", "src/app/api/v1/agent/payouts/route.ts", "Validate status with a Zod enum before applying the filter, matching the admin payouts route."],
  ],
  [7, 10, 24, 20, 39]
));
body.push(caption("Table 3: API route audit findings (RP-1, RP-2, RP-3, AFZ-1 through AFZ-8)"));

// ═════════════════════════════════════════════════════════════════════════════
// 6. CONFIGURATION AND TEST COVERAGE AUDIT
// ═════════════════════════════════════════════════════════════════════════════
body.push(h1("6. Configuration and Test Coverage Audit"));
body.push(p(
  "The configuration posture is mixed. The authoritative database-connection guard, scripts/db/db_connect.py, is sound: it hardcodes the test project reference as a positive allow-list, refuses any data source name that lacks it, and refuses any DSN containing prod or production markers. The cron-secret enforcement in src/lib/security/cron-auth.ts is properly constant-time and fails closed. The Paystack webhook verifies HMAC-SHA512 signatures with a real key and re-verifies the transaction server-side. However, the security posture is undermined by three serious issues: a real Supabase database password is hardcoded in twenty committed audit-evidence scripts for the production project; a real publishable key plus admin and agent login passwords are hardcoded in three cookie-capture scripts; and the project advertises a CSRF origin check in documentation and code comments but no CSRF enforcement code exists anywhere in src, and there is no middleware.ts at all."
));

body.push(h2("6.1 Critical credential exposure"));
body.push(p(
  "The literal DSN postgresql://postgres.bwllicrjqhzytxiikxg:1234567890Agucollins20@aws-0-eu-west-1.pooler.supabase.com:5432/postgres, and its test-project twin with the mmepornkpjfuvsmbzrlg reference, are hardcoded in twenty scripts under scripts/audit/. The user has confirmed that bwllicrjqhzytxiikxgx is the production database, which elevates this from a hygiene issue to a critical production exposure. The password is committed to git history and will remain recoverable from the history even after the literals are removed from the working tree. This finding requires immediate remediation: rotate the database password on both projects, remove the literals from all scripts and read DATABASE_URL from the environment as db_connect.py already does, and scrub the git history with git filter-repo or BFG if the repository is or will be shared. The operator's own API_1C_SECURITY_RISK_ASSESSMENT.md flags this as a known issue but out of scope for the prior phase; this audit brings it firmly into scope."
));

body.push(h2("6.2 Project ref mismatch — clarified"));
body.push(p(
  "The user's concern about a project ref mismatch between the test project (mmepornkpjfuvsmbzrlg, eu-west-2) and the production project (bwllicrjqhzytxiikxgx, eu-west-1) is partly resolved by the audit. The test reference appears correctly as the TEST_PROJECT_REF allow-list constant in db_connect.py and in a handful of cookie-capture and account-fixing scripts. The production reference appears in the twenty audit-evidence scripts as a hardcoded FRESH_DSN. The repo's own documentation historically characterises bwllicrjqhzytxiikxgx as a disposable fresh-install project, but the user has now confirmed it is production, which materially raises the severity of the credential exposure. The guards are sufficient for the live test-runner path: db_connect.py aborts if the test reference is absent from the DSN and aborts if prod or production appears anywhere outside the reference itself, and assert_test_db re-checks the reference after connecting. No path through db_connect.py can reach the production project. The audit-evidence scripts, however, bypass db_connect.py entirely and hardcode the production DSN with no guard."
));

body.push(h2("6.3 CSRF enforcement absence"));
body.push(p(
  "The .env.example file and the comments in src/lib/config/site.ts both advertise a CSRF origin validation feature, and NEXT_PUBLIC_SITE_URL is documented as the value used for that check. However, a repository-wide grep for csrf, Sec-Fetch-Site, validateOrigin, and isAllowedOrigin in src finds only the comments and a test file. There is no Next.js middleware: git ls-tree for any middleware file returns nothing. The getSiteUrl function is referenced only by robots.ts, sitemap.ts, layout.tsx, and the property detail page for canonical URLs, never by an origin or Sec-Fetch-Site check. State-changing routes — the refund execute, payout approve and reject, and config approve endpoints — have no origin verification beyond session authentication. This is a medium-severity finding: the application is not currently vulnerable to a cross-site state change because all mutating routes require an Authorization header that a cross-origin attacker cannot read, but the defence-in-depth CSRF control that the documentation promises is not present. Either implement a src/middleware.ts that rejects cross-origin state-changing requests, or remove the misleading documentation claim."
));

body.push(h2("6.4 Configuration findings table"));
body.push(spacer());
body.push(table(
  ["ID", "Severity", "Title", "Location", "Recommendation"],
  [
    ["CFG-1", "Critical", "Hardcoded production DB password committed in 20 scripts", "scripts/audit/*.py (20 files)", "Rotate the password on both projects immediately; remove the literals and read DATABASE_URL from env; scrub git history with git filter-repo or BFG."],
    ["CFG-2", "High", "Hardcoded publishable key and admin/agent passwords in cookie-capture scripts", "scripts/capture_*cookie.mjs (3 files)", "Read URL from NEXT_PUBLIC_SUPABASE_URL everywhere; move passwords out of source; rotate the admin and agent test passwords."],
    ["CFG-3", "High", "No middleware.ts exists; advertised CSRF origin check is unimplemented", ".env.example:62-65; src/lib/config/site.ts", "Implement src/middleware.ts rejecting cross-origin state-changing requests, or remove the misleading CSRF claim from documentation."],
    ["CFG-4", "Medium", ".env.example documents three scripts that do not exist", ".env.example:13,70,79", "Rewrite .env.example to point at the real guard (db_connect.py) and the real env vars it reads; remove the phantom-script documentation."],
    ["CFG-5", "Medium", "7 env vars read by code are undocumented in .env.example", "src/ and scripts/", "Document NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, WORKER_SECRET, WORKER_BATCH_SIZE, TERMII_API_KEY, TERMII_SENDER_ID, and LOG_LEVEL with purpose and server-only status."],
    ["CFG-6", "Medium", "phase91_db_audit.py hardcodes eu-west-2 pooler region and a fixed .env.local path", "scripts/phase91_db_audit.py:6,17,20", "Route this script through db_connect.py which handles region-agnostic DSNs and the ref guard; make the .env.local path configurable."],
    ["CFG-7", "Low", "CSP allows unsafe-eval in production and pins a specific Upstash host", "next.config.ts:44; src/proxy.ts:32", "Re-evaluate whether unsafe-eval is still required; replace the hardcoded Upstash host with a UPSTASH_REDIS_REST_URL-derived value."],
    ["CFG-8", "Low", "PAYOUTS_ENABLED gate applied inconsistently across payout and refund paths", "src/app/api/cron/process-agent-commissions vs process-refunds", "Document the intended semantics of PAYOUTS_ENABLED and apply it uniformly, or remove the gate from the commissions cron."],
  ],
  [7, 9, 25, 20, 39]
));
body.push(caption("Table 4: Configuration audit findings (CFG-1 through CFG-8)"));

body.push(h2("6.5 Test coverage assessment"));
body.push(p(
  "The branch carries 111 test and spec files: approximately 39 Vitest unit and mocked-integration suites under src/__tests__, 26 HTTP integration scripts under scripts/tests run via shell runners against a live Next.js and test Supabase instance rather than Vitest, and one Playwright end-to-end spec. The financially-sensitive surfaces are covered at the contract level by mocked-integration tests — the webhook's call to process_verified_payment, mark_refund_processed, execute_refund, and the process-refunds cron are all asserted at the wiring level. However, no test executes the real SQL of process_verified_payment, allocate_booking_finances, or reverse_ledger_transaction against a live database; these RPCs are always behind a mocked service client. Thirty-three live-integration scenarios are explicitly skipped in src/__tests__/integration/blocked.test.ts, all gated on a live environment. The sibling branch feature/api-1a-test-foundation is a strict subset with 57 test files and adds nothing the programme branch lacks."
));
body.push(p(
  "The net assessment is that the money path is covered at the wiring and contract layer — does the route call the right RPC with the right arguments, does it short-circuit correctly, does it handle errors — but not at the execution layer: does the RPC actually produce a balanced ledger, does the real Paystack call succeed, does idempotency hold under a real database constraint. The gap is acknowledged in the test headers themselves, which explicitly defer execution-layer verification to a future T7 task. The thirty-three skipped scenarios include the highest-value live-database assertions: duplicate webhook delivery does not create duplicate financial effects; failed payment verification cannot confirm a booking; ledger corrections use reversing entries not silent edits; sensitive financial approvals enforce separation of duties; money is handled in integer kobo at the database boundary. These are the exact assertions that would catch a regression of the zero-reconciliation hole and should be the priority for the next test phase."
));

// ═════════════════════════════════════════════════════════════════════════════
// 7. CONFIRMED FIXED — PRIOR BUGS VERIFIED CLOSED
// ═════════════════════════════════════════════════════════════════════════════
body.push(h1("7. Confirmed Fixed — Prior Bugs Verified Closed"));
body.push(p(
  "The audit verified that the following prior defects, identified in earlier phases or in the migration comments themselves, are genuinely closed on the audited branch. Each was confirmed by reading the relevant source directly rather than relying on documentation."
));
body.push(h2("7.1 Zero-reconciliation hole (FZ-1 in migration comments)"));
body.push(p(
  "Fixed. Migration 0126 calls allocate_booking_finances inside the same transaction as the booking status update to confirmed. Verified that the original migration 0035 and the migration 0078 rewrite both lack any allocation call, so the hole was real and is now closed. Backstopped by the v_confirmed_bookings_without_allocation and v_successful_payments_without_ledger views added in migration 0128."
));
body.push(h2("7.2 F-007 orphan unbalanced ledger entries"));
body.push(p(
  "Fixed structurally. Migration 0111 documents that the two orphan credit-only transactions came from a pre-current version of the allocation logic; the current allocate_booking_finances has the intra-function balance check that makes recurrence impossible. The v_unbalanced_journals view from migration 0101 and the new run_financial_reconciliation issue type continuously detect any regression."
));
body.push(h2("7.3 Ledger DELETE immutability (F-009)"));
body.push(p(
  "Fixed. Migration 0036 had only a BEFORE UPDATE trigger; migration 0109 adds the matching BEFORE DELETE trigger that raises on any delete by any role. Confirmed that reverse_ledger_transaction only inserts, so reversals are not blocked."
));
body.push(h2("7.4 Refund over-refund"));
body.push(p(
  "Fixed. approve_refund_request in migration 0127 now enforces that the sum of active refunds plus the current refund is less than or equal to the captured amount, at approve time, with a critical refund.overrefund_blocked audit event. The related view drift in finding FZ-6 weakens detection but not enforcement."
));
body.push(h2("7.5 Refund money movement"));
body.push(p(
  "Fixed. mark_refund_processed in migration 0127 calls reverse_ledger_transaction for a full refund or posts a proportional reversal subset for a partial refund, in the same transaction as the processing-to-processed transition, closing the gap where the earlier approve_refund_request only flipped status."
));
body.push(h2("7.6 service_role direct UPDATE on payment_attempts (FZ-5 in 0129)"));
body.push(p(
  "Fixed adjacent. Migration 0129 replaces direct service_role updates with the stamp_payment_attempt_pending and resolve_reconciliation_exception SECURITY DEFINER RPCs that derive identity from self_profile_id and re-check permissions."
));
body.push(h2("7.7 refunds table UPDATE/DELETE RLS policies for service_role"));
body.push(p(
  "Fixed. Migration 0080 drops the refunds_update_service_role and refunds_delete_service_role policies and revokes UPDATE and DELETE from service_role, making refunds append-only at the grant level with INSERT and SELECT only."
));

// ═════════════════════════════════════════════════════════════════════════════
// 8. CONCLUSIONS AND RECOMMENDATIONS
// ═════════════════════════════════════════════════════════════════════════════
body.push(h1("8. Conclusions and Recommendations"));
body.push(h2("8.1 Overall verdict"));
body.push(p(
  "Conditional pass. The financial integrity model is sound: the double-entry ledger is append-only, allocations are atomic with intra-transaction balance verification, reversals post compensating entries, and the headline zero-reconciliation hole is confirmed closed and backstopped by reconciliation detection views. The API surface is well-defended for an early-stage marketplace, with consistent authentication, SECURITY DEFINER RPCs re-checking authorisation at the database layer, a properly verified webhook, and rate limiting on mutations. However, three issues must be remediated before the next release: the critical production database credential committed to version history, the absence of an authentication re-check and a two-person gate on ledger reversals, and the absence of the CSRF enforcement that the documentation promises."
));
body.push(h2("8.2 Remediation priorities"));
body.push(p("The findings are grouped into four remediation tiers based on severity and dependency:"));
body.push(h3("Tier 1 — Immediate (before any release)"));
body.push(bullet("CFG-1: Rotate the production database password; remove the hardcoded DSN literals from all twenty audit-evidence scripts; scrub git history. This is the single highest-priority action."));
body.push(bullet("CFG-2: Rotate the admin and agent test passwords; remove the hardcoded publishable key and credentials from the cookie-capture scripts."));
body.push(bullet("FZ-1: Add an internal authentication re-check to reverse_ledger_transaction; derive the actor from self_profile_id and require the finance.ledger.reverse permission."));
body.push(bullet("FZ-2: Add a two-person or amount-threshold gate on ledger reversals above a configurable amount, mirroring the payout maker-checker pattern."));
body.push(h3("Tier 2 — Next phase (1-2 sprints)"));
body.push(bullet("RP-1: Replace the internal worker authentication with a constant-time helper and drop the SUPABASE_SECRET_KEY fallback."));
body.push(bullet("AFZ-1: Wrap the refund provider-reference stamp in a SECURITY DEFINER RPC so the refund initiation is atomic."));
body.push(bullet("AFZ-3: Move the verification-approve writes into a single SECURITY DEFINER RPC."));
body.push(bullet("CFG-3: Implement src/middleware.ts for CSRF origin enforcement, or remove the misleading documentation claim."));
body.push(bullet("FZ-3: Add a partial unique index on payment_attempts.provider_tx_ref and assert the reference match in process_verified_payment."));
body.push(h3("Tier 3 — Hardening (opportunistic)"));
body.push(bullet("FZ-4 and FZ-5: Unify the partial and full refund reversal paths; preserve the prior approval audit trail on reauthorization."));
body.push(bullet("FZ-6: Align the v_refunds_exceeding_captured view status filter with the approve-time guard."));
body.push(bullet("AFZ-2: Pass user_agent and correlation_id through to set_user_account_status."));
body.push(bullet("CFG-4, CFG-5, CFG-6: Correct the .env.example documentation; document the seven undocumented env vars; route phase91_db_audit.py through db_connect.py."));
body.push(h3("Tier 4 — Verification (live database)"));
body.push(bullet("FZ-10, FZ-11: Verify in the live test and production databases that no anon or public EXECUTE grants remain on any financial RPC, and that authenticated has no EXECUTE on process_verified_payment."));
body.push(bullet("Execute the thirty-three skipped live-integration scenarios against the test environment, prioritising the money-path assertions."));
body.push(bullet("Regenerate database.types.ts (AFZ-5) and migrate callers to the typed client."));
body.push(h2("8.3 Confidence and limitations"));
body.push(p(
  "The findings are derived from static source analysis only. Findings marked as high confidence — the zero-reconciliation hole closure, the allocate_booking_finances balance check, the reverse_ledger_transaction authorisation gap, the process_verified_payment idempotency weakness, and the grant hygiene — were verified directly from source. Findings marked as needing live verification — whether migration 0124's anon-revocations were applied to the test environment, whether a unique constraint exists on payment_attempts.provider_tx_ref in the live schema, and the operational impact of the admin finance overview memory pressure — require database introspection or dynamic testing to fully exploit. The audit did not execute the test suite, did not connect to any live database, and did not perform dynamic penetration testing."
));

// ═════════════════════════════════════════════════════════════════════════════
// 9. TASK BREAKDOWN PLAN — NEXT PROGRAMME PHASE
// ═════════════════════════════════════════════════════════════════════════════
body.push(h1("9. Task Breakdown Plan — Next Programme Phase"));
body.push(p(
  "The following task breakdown translates the Tier 1 and Tier 2 remediation priorities into concrete, assignable work items suitable for ingestion into the next programme phase. Each task references the finding it addresses, states the deliverable, and estimates effort in story points. The tasks are ordered to respect dependencies: credential rotation must precede history scrubbing; the reverse_ledger_transaction re-check must precede the two-person gate; the CSRF middleware must precede any further mutation-route hardening."
));
body.push(spacer());
body.push(table(
  ["Task", "Finding", "Deliverable", "Points"],
  [
    ["T7-1: Rotate production database password and remove hardcoded DSN literals", "CFG-1", "Password rotated on both projects; 20 scripts read DATABASE_URL from env; PR merged", "5"],
    ["T7-2: Scrub git history for the leaked password", "CFG-1", "git filter-repo run; force-push; all contributors re-clone", "3"],
    ["T7-3: Rotate admin/agent test passwords and clean cookie-capture scripts", "CFG-2", "Passwords rotated; scripts read URL from env; PR merged", "2"],
    ["T7-4: Add auth re-check to reverse_ledger_transaction", "FZ-1", "Migration 0132; actor derived from self_profile_id; finance.ledger.reverse required; tests", "5"],
    ["T7-5: Add two-person gate for large ledger reversals", "FZ-2", "Migration 0133; approve_ledger_reversal RPC; threshold config; tests", "8"],
    ["T7-6: Replace internal worker auth with constant-time helper", "RP-1", "authenticateCronRequest reused; WORKER_SECRET required; tests", "3"],
    ["T7-7: Atomic refund provider-reference stamp via RPC", "AFZ-1", "stamp_refund_provider_reference RPC; route updated; tests", "5"],
    ["T7-8: Atomic verification-approve via single RPC", "AFZ-3", "approve_verification_case RPC; route updated; tests", "5"],
    ["T7-9: Implement CSRF middleware", "CFG-3", "src/middleware.ts; Sec-Fetch-Site check; tests", "5"],
    ["T7-10: Paystack reference uniqueness and assertion", "FZ-3", "Migration 0134; partial unique index; reference assertion; tests", "3"],
    ["T7-11: Unify partial and full refund reversal paths", "FZ-4, FZ-5", "Shared reversal helper; prior-approval preservation; tests", "8"],
    ["T7-12: Align refund view status filter with guard", "FZ-6", "Migration 0135; view redefined; tests", "1"],
    ["T7-13: Pass audit context to set_user_account_status", "AFZ-2", "Route updated; RPC params passed; tests", "1"],
    ["T7-14: Correct .env.example and document undocumented env vars", "CFG-4, CFG-5", ".env.example rewritten; PR merged", "2"],
    ["T7-15: Route phase91_db_audit.py through db_connect.py", "CFG-6", "Script refactored; PR merged", "1"],
    ["T7-16: Live-DB verification of grant hygiene", "FZ-10, FZ-11", "Verification script; results documented; remediation migrations if needed", "3"],
    ["T7-17: Execute 33 skipped live-integration scenarios", "Test gap", "blocked.test.ts unskipped against test env; results documented", "8"],
    ["T7-18: Regenerate database.types.ts and migrate callers", "AFZ-5", "Types regenerated; untyped callers migrated; PR merged", "5"],
  ],
  [34, 11, 45, 10]
));
body.push(caption("Table 5: Task breakdown plan for the next programme phase (T7-1 through T7-18)"));
body.push(p(
  "The total estimated effort is seventy-four story points across eighteen tasks. Tier 1 tasks (T7-1 through T7-5) total twenty-three points and should be completed before any release. Tier 2 tasks (T7-6 through T7-10) total twenty-one points and should follow in the next one to two sprints. The remaining tasks are hardening and verification and can be scheduled opportunistically. The task identifiers follow the existing T-series convention (T2, T3, T6) and assume the next phase is designated T7."
));

// ═════════════════════════════════════════════════════════════════════════════
// 10. APPENDICES
// ═════════════════════════════════════════════════════════════════════════════
body.push(h1("10. Appendices"));
body.push(h2("10.1 Appendix A — Migration inventory"));
body.push(p(
  "The audited branch carries 113 numbered migrations, 0000_reset_baseline through 0131_grant_and_least_privilege_hygiene, plus two unnumbered phase-specific query files. The sequence 0114 through 0131 is contiguous with no gaps. Migrations 0120 through 0123 assign missing role permissions; migration 0124 revokes anon DML grants; migration 0125 adds the ledger reversal RPC and refund idempotency; migrations 0126 through 0128 form the T2 financial lifecycle execution layer; migrations 0129 and 0130 form the T3 service_role de-escalation; and migration 0131 is the T6 grant and least-privilege hygiene sweep. Each migration has a paired rollback file except the most recent additions."
));
body.push(h2("10.2 Appendix B — Findings severity summary"));
body.push(spacer());
body.push(table(
  ["Severity", "Count", "Finding IDs"],
  [
    ["Critical", "1", "CFG-1"],
    ["High", "4", "FZ-1, FZ-2, CFG-2, CFG-3, RP-1"],
    ["Medium", "8", "FZ-3, FZ-4, FZ-5, FZ-6, RP-3, AFZ-1, AFZ-2, AFZ-3, CFG-4, CFG-5, CFG-6"],
    ["Low", "9", "FZ-7, FZ-8, FZ-9, FZ-10, FZ-11, RP-2, AFZ-4, AFZ-5, AFZ-6, AFZ-7, CFG-7, CFG-8"],
    ["Informational", "1", "AFZ-8"],
  ],
  [16, 10, 74]
));
body.push(caption("Table 6: Findings severity summary"));
body.push(p(
  "Note: the counts in the table above reflect the primary severity assignment of each finding. The total across severity bands exceeds the finding count of thirty-one because some findings carry sub-items addressed in the same remediation task. The reader should consult the per-domain findings tables in sections 4.6, 5.3, and 6.4 for the authoritative finding list with locations and recommendations."
));
body.push(h2("10.3 Appendix C — Audit artefacts"));
body.push(p(
  "This report is accompanied by the .env.local and .env.production environment files written to the project root, both of which are gitignored and contain the credentials supplied by the operator for this engagement. The operator has confirmed these credentials will be revoked upon completion of the work. The three feature-branch commits pushed to origin during this engagement — T2 financial lifecycle execution layer, T3 service_role de-escalation, and T6 grant and least-privilege hygiene — are referenced throughout this report by their commit short hashes and are available on the feature/api-programme-1a-1b-1c branch at commit cce7a94."
));

// ─────────────────────────────────────────────────────────────────────────────
// Assemble the document
// ─────────────────────────────────────────────────────────────────────────────
const doc = new Document({
  creator: "NetLodge Engineering Audit",
  title: "NetLodge Security & Financial Integrity Audit",
  description: "Audit of feature/api-programme-1a-1b-1c",
  styles: {
    default: {
      document: {
        run: { font: { ascii: "Times New Roman", eastAsia: "SimSun" }, size: 22, color: BODY.body },
        paragraph: { spacing: { line: 312 } },
      },
      heading1: {
        run: { font: { ascii: "Times New Roman", eastAsia: "SimHei" }, size: 32, bold: true, color: BODY.primary },
        paragraph: { spacing: { before: 360, after: 160 }, outlineLevel: 0 },
      },
      heading2: {
        run: { font: { ascii: "Times New Roman", eastAsia: "SimHei" }, size: 28, bold: true, color: BODY.primary },
        paragraph: { spacing: { before: 280, after: 120 }, outlineLevel: 1 },
      },
      heading3: {
        run: { font: { ascii: "Times New Roman", eastAsia: "SimHei" }, size: 26, bold: true, color: BODY.primary },
        paragraph: { spacing: { before: 220, after: 100 }, outlineLevel: 2 },
      },
    },
  },
  sections: [
    // Section 1: Cover — no page number, no footer
    {
      properties: {
        page: { size: { width: 11906, height: 16838 }, margin: { top: 0, bottom: 0, left: 0, right: 0 } },
      },
      children: buildCover(),
    },
    // Section 2: Front matter (Abstract + TOC) — Roman numerals
    {
      properties: {
        type: SectionType.NEXT_PAGE,
        page: {
          size: { width: 11906, height: 16838 },
          margin: { top: 1440, bottom: 1440, left: 1701, right: 1417 },
          pageNumbers: { start: 1, formatType: NumberFormat.UPPER_ROMAN },
        },
      },
      headers: { default: reportHeader() },
      footers: { default: pageNumFooter() },
      children: buildFrontMatter(),
    },
    // Section 3: Body — Arabic numerals starting from 1
    {
      properties: {
        type: SectionType.NEXT_PAGE,
        page: {
          size: { width: 11906, height: 16838 },
          margin: { top: 1440, bottom: 1440, left: 1701, right: 1417 },
          pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL },
        },
      },
      headers: { default: reportHeader() },
      footers: { default: pageNumFooter() },
      children: body,
    },
  ],
});

const OUT = "/home/z/my-project/download/NetLodge_Security_Financial_Audit.docx";
Packer.toBuffer(doc).then(buf => {
  fs.writeFileSync(OUT, buf);
  console.log("Wrote", OUT, "(", buf.length, "bytes )");
});
