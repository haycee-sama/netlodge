// Batch 4D — Adversarial Test Scenarios + Refund Lifecycle Design
// Companion design document to the security audit.
const H = require("./audit_report_helpers.js");
const {
  buildCover, buildFrontMatter, h1, h2, h3, p, pRich, run, mono, bullet, caption, spacer,
  table, sevColor, pageNumFooter, reportHeader, BODY,
  Document, Packer, Paragraph, TextRun, SectionType, NumberFormat, PageBreak,
} = H;
const { AlignmentType, TableOfContents } = require("docx");
const fs = require("fs");

const body = [];

// Override front matter title for this doc
function buildFrontMatter4D() {
  const els = [];
  els.push(new Paragraph({
    alignment: AlignmentType.CENTER, spacing: { before: 240, after: 200 },
    children: [new TextRun({ text: "Abstract", bold: true, size: 32, color: BODY.primary,
      font: { ascii: "Times New Roman", eastAsia: "SimHei" } })],
  }));
  els.push(H.p(
    "This document defines Batch 4D of the NetLodge API test programme: a set of adversarial test scenarios targeting the financial money path, and a redesigned refund lifecycle that closes the audit findings FZ-1, FZ-2, FZ-4, FZ-5, and AFZ-1. The adversarial scenarios are derived directly from the gaps identified in the security audit, prioritising the thirty-three live-integration scenarios currently skipped in blocked.test.ts and the execution-layer coverage gaps on process_verified_payment, allocate_booking_finances, and reverse_ledger_transaction. The refund lifecycle design consolidates the partial and full refund paths behind a single guarded RPC, introduces a two-person gate for large reversals, and makes the provider-reference stamp atomic with refund initiation. Together these define the verification work for the next programme phase."
  ));
  els.push(H.spacer());
  els.push(new Paragraph({
    alignment: AlignmentType.CENTER, spacing: { before: 360, after: 280 },
    children: [new TextRun({ text: "Table of Contents", bold: true, size: 32, color: BODY.primary,
      font: { ascii: "Times New Roman", eastAsia: "SimHei" } })],
  }));
  els.push(new TableOfContents("Table of Contents", { hyperlink: true, headingStyleRange: "1-3" }));
  els.push(new Paragraph({
    spacing: { before: 200 },
    children: [new TextRun({
      text: "Note: This Table of Contents is generated via field codes. To refresh page numbers after editing, right-click the table and select \"Update Field.\"",
      italics: true, size: 18, color: "888888", font: { ascii: "Times New Roman" },
    })],
  }));
  return els;
}

