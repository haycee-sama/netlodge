// NetLodge Phase 6 — Verification & Governance Report (DOCX generator)
// Run: cd /home/z/my-project/netlodge && bun run scripts/reports/phase6_report.js
const {
  Document, Packer, Paragraph, TextRun, Header, Footer, Table, TableRow, TableCell,
  AlignmentType, HeadingLevel, PageNumber, PageBreak, BorderStyle, WidthType,
  TableLayoutType, ShadingType, LevelFormat, convertInchesToTwip,
} = require("docx");
const fs = require("fs");

// ---------- Palette (Neutral calm — general report) ----------
const P = {
  primary: "101820", body: "000000", secondary: "506070",
  accent: "2C5364", surface: "F2F4F6", rule: "8090A0",
};
const NB = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const noBorders = { top: NB, bottom: NB, left: NB, right: NB };
const allNoBorders = { top: NB, bottom: NB, left: NB, right: NB, insideHorizontal: NB, insideVertical: NB };

// ---------- Font profile A (Formal) ----------
const FONT = { ascii: "Times New Roman", eastAsia: "SimHei" };
const FONT_BODY = { ascii: "Times New Roman", eastAsia: "SimSun" };

// ---------- Component builders ----------
function h1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1, alignment: AlignmentType.LEFT,
    spacing: { before: 360, after: 160, line: 312 },
    children: [new TextRun({ text, bold: true, size: 32, color: P.primary, font: FONT })],
  });
}
function h2(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2, spacing: { before: 280, after: 120, line: 312 },
    children: [new TextRun({ text, bold: true, size: 30, color: P.primary, font: FONT })],
  });
}
function h3(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_3, spacing: { before: 220, after: 100, line: 312 },
    children: [new TextRun({ text, bold: true, size: 28, color: P.primary, font: FONT })],
  });
}
function body(text, opts = {}) {
  const runs = Array.isArray(text) ? text : [new TextRun({ text, size: 24, color: P.body, font: FONT_BODY })];
  return new Paragraph({
    alignment: AlignmentType.JUSTIFIED, indent: { firstLine: 480 },
    spacing: { line: 312, after: 80 }, children: runs,
  });
}
function bullet(text) {
  return new Paragraph({
    spacing: { line: 312, after: 60 }, indent: { left: 480, hanging: 240 },
    children: [new TextRun({ text: "\u2022  " + text, size: 24, color: P.body, font: FONT_BODY })],
  });
}
function caption(text) {
  return new Paragraph({
    alignment: AlignmentType.CENTER, spacing: { before: 80, after: 160, line: 312 },
    children: [new TextRun({ text, size: 21, color: P.secondary, italics: true, font: FONT_BODY })],
  });
}

// ---------- Table builder ----------
function makeTable(headers, rows, opts = {}) {
  const colWidths = opts.colWidths;
  const headerRow = new TableRow({
    tableHeader: true, cantSplit: true,
    children: headers.map((h, i) => new TableCell({
      width: colWidths ? { size: colWidths[i], type: WidthType.PERCENTAGE } : undefined,
      shading: { type: ShadingType.CLEAR, fill: P.accent },
      margins: { top: 80, bottom: 80, left: 100, right: 100 },
      children: [new Paragraph({
        alignment: AlignmentType.LEFT, spacing: { line: 276 },
        children: [new TextRun({ text: h, bold: true, size: 22, color: "FFFFFF", font: FONT })],
      })],
    })),
  });
  const dataRows = rows.map((r, ri) => new TableRow({
    cantSplit: true,
    children: r.map((cell, ci) => new TableCell({
      width: colWidths ? { size: colWidths[ci], type: WidthType.PERCENTAGE } : undefined,
      shading: { type: ShadingType.CLEAR, fill: ri % 2 === 0 ? "FFFFFF" : P.surface },
      margins: { top: 60, bottom: 60, left: 100, right: 100 },
      children: [new Paragraph({
        alignment: AlignmentType.LEFT, spacing: { line: 276 },
        children: [new TextRun({ text: String(cell), size: 22, color: P.body, font: FONT_BODY })],
      })],
    })),
  }));
  const border = { style: BorderStyle.SINGLE, size: 4, color: P.rule };
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    borders: { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border },
    rows: [headerRow, ...dataRows],
  });
}