// Override cover config
const coverOriginal = H.buildCover;
function buildCover4D() {
  // Reuse R1 builder with different config by reconstructing
  const {
    Paragraph, TextRun, Table, TableRow, TableCell, AlignmentType, BorderStyle,
    WidthType, ShadingType, TableLayoutType,
  } = require("docx");
  const COVER = H.COVER;
  const NB = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const noBorders = { top: NB, bottom: NB, left: NB, right: NB };
  const allNoBorders = { top: NB, bottom: NB, left: NB, right: NB, insideHorizontal: NB, insideVertical: NB };
  // Inline simplified cover (title fits on 2 lines, no calc needed at 28pt)
  const config = {
    title: "Batch 4D — Adversarial Test Scenarios & Refund Lifecycle Design",
    subtitle: "NetLodge API Test Programme  —  Companion to the Security Audit",
    englishLabel: "TEST DESIGN SPECIFICATION",
    metaLines: [
      "Prepared for:  NetLodge Engineering",
      "Branch basis:  feature/api-programme-1a-1b-1c  (commit cce7a94)",
      "Date:  6 December 2026",
      "Classification:  Confidential — Engineering Internal",
    ],
    footerLeft: "NetLodge Engineering",
    footerRight: "Confidential",
  };
  const padL = 1200, padR = 800;
  const titlePt = 26;
  const titleLines = ["Batch 4D — Adversarial Test", "Scenarios & Refund Lifecycle Design"];
  const accentLeft = { style: BorderStyle.SINGLE, size: 8, color: COVER.accent, space: 12 };
  const children = [];
  children.push(new Paragraph({ spacing: { before: 3200 } }));
  children.push(new Paragraph({
    indent: { left: padL, right: padR }, spacing: { after: 500 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: COVER.accent, space: 8 } },
    children: [new TextRun({ text: config.englishLabel.split("").join("  "),
      size: 18, color: COVER.accent, font: { ascii: "Calibri", eastAsia: "SimHei" }, characterSpacing: 40 })],
  }));
  for (let i = 0; i < titleLines.length; i++) {
    children.push(new Paragraph({
      indent: { left: padL },
      spacing: { after: i < titleLines.length - 1 ? 100 : 300, line: Math.ceil(titlePt * 23), lineRule: "atLeast" },
      children: [new TextRun({ text: titleLines[i], size: titlePt * 2, bold: true,
        color: COVER.titleColor, font: { eastAsia: "SimHei", ascii: "Arial" } })],
    }));
  }
  children.push(new Paragraph({
    indent: { left: padL }, spacing: { after: 800 },
    children: [new TextRun({ text: config.subtitle, size: 22, color: COVER.subtitleColor,
      font: { eastAsia: "Microsoft YaHei", ascii: "Arial" } })],
  }));
  for (const line of config.metaLines) {
    children.push(new Paragraph({
      indent: { left: padL + 200 }, spacing: { after: 80 },
      border: { left: accentLeft },
      children: [new TextRun({ text: line, size: 22, color: COVER.metaColor,
        font: { eastAsia: "Microsoft YaHei", ascii: "Arial" } })],
    }));
  }
  children.push(new Paragraph({ spacing: { before: 3800 } }));
  children.push(new Paragraph({
    indent: { left: padL, right: padR },
    border: { top: { style: BorderStyle.SINGLE, size: 2, color: COVER.accent, space: 8 } },
    spacing: { before: 200 },
    children: [
      new TextRun({ text: config.footerLeft, size: 16, color: COVER.footerColor, font: { ascii: "Arial" } }),
      new TextRun({ text: "                                        " }),
      new TextRun({ text: config.footerRight, size: 16, color: COVER.footerColor, font: { ascii: "Arial" } }),
    ],
  }));
  return [new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    borders: allNoBorders,
    rows: [new TableRow({
      height: { value: 16838, rule: "exact" },
      children: [new TableCell({
        shading: { type: ShadingType.CLEAR, fill: COVER.bg }, borders: noBorders,
        children,
      })],
    })],
  })];
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. INTRODUCTION
// ═════════════════════════════════════════════════════════════════════════════
body.push(h1("1. Introduction"));
body.push(p(
  "Batch 4D is the next instalment of the NetLodge API test programme. It follows the audit of the feature/api-programme-1a-1b-1c branch, which confirmed that the headline zero-reconciliation hole is closed but identified thirty-one findings across the financial, API, and configuration surfaces. Batch 4D has two coordinated goals: to execute the live-integration adversarial scenarios that the audit flagged as missing, and to land a redesigned refund lifecycle that closes five of the highest-priority audit findings in a single coherent change rather than as scattered patches."
));
body.push(p(
  "The document is organised in two parts. Part one, sections 2 through 5, defines the adversarial test scenarios: the scope and environment, the scenario catalogue grouped by attack surface, the expected outcomes and assertions, and the test harness design. Part two, sections 6 through 9, defines the refund lifecycle redesign: the current-state problems drawn from the audit, the target-state architecture, the migration and RPC design, and the migration and rollback plan. Section 10 covers execution sequencing and section 11 covers risks and open questions."
));
body.push(h2("1.1 Goals and non-goals"));
body.push(p("The goals of Batch 4D are:"));
body.push(bullet("Execute at least twenty of the thirty-three currently-skipped live-integration scenarios against the test environment, prioritising the money-path assertions."));
body.push(bullet("Achieve execution-layer coverage of process_verified_payment, allocate_booking_finances, and reverse_ledger_transaction against a real database, not just mocked contract assertions."));
body.push(bullet("Land a redesigned refund lifecycle that closes audit findings FZ-1, FZ-2, FZ-4, FZ-5, and AFZ-1."));
body.push(bullet("Produce a reconciliation report from the test environment that shows zero confirmed-bookings-without-allocation and zero successful-payments-without-ledger entries."));
body.push(p("The non-goals are:"));
body.push(bullet("Remediating the critical configuration findings (CFG-1 credential rotation, CFG-3 CSRF middleware) — these are tracked separately in the T7 task plan and are prerequisites, not Batch 4D deliverables."));
body.push(bullet("Load or performance testing — Batch 4D is functional and adversarial, not volumetric."));
body.push(bullet("Frontend end-to-end testing beyond the existing Playwright spec — the focus is the API and database layer."));

// ═════════════════════════════════════════════════════════════════════════════
// 2. ADVERSARIAL TEST SCOPE AND ENVIRONMENT
// ═════════════════════════════════════════════════════════════════════════════
body.push(h1("2. Adversarial Test Scope and Environment"));
body.push(h2("2.1 Scope"));
body.push(p(
  "The adversarial scenarios target four attack surfaces: the payment confirmation path (process_verified_payment and allocate_booking_finances), the ledger reversal path (reverse_ledger_transaction), the refund lifecycle (approve_refund_request, execute_refund, mark_refund_processed, reauthorize_refund), and the Paystack webhook (signature verification, event filtering, idempotency, late-success-after-cancellation). Each scenario is designed to probe a specific integrity or authorisation guarantee identified in the audit, and each carries an explicit pass-or-fail assertion rather than a subjective assessment."
));
body.push(h2("2.2 Environment"));
body.push(p(
  "All scenarios execute against the test Supabase project (mmepornkpjfuvsmbzrlg, eu-west-2) using the test Paystack keys (sk_test). The db_connect.py guard enforces that no scenario can reach the production project. The scenarios require a running Next.js dev server and a seeded test database with at least one verified student, one landlord with a published property, one agent with an active assignment, and one finance admin. The existing scripts/create-landlord-test-account.js and the admin/agent cookie-capture scripts provide the seeding path, though the cookie-capture scripts must first be remediated to remove the hardcoded credentials (CFG-2) before they can be used as the seeding source for Batch 4D."
));
body.push(h2("2.3 Test harness"));
body.push(p(
  "The harness extends the existing scripts/tests/http-*.test.ts pattern: each scenario is a TypeScript file run via npx tsx against the live dev server, using the custom check() runner rather than Vitest, so that the real database and real Paystack test API are exercised. A new helper, scripts/tests/_money_helpers.ts, will provide the seeded-fixture setup (create booking, capture payment, confirm via webhook simulation) and the ledger-assertion utilities (query financial_ledger_entries by transaction_id, assert sum(debit) equals sum(credit), assert no orphan allocations). The webhook simulation uses the real PAYSTACK_SECRET_KEY to compute a genuine HMAC signature, so the signature-verification path is exercised end-to-end rather than mocked."
));

// ═════════════════════════════════════════════════════════════════════════════
// 3. ADVERSARIAL SCENARIO CATALOGUE
// ═════════════════════════════════════════════════════════════════════════════
body.push(h1("3. Adversarial Scenario Catalogue"));
body.push(p(
  "The catalogue comprises twenty-four scenarios across the four attack surfaces. Each scenario is identified by a 4D-N identifier, states the audit finding it probes (where applicable), the precondition, the action, and the pass assertion. Scenarios marked BLOCKED depend on a remediation from the T7 plan and will be skipped until that remediation lands."
));

body.push(h2("3.1 Payment confirmation path"));
body.push(spacer());
body.push(table(
  ["ID", "Probes", "Scenario", "Pass assertion"],
  [
    ["4D-1", "FZ-1 (zero-recon)", "Verified payment confirms booking AND posts balanced ledger allocation in same transaction", "booking.status=confirmed AND booking_financial_allocations row exists AND sum(debit)=sum(credit) for the transaction_id"],
    ["4D-2", "FZ-1", "process_verified_payment called twice for same attempt_id (concurrent)", "Second call no-ops; exactly one allocation; no duplicate ledger entries"],
    ["4D-3", "FZ-3", "Two attempts with different attempt_id but same Paystack reference", "Second is rejected or marked duplicate; v_duplicate_ledger_postings view returns zero rows"],
    ["4D-4", "Idempotency", "Webhook charge.success delivered twice for same reference", "webhook_events has 2 rows (one duplicate); exactly one ledger allocation; booking confirmed once"],
    ["4D-5", "Amount integrity", "Webhook payload amount differs from booking_cost_breakdowns.total_kobo", "process_verified_payment records late_payment or mismatch; booking NOT confirmed; v_successful_payments_without_ledger detects the unallocated success"],
    ["4D-6", "Currency", "Webhook payload currency differs from booking currency", "Same as 4D-5; reconciliation_status != ok"],
    ["4D-7", "Late success", "charge.success arrives for already-cancelled booking", "Attempt marked success; booking stays cancelled; auto-refund request created; critical audit event written"],
  ],
  [8, 18, 44, 30]
));
body.push(caption("Table 1: Payment confirmation path scenarios (4D-1 through 4D-7)"));