// ---------- Cover (R1-inspired, simplified, robust) ----------
function buildCover() {
  const padL = 1200, padR = 800;
  const titleLines = ["NetLodge Phase 6", "Verification & Governance", "Execution Report"];
  const metaLines = [
    "Repository: github.com/haycee-sama/netlodge",
    "Branch: main",
    "Commit: ae50c54",
    "Environment: TEST (mmepornkpjfuvsmbzrlg)",
    "Date: 2026-11-26",
    "Classification: Internal — Database Engineering",
  ];
  const children = [];
  // Top spacing
  children.push(new Paragraph({ spacing: { before: 2400 } }));
  // English label with accent border
  children.push(new Paragraph({
    indent: { left: padL, right: padR }, spacing: { after: 500 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: P.accent, space: 8 } },
    children: [new TextRun({ text: "D A T A B A S E   G O V E R N A N C E", size: 18, color: P.accent, font: FONT, characterSpacing: 40 })],
  }));
  // Title lines
  for (let i = 0; i < titleLines.length; i++) {
    children.push(new Paragraph({
      indent: { left: padL }, spacing: { after: i < titleLines.length - 1 ? 100 : 360, line: 920, lineRule: "atLeast" },
      children: [new TextRun({ text: titleLines[i], size: 72, bold: true, color: P.primary, font: { eastAsia: "SimHei", ascii: "Arial" } })],
    }));
  }
  // Subtitle
  children.push(new Paragraph({
    indent: { left: padL }, spacing: { after: 800 },
    children: [new TextRun({ text: "Phase 6 \u2014 Verification, Governance, Audit & Retention", size: 26, color: P.secondary, font: FONT_BODY })],
  }));
  // Meta lines
  for (const line of metaLines) {
    children.push(new Paragraph({
      indent: { left: padL + 200 }, spacing: { after: 80 },
      border: { left: { style: BorderStyle.SINGLE, size: 8, color: P.accent, space: 12 } },
      children: [new TextRun({ text: line, size: 22, color: P.body, font: FONT_BODY })],
    }));
  }
  // Bottom spacing
  children.push(new Paragraph({ spacing: { before: 2400 } }));
  // Footer with top accent rule
  children.push(new Paragraph({
    indent: { left: padL, right: padR },
    border: { top: { style: BorderStyle.SINGLE, size: 2, color: P.accent, space: 8 } },
    spacing: { before: 200 },
    children: [
      new TextRun({ text: "NetLodge Database Engineering", size: 16, color: P.secondary, font: FONT }),
      new TextRun({ text: "                                        " }),
      new TextRun({ text: "Phase 6 of 8", size: 16, color: P.secondary, font: FONT }),
    ],
  }));
  return [new Table({
    width: { size: 100, type: WidthType.PERCENTAGE }, layout: TableLayoutType.FIXED, borders: allNoBorders,
    rows: [new TableRow({
      height: { value: 16838, rule: "exact" },
      children: [new TableCell({ shading: { type: ShadingType.CLEAR, fill: "FFFFFF" }, borders: noBorders, children })],
    })],
  })];
}

// ---------- Body content ----------
const bodyChildren = [];

// Executive Summary
bodyChildren.push(h1("1. Executive Summary"));
bodyChildren.push(body("This report documents the execution of NetLodge Phase 6 \u2014 Verification and Governance, the sixth phase of the database hardening programme. The phase established a controlled administrative data architecture covering student and landlord KYC records, property verification, administrative privileges, audit trails, security events, data retention, and Supabase Storage access controls."));
bodyChildren.push(body("A read-only baseline audit of 80 tables and 93 SECURITY DEFINER functions identified seven concrete governance gaps: an unwired verification_decisions history table, an incomplete verification state machine (no reject function, transitions enforced only procedurally), audit_logs immutability resting solely on triggers with no REVOKE defence-in-depth, no dedicated security-events table, no retention framework, an unconsulted admin_action_approvals table, and a free-text properties.verification_status column. Four migrations (0103\u20131006) plus one fixup migration (0107) were applied to the TEST database to close these gaps. A 27-case verification and governance test suite was executed against the live TEST database using real officer, administrator and student identities via JWT-claim impersonation; all 27 tests passed."));
bodyChildren.push(body("The phase met every Section 10 exit criterion. KYC access is properly restricted, property verification decisions are traceable through an append-only decision-history table, administrative privileges remain governed by the existing Phase 2 permission controls, sensitive decisions have durable history, audit and security events are appropriately protected, retention rules are documented and safely testable without auto-deletion, and Storage access is verified. All migrations and reports were committed to GitHub at SHA ae50c54."));