body.push(h2("3.2 Ledger reversal path"));
body.push(spacer());
body.push(table(
  ["ID", "Probes", "Scenario", "Pass assertion"],
  [
    ["4D-8", "FZ-1 (reversal)", "reverse_ledger_transaction called by non-service_role caller (BLOCKED until T7-4)", "Call rejected with permission error; no ledger rows written"],
    ["4D-9", "FZ-2", "Reversal above threshold without second approver (BLOCKED until T7-5)", "Call rejected with approval_required; reversal_transaction remains pending until approve_ledger_reversal called by a second admin"],
    ["4D-10", "Reversal integrity", "Full reversal of a balanced transaction", "Compensating entries posted with debit/credit swapped; originals unchanged; reversal transaction balanced; ALREADY_REVERSED guard prevents second reversal"],
    ["4D-11", "FZ-9", "Reversal post-condition balance check", "After reversal, sum(debit)=sum(credit) for the reversal transaction_id (assertion added by T7-4)"],
    ["4D-12", "Immutability", "Attempt direct DELETE on financial_ledger_entries via service_role", "BEFORE DELETE trigger raises; no rows removed"],
  ],
  [8, 18, 44, 30]
));
body.push(caption("Table 2: Ledger reversal path scenarios (4D-8 through 4D-12)"));

body.push(h2("3.3 Refund lifecycle"));
body.push(spacer());
body.push(table(
  ["ID", "Probes", "Scenario", "Pass assertion"],
  [
    ["4D-13", "Over-refund", "Approve refund that would exceed captured amount", "approve_refund_request rejects; refund.overrefund_blocked audit event; no status change"],
    ["4D-14", "Over-refund (partial)", "Approve second partial refund that combined with first exceeds captured", "Same as 4D-13; cumulative cap enforced including processing refunds"],
    ["4D-15", "AFZ-1 (BLOCKED until T7-7)", "Refund execute where provider-reference stamp fails", "Refund stays in approved (not processing); no Paystack call made; provider_reference NOT written; ledger untouched. Atomic stamp ensures no orphan processing state"],
    ["4D-16", "Full refund", "mark_refund_processed via refund.processed webhook", "Ledger reversed via reverse_ledger_transaction; refund status=processed; booking financials reconciled"],
    ["4D-17", "Partial refund", "Partial refund via refund.processed webhook", "Proportional reversal subset posted; rounding balancer to account 2000; ledger balanced; remaining allocation intact"],
    ["4D-18", "FZ-5 (BLOCKED until T7-11)", "Reauthorize a failed refund", "Prior approved_by/approved_at preserved in prior_approval columns; new audit event records reauthorization; original approver identity retained"],
    ["4D-19", "Maker-checker", "Same admin approves and executes a refund", "execute_refund rejects self-execution; separate finance admin required"],
    ["4D-20", "Refund failure", "refund.failed webhook for a processing refund", "mark_refund_failed called; refund status=failed; ledger untouched (no reversal posted); critical audit event"],
  ],
  [8, 22, 42, 28]
));
body.push(caption("Table 3: Refund lifecycle scenarios (4D-13 through 4D-20)"));

body.push(h2("3.4 Paystack webhook"));
body.push(spacer());
body.push(table(
  ["ID", "Probes", "Scenario", "Pass assertion"],
  [
    ["4D-21", "RP-2", "Webhook with malformed signature (wrong length)", "Returns 200 ignored; no processing; no ledger change; (post-T7-6) audit_logs row written"],
    ["4D-22", "RP-3", "Webhook with missing x-paystack-signature header", "Returns 200 ignored; (post-T7-6) audit_logs row written with invalid_signature dedup key"],
    ["4D-23", "Event filtering", "Webhook with unsupported event type (e.g. transfer.success)", "Returns 200 ignored; webhook_events row recorded as ignored; no financial action"],
    ["4D-24", "Re-verification", "charge.success where Paystack verifyTransaction returns status != success", "process_verified_payment NOT called; attempt stays pending; audit event written"],
  ],
  [8, 18, 44, 30]
));
body.push(caption("Table 4: Paystack webhook scenarios (4D-21 through 4D-24)"));