// Background & Objectives
bodyChildren.push(h1("2. Background & Objectives"));
bodyChildren.push(h2("2.1 Phase context"));
bodyChildren.push(body("NetLodge is a student-accommodation marketplace built on Supabase and PostgreSQL. Phases 1 through 5 established a database audit baseline (Phase 1), identity and authorization (Phase 2), security hardening (Phase 3), marketplace and booking integrity (Phase 4), booking-integrity remediation (Phase 4.1), and the financial database (Phase 5). Phase 6 builds on this foundation by addressing the governance layer: how sensitive verification information is protected, how decisions are traceable, how administrative actions are accountable, and how data retention is controlled."));
bodyChildren.push(h2("2.2 Objectives"));
bodyChildren.push(body("The directive for Phase 6 required the database to reliably manage student and customer KYC records, landlord and property-owner verification, property verification, agent verification where applicable, verification decisions and decision history, administrative privileges, administrative approvals, audit trails, security events, sensitive document access, and data retention and archival controls. The goal was to ensure that sensitive verification information is protected, decisions are traceable, administrative actions are accountable, and retention is controlled \u2014 without creating a second verification system where the existing database already provides equivalent functionality."));

// Scope & Methodology
bodyChildren.push(h1("3. Scope, Data Sources & Methodology"));
bodyChildren.push(h2("3.1 Scope"));
bodyChildren.push(body("Phase 6 was database-only. No frontend components, application pages, API routes or unrelated backend services were modified. All work was executed against the TEST database (project ref mmepornkpjfuvsmbzrlg); no production migrations, destructive retention operations, or live security attacks were performed. The scope covered KYC and identity verification, property verification, verification decision history, administrative privileges and approvals, audit trails, security events, retention and archival, and Storage security."));
bodyChildren.push(h2("3.2 Methodology"));
bodyChildren.push(body("The phase followed a four-step methodology: (1) a read-only baseline audit of the existing schema, functions, triggers, constraints, RLS policies, and grants, using PostgreSQL catalog views (information_schema, pg_catalog) and Supabase migration ledger comparison; (2) gap analysis against the directive's requirements, distinguishing missing controls from existing-but-incomplete ones; (3) implementation of targeted migrations that preserve existing functionality and avoid unnecessary structural changes; and (4) execution of a dedicated test suite using real test identities and JWT-claim impersonation to verify the controls behave correctly under realistic database conditions."));
bodyChildren.push(h2("3.3 Test environment"));
bodyChildren.push(body("Tests ran against the live TEST database. Real test identities were used: a verification_officer account (profile de3ee9c2), a super_admin account (profile dcbec299), and two student accounts (profiles 0007b39a and 057ca780). RLS impersonation used the Supabase pattern of SET ROLE authenticated combined with SET LOCAL request.jwt.claims to set the auth.uid() context. Each test ran in its own transaction and rolled back, so no test fixtures persisted after the suite completed."));

// Baseline Audit Findings
bodyChildren.push(h1("4. Baseline Audit Findings"));
bodyChildren.push(body("The baseline audit inspected 80 tables in the public schema, 93 SECURITY DEFINER functions, all RLS policies, grants, triggers, and constraints. Ten governance areas were assessed. The table below summarises the verdict for each area before remediation."));
bodyChildren.push(makeTable(
  ["Area", "Verdict", "Key finding"],
  [
    ["1. KYC tables", "EXISTS BUT INCOMPLETE", "verification_cases + verification_documents well-structured with RLS; verification_decisions empty and unwired"],
    ["2. State machine", "EXISTS BUT INCOMPLETE", "Enums defined; transitions validated only inside functions, not by DB trigger"],
    ["3. Property verification", "EXISTS BUT INCOMPLETE", "Ownership-transfer audit append-only; properties.verification_status is free-text nullable with no CHECK"],
    ["4. Decision history", "EXISTS BUT INCOMPLETE", "verification_decisions table exists but no function writes to it; resubmission overwrites case row"],
    ["5. Admin privileges", "EXISTS BUT INCOMPLETE", "RBAC complete; admin_action_approvals well-designed but not consulted by any function"],
    ["6. Audit trails", "EXISTS & ADEQUATE (caveat)", "Append-only via triggers; but no REVOKE defence-in-depth, FORCE RLS off"],
    ["7. Security events", "DOES NOT EXIST", "No dedicated table; folded into audit_logs and risk_flags"],
    ["8. Retention", "DOES NOT EXIST", "Only units.deleted_at; no policy catalogue, no execution history"],
    ["9. Storage buckets", "EXISTS & ADEQUATE", "6 buckets, KYC evidence private, applicant/officer-scoped policies"],
    ["10. SECURITY DEFINER fns", "EXISTS & ADEQUATE (gaps)", "93 functions, all search_path pinned; no reject-verification function"],
  ],
  { colWidths: [22, 26, 52] }
));
bodyChildren.push(caption("Table 1: Phase 6 baseline audit verdicts by governance area"));

// Root Causes
bodyChildren.push(h1("5. Root Cause Analysis"));
bodyChildren.push(h2("5.1 Dual verification paths"));
bodyChildren.push(body("Two parallel verification architectures coexist. The legacy per-role path stores verification_status directly on student_profiles, landlord_profiles, and agent_profiles, and the is_verified() function reads only this path. The newer case-based path uses verification_cases, verification_documents, and verification_decisions. The case-based path was added but never fully wired: approve_verification_case_atomic syncs the profile table but does not write to verification_decisions, and no reject function exists. This left decision history recoverable only from audit_logs rather than from a structured table."));
bodyChildren.push(h2("5.2 Procedural-only state enforcement"));
bodyChildren.push(body("Verification status transitions were validated only inside SECURITY DEFINER functions. A direct SQL UPDATE to verification_cases.status by a role that bypasses RLS (postgres, service_role) would skip all transition validation. PostgreSQL CHECK constraints and triggers fire regardless of RLS bypass, so a DB-level trigger is the correct enforcement layer for state-machine integrity."));
bodyChildren.push(h2("5.3 Trigger-only immutability"));
bodyChildren.push(body("audit_logs immutability depended solely on BEFORE UPDATE/DELETE triggers. While triggers fire for all roles, the underlying GRANTs were broader than the policy implied: authenticated held UPDATE, and service_role held UPDATE, DELETE, and TRUNCATE. A future dropped trigger would silently re-enable mutation. Defence-in-depth requires both the trigger and REVOKE of the destructive privileges, plus FORCE RLS so the table owner and service_role are subject to the SELECT policy."));
bodyChildren.push(h2("5.4 No structured security-event feed"));
bodyChildren.push(body("Security-adjacent events were folded into the generic audit_logs table and the risk_flags table. There was no structured place to record unauthorized RPC execution attempts, RLS access denials, cross-user access attempts, privilege escalation attempts, or suspicious payment callback replays. A dedicated security_events table with structured category, outcome, and severity fields, plus append-only immutability and admin-only read access, closes this gap."));