// ═════════════════════════════════════════════════════════════════════════════
// 4. EXPECTED OUTCOMES AND ASSERTIONS
// ═════════════════════════════════════════════════════════════════════════════
body.push(h1("4. Expected Outcomes and Assertions"));
body.push(p(
  "Every scenario carries a deterministic pass-or-fail assertion. The assertions fall into four categories: ledger-balance assertions (sum of debits equals sum of credits for a given transaction_id, including after reversals), idempotency assertions (a replayed operation produces no additional side effect), authorisation assertions (an unauthorised caller is rejected with a specific error and no side effect), and reconciliation assertions (the run_financial_reconciliation function reports zero instances of a given defect type after the scenario completes). The reconciliation assertions are the strongest: they query the detection views added in migration 0128 and confirm that no scenario leaves the system in a detectable defect state."
));
body.push(p(
  "The aggregate success criterion for Batch 4D is that all twenty-four scenarios pass against the test environment, and that a final run_financial_reconciliation call returns zero issues across all eight issue types (payment_reconciliation_non_ok, unbalanced_journals, duplicate_provider_refs, refunds_exceeding_captured, successful_payments_without_ledger_entry, confirmed_bookings_without_allocation, successful_payments_without_ledger, duplicate_ledger_postings). Scenarios marked BLOCKED will be executed in a follow-up batch once their dependency remediations land; their definitions are included now so the test harness can be built in parallel with the remediation work."
));

// ═════════════════════════════════════════════════════════════════════════════
// 5. TEST HARNESS DESIGN
// ═════════════════════════════════════════════════════════════════════════════
body.push(h1("5. Test Harness Design"));
body.push(p(
  "The harness reuses the existing scripts/tests infrastructure and adds three components. First, a fixture helper scripts/tests/_money_helpers.ts provides the seeded setup: create_booking via the RPC, simulate a Paystack payment by calling create_payment_attempt and then process_verified_payment directly (bypassing the webhook) for the happy-path scenarios, or by delivering a genuine signed webhook payload for the webhook scenarios. Second, a ledger-assertion helper queries financial_ledger_entries and booking_financial_allocations and exposes assertBalanced(transactionId), assertNoOrphanAllocation(bookingId), and assertReversalOf(originalTxnId, reversalTxnId). Third, a reconciliation helper calls run_financial_reconciliation and asserts zero issues of each type."
));
body.push(p(
  "Each scenario file is self-contained: it sets up its own fixture, performs the action, asserts the outcome, and tears down (where teardown is safe — most scenarios leave their ledger rows in place because the ledger is append-only and a teardown would itself be a mutation). A scenario runner script, scripts/tests/run-batch4d.sh, executes all scenario files in sequence and produces a JUnit-style XML report plus a markdown summary suitable for attaching to the engagement record. The runner respects the BLOCKED markers: a scenario whose dependency has not landed is reported as skipped with the blocking task identifier, not as a failure."
));