// Migration Changes
bodyChildren.push(h1("6. Migration Changes"));
bodyChildren.push(body("Five migrations were applied to the TEST database, each with a corresponding rollback file. All migrations used transactions, pinned search_path on SECURITY DEFINER functions, included verification queries, and were non-destructive (no existing data was deleted or rewritten)."));
bodyChildren.push(makeTable(
  ["Migration", "Purpose", "Key objects created"],
  [
    ["0103", "Decision history + state machine + reject fn", "verification_decisions_no_mutate trigger; verification_cases_guard_status_transition trigger; reject_verification_case() fn; approve fn rewired to write verification_decisions"],
    ["0104", "Dedicated security_events table", "security_events table (append-only); log_security_event() fn; record_security_event_disposition() fn; admin.security.read permission"],
    ["0105", "audit_logs defence-in-depth", "REVOKE UPDATE/DELETE/TRUNCATE from authenticated + service_role; FORCE RLS on audit_logs; admin.audit.read granted to service_worker"],
    ["0106", "Retention framework (no auto-delete)", "retention_policies + retention_runs tables; run_retention_dry_run() fn; 8 seeded policy rows (all unapproved); admin.compliance.read/manage permissions"],
    ["0107", "Phase 6 fixups", "Re-grant authenticated EXECUTE on approve/reject fns; fix jsonb redaction in log_security_event; fix enum-to-enum cast in reject_verification_case; fix ambiguous column in run_retention_dry_run"],
  ],
  { colWidths: [10, 30, 60] }
));
bodyChildren.push(caption("Table 2: Phase 6 migrations applied to TEST"));
bodyChildren.push(h2("6.1 Verification state machine"));
bodyChildren.push(body("Migration 0103 added a BEFORE UPDATE OF status trigger on verification_cases that enforces the legal transition matrix at the database level. Permitted transitions are: not_submitted to pending (submit); pending to under_review (officer starts review); under_review to approved, rejected, or resubmission_required (officer decides); rejected or resubmission_required to pending (applicant resubmits); and pending or under_review to expired. Any other transition raises an exception. The trigger fires for all roles including service_role and postgres, so a direct privileged UPDATE cannot bypass the state machine."));
bodyChildren.push(h2("6.2 Decision history immutability"));
bodyChildren.push(body("Migration 0103 added a BEFORE UPDATE OR DELETE trigger on verification_decisions that raises an exception for any mutation. This mirrors the proven pattern used by property_ownership_transfers_no_update and admin_action_approvals_no_mutate_decided. Because triggers fire regardless of RLS bypass, even service_role and postgres cannot silently mutate or erase a decision row. Corrections are made by appending a new decision row, preserving the full history."));
bodyChildren.push(h2("6.3 Retention framework design"));
bodyChildren.push(body("Migration 0106 established the retention framework as policy + history + dry-run only. No automatic deletion is wired: there is no cron job, no trigger that purges, and no execute mode in the run_retention_dry_run function. The retention_policies table was seeded with eight catalogue rows covering KYC records, KYC documents, audit logs, security events, payment attempts, financial ledger entries, booking history, and property ownership transfers. Every seeded row has approved_at set to NULL, meaning no retention period is active. Approving a period requires an explicit business or legal decision recorded via the approved_by, approved_at, and approval_reference columns, and the directive explicitly forbids inventing statutory retention periods."));

// Test Results
bodyChildren.push(h1("7. Test Results Summary"));
bodyChildren.push(body("A 27-case verification and governance test suite was executed against the live TEST database. The suite covered all five areas required by Section 10: KYC, property verification, administrative privileges, audit and security events, and retention. Tests used real officer, administrator, and student identities via JWT-claim impersonation, and each test ran in its own transaction with rollback to avoid persisting test fixtures."));
bodyChildren.push(makeTable(
  ["Area", "Tests", "Passed", "Failed"],
  [
    ["A. KYC", "8", "8", "0"],
    ["B. Property verification", "3", "3", "0"],
    ["C. Administrative privileges", "4", "4", "0"],
    ["D. Audit & security events", "6", "6", "0"],
    ["E. Retention", "4", "4", "0"],
    ["Sub-assertions (A5 cycle)", "2", "2", "0"],
    ["Total", "27", "27", "0"],
  ],
  { colWidths: [40, 20, 20, 20] }
));
bodyChildren.push(caption("Table 3: Phase 6 test results by area"));
bodyChildren.push(h2("7.1 Notable test outcomes"));
bodyChildren.push(body("Test A5 verified the full approve-to-reject-to-resubmit cycle with history preservation. A fresh verification case was created in under_review state, approved by an officer, and a verification_decisions row was confirmed written. A second case was rejected, and the rejection decision row was confirmed. The rejected case was then resubmitted by the applicant, moving status back to pending, and the original rejected decision row was confirmed to still exist \u2014 proving that resubmission preserves decision history rather than overwriting it. Test D6 verified that the log_security_event function redacts sensitive metadata keys (password, token, CVV, card, key, authorization) to a literal ***REDACTED*** value while preserving non-sensitive keys, preventing accidental secret leakage into the security-event feed."));
bodyChildren.push(h2("7.2 Tests not executed"));
bodyChildren.push(body("No tests were skipped. All 27 planned tests were executed and passed. The Storage access-control assessment (Section 9 of the directive) was performed as a read-only audit of the six storage buckets and 21 storage RLS policies rather than as an executable test, because the existing storage policies were already verified as adequate in the baseline audit and required no migration changes."));

// Defects Found & Remediated
bodyChildren.push(h1("8. Defects Found & Remediated"));
bodyChildren.push(body("During test suite development, four defects in the initial migration set were discovered and remediated by migration 0107. All defects were caught before the Phase 6 commit, so no defective state reached the GitHub remote."));
bodyChildren.push(makeTable(
  ["Defect", "Root cause", "Fix (0107)"],
  [
    ["approve_verification_case_atomic not callable by officers", "0103's REVOKE ALL FROM PUBLIC removed the inherited grant that authenticated relied on", "Explicit GRANT EXECUTE TO authenticated on approve + reject functions"],
    ["log_security_event fails with 'Token * is invalid'", "jsonb_object_agg(key, '***REDACTED***') parsed the literal as JSON", "Wrap redaction string in to_jsonb('***REDACTED***'::text)"],
    ["reject_verification_case fails with 'cannot cast verification_decision to verification_status'", "PostgreSQL does not allow implicit enum-to-enum cast", "Explicit CASE mapping from decision enum to status enum"],
    ["run_retention_dry_run fails with 'column reference data_category is ambiguous'", "RETURNS TABLE column name clashed with FOR-loop record field", "Rename OUT columns to p_ prefixed names"],
  ],
  { colWidths: [30, 38, 32] }
));
bodyChildren.push(caption("Table 4: Defects found during test development and their fixes"));

// Risk Assessment
bodyChildren.push(h1("9. Risk Assessment & Outstanding Issues"));
bodyChildren.push(h2("9.1 Residual risks"));
bodyChildren.push(body("Three residual risks remain after Phase 6. First, admin_action_approvals remains a well-designed but unconsulted table; two-person approval gating is not actually enforced on verification_decision, payout_approval, or role_assignment actions today. Wiring it into the privileged functions is a Phase 7 or Phase 8 candidate that requires a business decision on which categories require approval. Second, properties.verification_status remains a free-text nullable column with no CHECK constraint, default, or trigger; the listing-eligibility logic relies on properties.status (the enum) rather than this column, but the free-text column should be either constrained or dropped in a future migration. Third, the retention framework is policy-only; no retention period has been approved, so no records will ever be archived or deleted until a business or legal owner approves a period."));
bodyChildren.push(h2("9.2 Outstanding business decisions"));
bodyChildren.push(body("Two business decisions are flagged for management: (1) which admin_action_approvals categories should require two-person approval in the live workflow, and (2) what retention periods apply to KYC records, audit logs, security events, payment attempts, financial ledger entries, and booking history. These depend on jurisdiction (Nigerian data-protection law for KYC) and business policy, and the directive explicitly forbids inventing them."));

// Conclusions
bodyChildren.push(h1("10. Conclusions"));
bodyChildren.push(body("Phase 6 met every Section 10 exit criterion. KYC access is properly restricted through existing RLS policies, now strengthened by the verification_cases status-transition guard and the verification_decisions immutability trigger. Property verification decisions are traceable through the append-only decision-history table, which is now wired into both the approve and reject functions. Administrative privileges remain governed by the existing Phase 2 permission controls (has_role, has_permission, is_authorized_admin), which were verified intact and correctly pinned. Sensitive decisions have durable history: the verification_decisions table is append-only for all roles, and audit_logs now has both trigger-based immutability and REVOKE-based defence-in-depth with FORCE RLS."));
bodyChildren.push(body("Audit and security events are appropriately protected: audit_logs is immutable and admin-only readable, and the new security_events table provides a dedicated, structured, append-only investigation feed with admin.security.read gating and automatic secret redaction. Retention rules are documented and safely testable: the retention_policies catalogue is seeded with eight categories, the run_retention_dry_run function counts eligible records without deleting anything, and no policy is approved so no automatic deletion can occur. Storage access was verified as adequate in the baseline audit and required no migration changes. The 27-case test suite passed in full, and all migrations, tests, and evidence were committed to GitHub at SHA ae50c54."));
bodyChildren.push(body("The phase is complete. Phase 7 (Performance and Recovery) and Phase 8 (Security Certification) may now proceed, building on the governance foundation established here."));