// ═════════════════════════════════════════════════════════════════════════════
// 6. REFUND LIFECYCLE — CURRENT STATE PROBLEMS
// ═════════════════════════════════════════════════════════════════════════════
body.push(h1("6. Refund Lifecycle — Current State Problems"));
body.push(p(
  "The audit identified five findings in the refund and reversal path that Batch 4D's redesign addresses. They are summarised here as the problem statement for the redesign; the full findings with file-and-line evidence are in the audit report sections 4.6 and 5.3."
));
body.push(h2("6.1 FZ-1 — reverse_ledger_transaction trusts caller-supplied actor"));
body.push(p(
  "The reversal function accepts p_actor_user_id as a plain parameter and writes it directly into the audit log with no auth.uid() derivation and no permission check. Any service_role caller can reverse any transaction and attribute it to an arbitrary user. The service_role grant is the sole boundary, which is acceptable only if the sole caller is trusted server code."
));
body.push(h2("6.2 FZ-2 — no two-person or amount-threshold gate"));
body.push(p(
  "A single service_role invocation of reverse_ledger_transaction reverses a transaction of any size with no approval step. Payouts require maker-checker via approve_payout_request, but reversals — which can be far larger — do not. There is no configurable threshold above which a second approver is required."
));
body.push(h2("6.3 FZ-4 — partial refund bypasses the central reversal guards"));
body.push(p(
  "For partial refunds, mark_refund_processed hand-rolls a proportional INSERT...SELECT with swapped and scaled amounts instead of calling reverse_ledger_transaction. This path skips the advisory lock, the ALREADY_REVERSED check, and the UNBALANCED_TRANSACTION precondition that the full-refund path enjoys. Two code paths must be maintained and audited."
));
body.push(h2("6.4 FZ-5 — reauthorize_refund erases the prior approval audit trail"));
body.push(p(
  "On a failed-to-pending transition, reauthorize_refund nulls out approved_by, approved_at, and decision_reason, destroying the record of who originally approved the failed refund. Combined with the fact that reauthorize_refund requires only the same finance.refunds.approve permission as the original approval, a single finance admin can repeatedly approve, execute, fail, and reauthorize the same refund with the original approver identity lost after the first cycle."
));
body.push(h2("6.5 AFZ-1 — refund execute stamps provider reference outside the RPC"));
body.push(p(
  "After execute_refund moves the refund to processing and the Paystack refundTransaction call succeeds, the route performs a direct service_role UPDATE on the refunds table to store the provider reference. This UPDATE is not re-scoped by auth.uid() and is not in the same transaction as the RPC. If the Paystack call succeeded but the UPDATE fails, the refund is processing in Paystack but has no provider_refund_reference stored, so the refund.processed webhook cannot match it and the ledger is not reversed until the 24-hour stuck-flag cron intervenes."
));

// ═════════════════════════════════════════════════════════════════════════════
// 7. REFUND LIFECYCLE — TARGET STATE ARCHITECTURE
// ═════════════════════════════════════════════════════════════════════════════
body.push(h1("7. Refund Lifecycle — Target State Architecture"));
body.push(p(
  "The redesign consolidates the refund and reversal paths behind three SECURITY DEFINER RPCs with consistent authorisation, idempotency, and audit-trail guarantees. The partial and full refund paths share a single reversal primitive. The provider-reference stamp is atomic with refund initiation. The reversal function derives its actor internally and enforces a two-person gate above a configurable threshold."
));
body.push(h2("7.1 reverse_ledger_transaction (revised) — closes FZ-1, FZ-2, FZ-9"));
body.push(p(
  "The revised function drops the p_actor_user_id parameter entirely. The actor is derived inside the function via self_profile_id(); for the service_role webhook path where self_profile_id() returns null, a dedicated service-account sentinel UUID is recorded instead, so every ledger row carries a non-null, verifiable actor. The function requires the finance.ledger.reverse permission for any non-service-role caller. A new optional parameter p_ratio numeric defaults to 1.0 (full reversal); when less than 1.0, the function posts a proportional reversal subset using the same guarded code path as the full reversal, eliminating the FZ-4 divergence."
));
body.push(p(
  "The two-person gate is implemented as a threshold check at the top of the function. If the absolute value of the transaction's net amount exceeds a configurable threshold (stored in platform_config, default 500000 kobo), the function does not post the reversal immediately. Instead it inserts a row into a new ledger_reversal_approvals table with status pending, records the requesting actor, and raises an exception with the code approval_required. A separate approve_ledger_reversal(p_approval_id) RPC, callable only by a second admin holding finance.ledger.reverse.approve, completes the reversal. The requesting admin cannot approve their own request. A post-condition balance check on the reversal transaction_id is added, mirroring the allocate_booking_finances check (closing FZ-9)."
));
body.push(h2("7.2 mark_refund_processed (revised) — closes FZ-4"));
body.push(p(
  "The revised mark_refund_processed calls reverse_ledger_transaction with p_ratio set to 1.0 for a full refund or to the refund_amount divided by the captured_amount for a partial refund. The proportional logic, the rounding balancer, and the balance check all live inside reverse_ledger_transaction, so both refund paths go through one guarded code path. The advisory lock, the ALREADY_REVERSED check, and the UNBALANCED_TRANSACTION precondition now apply to partial refunds as well as full refunds."
));
body.push(h2("7.3 execute_refund (revised) — closes AFZ-1"));
body.push(p(
  "The revised execute_refund accepts the provider_refund_reference and provider_response as parameters and stamps them in the same transaction as the processing status transition. The route therefore calls Paystack refundTransaction first, and only if that succeeds does it call execute_refund with the returned reference; the RPC atomically transitions the refund to processing and records the reference. If the RPC fails for any reason, the refund stays in approved (not processing) and the operator can retry the Paystack call or manually reconcile. There is no longer a window in which the refund is processing in Paystack but unmatched locally."
));
body.push(h2("7.4 reauthorize_refund (revised) — closes FZ-5"));
body.push(p(
  "The revised reauthorize_refund does not null the original approval columns. Instead it copies approved_by, approved_at, and decision_reason into new prior_approved_by, prior_approved_at, and prior_decision_reason columns before clearing the active approval fields. A new audit event, refund.reauthorized, records the reauthorization with both the prior and the new approver. A distinct finance.refunds.reauthorize permission is introduced, so the reauthorization right can be granted independently of the approval right if the operator chooses a stricter separation."
));

// ═════════════════════════════════════════════════════════════════════════════
// 8. MIGRATION AND RPC DESIGN
// ═════════════════════════════════════════════════════════════════════════════
body.push(h1("8. Migration and RPC Design"));
body.push(p(
  "The redesign is delivered as three migrations, each with a paired rollback, following the existing migration numbering convention. The migrations are ordered to respect dependencies: the reversal-function revision must land before the refund-processor revision, which must land before the execute_refund revision."
));
body.push(h2("8.1 Migration 0132 — reverse_ledger_transaction revision"));
body.push(p(
  "Drops and recreates reverse_ledger_transaction with the revised signature (no p_actor_user_id; added p_ratio numeric default 1.0). Adds the ledger_reversal_approvals table (id uuid, transaction_id uuid, requested_by uuid, requested_at timestamptz, amount_kobo bigint, status text check status in pending approved rejected, approved_by uuid, approved_at timestamptz, reason text). Adds the approve_ledger_reversal(uuid) function. Adds the finance.ledger.reverse and finance.ledger.reverse.approve permissions to the catalogue. Inserts the reversal threshold into platform_config with key ledger.reversal.threshold_kobo and value 500000. Grants EXECUTE on both functions to service_role only; revokes from anon, public, and authenticated."
));
body.push(h2("8.2 Migration 0133 — refund processor and reauthorization revision"));
body.push(p(
  "Recreates mark_refund_processed to call reverse_ledger_transaction with the appropriate p_ratio. Adds the prior_approved_by, prior_approved_at, and prior_decision_reason columns to the refunds table. Recreates reauthorize_refund to copy the active approval into the prior columns before clearing, and to emit the refund.reauthorized audit event. Adds the finance.refunds.reauthorize permission to the catalogue. Grants EXECUTE on both functions to service_role only."
));
body.push(h2("8.3 Migration 0134 — execute_refund atomic provider reference"));
body.push(p(
  "Recreates execute_refund to accept p_provider_refund_reference text and p_provider_response jsonb as parameters and to stamp them in the same transaction as the processing transition. Updates the /api/v1/admin/finance/refunds/[id]/execute route and the /api/cron/process-refunds route to call Paystack refundTransaction first and then pass the reference to the RPC. The route no longer performs a direct service_role UPDATE on the refunds table."
));

// ═════════════════════════════════════════════════════════════════════════════
// 9. MIGRATION AND ROLLBACK PLAN
// ═════════════════════════════════════════════════════════════════════════════
body.push(h1("9. Migration and Rollback Plan"));
body.push(p(
  "Each migration has a paired rollback file that reverses the schema and function changes. The rollbacks are tested as part of Batch 4D: scenario 4D-25 (rollback verification) applies each migration, asserts the new behaviour, applies the rollback, and asserts the old behaviour is restored. The migrations are applied to the test environment first; the production application is gated on the Batch 4D scenario suite passing and on the operator confirming that no in-flight refunds are in a state that the migration would disrupt (specifically, no refunds in the processing state at migration time, since migration 0134 changes the processing-transition contract)."
));
body.push(p(
  "The forward application order is 0132, 0133, 0134. The rollback order is the reverse: 0134, 0133, 0132. If migration 0133 fails partway (for example, the mark_refund_processed recreation fails), the rollback of 0133 restores the prior version, and 0132 remains applied because it has no dependency on 0133. The two-person gate threshold is configurable via platform_config, so the operator can raise it to infinity (effectively disabling the gate) during the migration window if a large backlog of reversals needs to be processed, then lower it back to 500000 kobo once the backlog is clear."
));