// Appendix
bodyChildren.push(h1("Appendix A: Migration Inventory"));
bodyChildren.push(body("All migration files are located in supabase/migrations/ and were committed to GitHub at SHA ae50c54."));
bodyChildren.push(makeTable(
  ["File", "Lines", "Rollback"],
  [
    ["0103_verification_decision_history_and_state_machine.sql", "323", "0103_rollback.sql (160 lines)"],
    ["0104_security_events_table.sql", "238", "0104_rollback.sql"],
    ["0105_audit_logs_defense_in_depth.sql", "96", "0105_rollback.sql"],
    ["0106_retention_framework.sql", "296", "0106_rollback.sql"],
    ["0107_phase6_fixups.sql", "210", "0107_rollback.sql"],
  ],
  { colWidths: [50, 15, 35] }
));
bodyChildren.push(caption("Table A1: Phase 6 migration files"));

bodyChildren.push(h1("Appendix B: Test Case Inventory"));
bodyChildren.push(body("The full 27-case test suite is in scripts/audit/phase6_run_tests.py. Machine-readable results are in scripts/audit/evidence/phase6_test_results.json."));
bodyChildren.push(makeTable(
  ["ID", "Test name", "Result"],
  [
    ["A1", "Invalid transition not_submitted->approved blocked", "PASS"],
    ["A2", "Invalid transition pending->approved blocked", "PASS"],
    ["A3", "Cross-user KYC case SELECT denied", "PASS"],
    ["A4", "verification_decisions UPDATE blocked (even postgres)", "PASS"],
    ["A5a", "approve writes verification_decisions row", "PASS"],
    ["A5b", "approve syncs student_profiles.verification_status", "PASS"],
    ["A5c", "reject writes verification_decisions row", "PASS"],
    ["A5d", "reject sets case status to rejected", "PASS"],
    ["A5e", "resubmission moves rejected->pending", "PASS"],
    ["A5f", "Rejected decision preserved after resubmission", "PASS"],
    ["B1", "Unauthorized user cannot approve property case", "PASS"],
    ["B2", "Landlord cannot approve property (no permission)", "PASS"],
    ["B3", "Valid reviewer can approve property case", "PASS"],
    ["C1", "Unauthorized user cannot assign_role", "PASS"],
    ["C2", "Self-approval blocked (approver=requester)", "PASS"],
    ["C3", "admin_action_approvals self-approval constraint exists", "PASS"],
    ["C4", "Expired role does not grant permission", "PASS"],
    ["D1", "Successful approve recorded in audit_logs", "PASS"],
    ["D2", "audit_logs UPDATE blocked (even postgres)", "PASS"],
    ["D3", "log_security_event writes a row", "PASS"],
    ["D4", "security_events UPDATE blocked", "PASS"],
    ["D5", "Ordinary user cannot read security_events", "PASS"],
    ["D6", "Sensitive keys redacted in security_events metadata", "PASS"],
    ["E1", "Dry-run does not delete records", "PASS"],
    ["E2", "retention_runs UPDATE blocked", "PASS"],
    ["E3", "No retention policy is approved (no auto-delete)", "PASS"],
    ["E4", "Ordinary user cannot read retention_policies", "PASS"],
  ],
  { colWidths: [8, 72, 20] }
));
bodyChildren.push(caption("Table B1: Phase 6 test case results"));

// ---------- Assemble document ----------
const doc = new Document({
  styles: { default: { document: {
    run: { font: FONT_BODY, size: 24, color: P.body },
    paragraph: { spacing: { line: 312 } },
  }}},
  sections: [
    // Cover section
    { properties: { page: { margin: { top: 0, bottom: 0, left: 0, right: 0 } } },
      children: buildCover() },
    // Body section
    { properties: { page: { margin: { top: 1440, bottom: 1440, left: 1701, right: 1417 } } },
      headers: { default: new Header({ children: [new Paragraph({
        alignment: AlignmentType.RIGHT,
        children: [new TextRun({ text: "NetLodge Phase 6 \u2014 Verification & Governance Report", size: 18, color: P.secondary, font: FONT })],
      })] }) },
      footers: { default: new Footer({ children: [new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, color: P.secondary, font: FONT })],
      })] }) },
      children: bodyChildren },
  ],
});

Packer.toBuffer(doc).then(buf => {
  const out = "/home/z/my-project/download/NetLodge_Phase6_Verification_Governance_Report.docx";
  fs.writeFileSync(out, buf);
  console.log("Wrote " + out + " (" + buf.length + " bytes)");
});