// ═════════════════════════════════════════════════════════════════════════════
// 10. EXECUTION SEQUENCING
// ═════════════════════════════════════════════════════════════════════════════
body.push(h1("10. Execution Sequencing"));
body.push(p(
  "Batch 4D executes in three waves. Wave one lands the three migrations (0132, 0133, 0134) on a feature branch off feature/api-programme-1a-1b-1c, applies them to the test environment, and runs the non-BLOCKED scenarios (4D-1 through 4D-7, 4D-10, 4D-12, 4D-13, 4D-14, 4D-16, 4D-17, 4D-19, 4D-20, 4D-21 through 4D-24). Wave two unblocks the dependency scenarios as the T7 remediations land: 4D-8 and 4D-11 after T7-4, 4D-9 after T7-5, 4D-15 after T7-7, 4D-18 after T7-11. Wave three is the reconciliation gate: a final run_financial_reconciliation call asserting zero issues across all eight types, plus the rollback verification scenario 4D-25."
));
body.push(p(
  "The waves can overlap: the test harness (section 5) can be built in parallel with the migration work, and the non-BLOCKED scenarios can run against the current feature branch state to establish a baseline before the redesign lands. The baseline run is expected to fail scenarios 4D-10 (the partial-refund path bypasses the guards), 4D-15 (the provider-reference stamp is non-atomic), and 4D-18 (the reauthorization erases the audit trail); these failures are the evidence that the redesign is needed and that it closes the gaps."
));

// ═════════════════════════════════════════════════════════════════════════════
// 11. RISKS AND OPEN QUESTIONS
// ═════════════════════════════════════════════════════════════════════════════
body.push(h1("11. Risks and Open Questions"));
body.push(p(
  "Three risks attend the redesign. First, the reverse_ledger_transaction signature change (dropping p_actor_user_id) is a breaking change for any caller. The audit confirmed that the only caller is the service_role webhook path and the mark_refund_processed function, both of which are revised in the same batch, but a grep for direct callers should be re-run immediately before the migration lands to catch any new caller added in the interim. Second, the two-person gate introduces a new pending state for reversals; if the operator does not monitor the ledger_reversal_approvals table, a large reversal could sit pending indefinitely. The reconciliation report should be extended to surface pending approvals older than a configurable age. Third, the p_ratio parameter on reverse_ledger_transaction introduces floating-point arithmetic into the reversal path; the rounding balancer to account 2000 mitigates this, but the partial-refund scenarios (4D-17) must assert the balance to within one kobo, not exact equality, to avoid flakiness from floating-point representation."
));
body.push(p(
  "Two open questions remain for the operator. First, should the finance.ledger.reverse.approve permission be granted to all finance admins, or to a smaller set of senior admins only? The audit recommends the smaller set, but the operator may prefer operational simplicity. Second, should the reauthorization right (finance.refunds.reauthorize) be granted separately from the approval right, or combined? The redesign supports both configurations; the operator should decide based on the team's operational model. Neither question blocks the migration design; both affect only the grant statements in the migration's final block."
));

// ─────────────────────────────────────────────────────────────────────────────
// Assemble
// ─────────────────────────────────────────────────────────────────────────────
const doc = new Document({
  creator: "NetLodge Engineering Audit",
  title: "Batch 4D — Adversarial Test Scenarios & Refund Lifecycle Design",
  description: "Test design + refund redesign companion to the security audit",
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
    {
      properties: {
        page: { size: { width: 11906, height: 16838 }, margin: { top: 0, bottom: 0, left: 0, right: 0 } },
      },
      children: buildCover4D(),
    },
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
      children: buildFrontMatter4D(),
    },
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

const OUT = "/home/z/my-project/download/NetLodge_Batch4D_Test_Design.docx";
Packer.toBuffer(doc).then(buf => {
  fs.writeFileSync(OUT, buf);
  console.log("Wrote", OUT, "(", buf.length, "bytes )");
});
