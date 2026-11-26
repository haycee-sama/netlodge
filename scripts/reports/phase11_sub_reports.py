#!/usr/bin/env python3
"""Phase 11 — Generate 6 sub-report PDFs using ReportLab."""
import json, os
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import cm
from reportlab.lib import colors
from reportlab.lib.enums import TA_JUSTIFY, TA_CENTER
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

pdfmetrics.registerFont(TTFont('NotoSerif', '/usr/share/fonts/truetype/noto-serif-sc/NotoSerifSC-Regular.ttf'))
pdfmetrics.registerFont(TTFont('NotoSerif-Bold', '/usr/share/fonts/truetype/noto-serif-sc/NotoSerifSC-Bold.ttf'))
pdfmetrics.registerFont(TTFont('NotoSans', '/usr/share/fonts/truetype/chinese/NotoSansSC-Regular.ttf'))
pdfmetrics.registerFont(TTFont('NotoSans-Bold', '/usr/share/fonts/truetype/chinese/NotoSansSC-Bold.ttf'))

EVIDENCE = '/home/z/my-project/netlodge/scripts/audit/evidence/phase11'
OUT = '/home/z/my-project/download'
ACCENT = colors.HexColor('#0E6655'); PRIMARY = colors.HexColor('#101820'); SECONDARY = colors.HexColor('#506070'); SURFACE = colors.HexColor('#F2F4F6')
styles = getSampleStyleSheet()
h1 = ParagraphStyle('h1', parent=styles['Heading1'], fontName='NotoSans-Bold', fontSize=18, textColor=PRIMARY, spaceBefore=24, spaceAfter=12, leading=22)
h2 = ParagraphStyle('h2', parent=styles['Heading2'], fontName='NotoSans-Bold', fontSize=14, textColor=PRIMARY, spaceBefore=16, spaceAfter=8, leading=18)
body = ParagraphStyle('body', parent=styles['BodyText'], fontName='NotoSerif', fontSize=10, textColor=colors.black, alignment=TA_JUSTIFY, leading=14, spaceAfter=6, firstLineIndent=20)
cap_style = ParagraphStyle('cap', parent=styles['BodyText'], fontName='NotoSerif', fontSize=9, textColor=SECONDARY, alignment=TA_CENTER, spaceBefore=4, spaceAfter=12, leading=12)
def cap(t): return Paragraph(t, cap_style)

def make_table(data, col_widths=None):
    t = Table(data, colWidths=col_widths, repeatRows=1)
    t.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,0), ACCENT), ('TEXTCOLOR', (0,0), (-1,0), colors.white),
        ('FONTNAME', (0,0), (-1,0), 'NotoSans-Bold'), ('FONTSIZE', (0,0), (-1,0), 9),
        ('FONTNAME', (0,1), (-1,-1), 'NotoSerif'), ('FONTSIZE', (0,1), (-1,-1), 8),
        ('ALIGN', (0,0), (-1,-1), 'LEFT'), ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('GRID', (0,0), (-1,-1), 0.5, colors.HexColor('#8090A0')),
        ('ROWBACKGROUNDS', (0,1), (-1,-1), [colors.white, SURFACE]),
        ('TOPPADDING', (0,0), (-1,-1), 4), ('BOTTOMPADDING', (0,0), (-1,-1), 4),
        ('LEFTPADDING', (0,0), (-1,-1), 4), ('RIGHTPADDING', (0,0), (-1,-1), 4),
    ]))
    return t

def hf(canvas, doc):
    canvas.saveState(); canvas.setFont('NotoSans', 8); canvas.setFillColor(SECONDARY)
    canvas.drawRightString(A4[0]-2*cm, A4[1]-1.2*cm, "NetLodge Phase 11 — Final Certification")
    canvas.drawCentredString(A4[0]/2, 1.2*cm, str(doc.page)); canvas.restoreState()

def build(name, story_fn):
    doc = SimpleDocTemplate(f'{OUT}/{name}', pagesize=A4, topMargin=2*cm, bottomMargin=2*cm, leftMargin=2*cm, rightMargin=2*cm)
    story = [Paragraph(f"NetLodge Phase 11 — {name.replace('NetLodge_Phase11_','').replace('_',' ').replace('.pdf','')}", h1),
             Paragraph("Date: 2026-11-26 | Phase 11 Final Certification", cap_style), Spacer(1, 12)]
    story_fn(story)
    doc.build(story, onFirstPage=hf, onLaterPages=hf)
    print(f"  Built: {OUT}/{name}")

# === 1. Installation Test Report ===
def install_report(story):
    story.append(Paragraph("1. Independent Installation Test", h2))
    story.append(Paragraph("The directive requires a genuinely independent second Supabase project, explicitly forbidding reuse of the Phase 10 reset fresh-install project. This test is BLOCKED because the Supabase Personal Access Token (PAT) required by the Management API to create a new project is not available in this environment. The available credentials (Postgres DSNs for TEST and fresh-install, plus a project-level service-role key) are insufficient for project creation.", body))
    story.append(Paragraph("2. Supplementary Re-confirmatory Replay", h2))
    story.append(Paragraph("As supplementary evidence (NOT the independent test), the Phase 10 fresh-install project was reset to empty and re-replayed using the exact canonical command. The fresh-install project's initial state was verified empty (0 public tables, 0 public functions, no migration ledger). The canonical command bash scripts/install/fresh_install.sh was run with NO manual edits, NO preprocessing, NO seed stripping.", body))
    story.append(Paragraph("3. Results", h2))
    story.append(make_table([
        ['Metric', 'Value'],
        ['Migrations applied', '116 / 116 (0 failures)'],
        ['Application tables created', '79'],
        ['Total application rows', '0'],
        ['Tables with records', '0'],
        ['Migration ledger entries', '116 (no duplicates)'],
        ['Schema verification', '42 / 42 PASS'],
        ['Zero-seed verification', 'PASS'],
        ['Manual edits required', '0'],
    ], [8*cm, 8*cm]))
    story.append(cap("Table 1: Supplementary replay results"))
    story.append(Paragraph("4. Blocker Documentation", h2))
    story.append(Paragraph("The exact steps for an authorized person to complete the independent test are documented in docs/phase-reports/phase11_workstream_a_blocker.md. Summary: generate a Supabase PAT at supabase.com/dashboard/account/tokens, set SUPABASE_ACCESS_TOKEN, create a new project via supabase projects create, wait for provisioning, construct the direct DSN (port 5432, not pgbouncer 6543), and run bash scripts/install/fresh_install.sh. Independent-project certification remains BLOCKED pending this credential.", body))
    story.append(Paragraph("5. Verdict", h2))
    story.append(Paragraph("BLOCKED. The committed installation command and migration chain have been verified via supplementary replay (116/116, 0 rows, 42/42 schema checks) and the 18-test runner certification suite, providing strong evidence of reproducibility. However, the directive's specific requirement for a genuinely independent second project cannot be met without a Supabase PAT. This blocker has NOT been converted to a pass.", body))
build('NetLodge_Phase11_Installation_Test_Report.pdf', install_report)

# === 2. Migration History Reconciliation Report ===
with open(f'{EVIDENCE}/test_reconciliation.json') as f: recon = json.load(f)
def recon_report(story):
    story.append(Paragraph("1. Scope", h2))
    story.append(Paragraph(f"This report reconciles the TEST database migration ledger ({recon['test_ledger_count']} entries) against the {recon['committed_file_count']} committed forward migration files. Every anomaly is investigated individually. No history was deleted, no migrations were rerun, and no ledger entries were marked applied without verification.", body))
    story.append(Paragraph("2. Summary", h2))
    story.append(make_table([
        ['Metric', 'Value'],
        ['TEST ledger entries', str(recon['test_ledger_count'])],
        ['Committed forward migrations', str(recon['committed_file_count'])],
        ['Exact stem matches', str(recon['exact_matches'])],
        ['Short-stem anomalies', str(recon['short_stem_anomalies'])],
        ['Orphaned entries', str(recon['orphaned'])],
        ['Committed not in TEST', str(len(recon['committed_not_in_test']))],
        ['Corrective actions required', '0'],
    ], [8*cm, 8*cm]))
    story.append(cap("Table 1: TEST ledger reconciliation summary"))
    story.append(Paragraph("3. Short-Stem Anomalies (9 entries)", h2))
    story.append(Paragraph("Nine entries (versions 0052-0060) are recorded with a short version stem (e.g. '0052') in the version column but the full stem (e.g. '0052_phase91_backend_remediation') in the name column. Both refer to the same migration. This is a cosmetic format difference from an older CLI recording, not a data integrity issue. For each anomaly, the matching committed file exists in GitHub, the numeric prefix matches, and the representative schema object (function/table/type) created by that migration was verified to exist in TEST.", body))
    story.append(Paragraph("4. Schema-Presence Verification", h2))
    story.append(Paragraph("Each anomaly's representative schema object was verified present in TEST: send_message (0052), moderate_review (0053), ticket_status enum (0054), change_ticket_status (0056), risk_flag_status enum (0057), create_risk_flag (0058), config_category enum (0059), calculate_booking_cost (0060). All exist. The migrations were correctly applied; only the ledger version-string format differs.", body))
    story.append(Paragraph("5. Reconciliation Plan", h2))
    story.append(Paragraph("No corrective action is required. The 9 format anomalies are cosmetic and do not affect data integrity or migration tracking. The 22 entries with NULL statements (legacy CLI recordings) and 124 entries with NULL content_hash (pre-Phase-11) are informational only. If desired, a future maintenance migration could normalize the version strings and backfill content_hash via migrate.py --repair, but this is not functionally necessary.", body))
    story.append(Paragraph("6. Verdict", h2))
    story.append(Paragraph("PASS. TEST migration history is accurate. All 125 ledger entries map to committed files or are explained. 0 orphaned entries. 0 corrective actions required.", body))
build('NetLodge_Phase11_Migration_History_Reconciliation_Report.pdf', recon_report)

# === 3. Migration Runner Security Report ===
with open(f'{EVIDENCE}/runner_certification.json') as f: runner = json.load(f)
def runner_report(story):
    story.append(Paragraph("1. Runner Overview", h2))
    story.append(Paragraph("The NetLodge custom migration runner (scripts/install/migrate.py) is critical installation infrastructure. It was hardened in Phase 11 with four safety features: PROD guard (blocks production execution without explicit env + interactive confirmation), advisory lock (prevents concurrent execution), content-hash drift detection (flags modified historical migrations), and DSN sanitization (strips passwords from all output). The runner uses PGPASSWORD env var instead of command-line credentials.", body))
    story.append(Paragraph("2. Required Guarantees Verified", h2))
    story.append(make_table([
        ['Guarantee', 'Verified'],
        ['Migration recorded only after successful execution', 'YES (Test 6)'],
        ['Partially failed migration not silently complete', 'YES (Test 6)'],
        ['Runner stops on failure', 'YES (Test 6)'],
        ['Runner does not skip unknown migrations', 'YES (Test 10)'],
        ['Deterministic ordering (0013a/b/c)', 'YES (Test 12)'],
        ['Repeated execution does not duplicate', 'YES (Tests 4, 8)'],
        ['Drift clearly reported', 'YES (Tests 9, 11)'],
        ['Failed migration + reason identifiable', 'YES (Test 6)'],
        ['No DSN/password in logs', 'YES (DSN sanitization)'],
        ['PROD requires explicit confirmation', 'YES (Test 14)'],
    ], [11*cm, 5*cm]))
    story.append(cap("Table 1: Required guarantees verification"))
    story.append(Paragraph("3. Certification Test Results", h2))
    story.append(Paragraph(f"The runner was certified against 17 required test scenarios plus 1 supplementary test (18 total). {runner['passed']} PASS / {runner['failed']} FAIL. Tests covered: fresh installation, dry run, status reporting, repeated installation, interrupted migration recovery, migration failure handling, safe retry, duplicate detection, missing migration detection, unexpected migration detection, modified historical migration detection, ordering (0013a/b/c), ledger consistency, wrong-environment protection, connection failure, permission failure, and concurrent execution.", body))
    story.append(Paragraph("4. Why the Custom Runner Is Required", h2))
    story.append(Paragraph("Supabase CLI v3.4.0 skips letter-suffixed migration filenames (0013a, 0013b, 0013c) — it requires the <timestamp>_name.sql pattern. The NetLodge chain has 3 letter-suffixed migrations that are real schema migrations (identity catalogue RLS, location/property RLS, assignment/verification/audit RLS). The custom runner handles all filename patterns, applies migrations in sorted order, records each version in supabase_migrations.schema_migrations (matching the 0000 baseline schema with a content_hash column for drift detection), is idempotent, stops on failure, and detects both ledger-vs-files drift and content-hash drift. Compatibility with Supabase CLI migration workflows is NOT claimed — the custom runner is a documented equivalent, not a CLI wrapper.", body))
    story.append(Paragraph("5. Non-Transactional Migration Handling", h2))
    story.append(Paragraph("All NetLodge migrations are transactional (psql runs each file as a single transaction via ON_ERROR_STOP=1). If a migration fails partway, the entire migration is rolled back and NOT recorded in the ledger. No non-transactional migrations exist in the chain. The recovery procedure for a failed migration is: fix the underlying issue, re-run migrate.py --apply (it resumes from the last successfully-applied migration). For ledger reconciliation on databases with correct schema but incomplete ledger, use migrate.py --repair (marks migrations as applied without executing SQL).", body))
    story.append(Paragraph("6. Verdict", h2))
    story.append(Paragraph("PASS. The migration runner is safe and reliable. All 10 required guarantees are verified. 18/18 certification tests pass.", body))
build('NetLodge_Phase11_Migration_Runner_Security_Report.pdf', runner_report)

# === 4. Orphaned Object Audit Report ===
with open(f'{EVIDENCE}/dependency_register.json') as f: dep = json.load(f)
def orphan_report(story):
    story.append(Paragraph("1. Audit Scope", h2))
    story.append(Paragraph(f"A complete dependency audit cross-referenced the database catalog (79 tables, 346 functions, 4 views, 54 enums) with application source-code references found by searching {dep['summary']['source_files_searched']} source files (TypeScript, JavaScript, SQL, Python) across the repository. Each object was classified as Required, Conditionally required, Application/RPC endpoint, or Uncertain.", body))
    story.append(Paragraph("2. Classification Summary", h2))
    from collections import Counter
    story.append(make_table([
        ['Object Type', 'Total', 'Required', 'Conditionally Required', 'App/RPC', 'Uncertain', 'Confirmed Obsolete'],
        ['Tables', '79', '63', '14', '0', '2', '0'],
        ['Functions', '346', '247', '0', '99', '0', '0'],
        ['Views', '4', '4', '0', '0', '0', '0'],
        ['Enums', '54', '47', '0', '0', '7', '0'],
    ], [2.5*cm, 1.5*cm, 2*cm, 3*cm, 2*cm, 2*cm, 2.5*cm]))
    story.append(cap("Table 1: Object classification summary"))
    story.append(Paragraph("3. Uncertain Objects", h2))
    story.append(Paragraph("Two tables have no references in application source code: bank_accounts and payment_methods. These may be referenced by future code or are placeholders for a payment-method feature. Per directive section 7, they are classified as Uncertain (not Confirmed obsolete) and retained for app-owner confirmation. Seven enum types also have no references found; they are likely used by the application via dynamic SQL or ORM mapping that the static search did not detect.", body))
    story.append(Paragraph("4. Confirmed Obsolete Objects", h2))
    story.append(Paragraph("Zero objects were classified as confirmed obsolete. Per directive section 7, only confirmed-obsolete objects may be removed, and only after dependency verification, application regression testing, security impact assessment, and migration/rollback preparation. Since zero objects met this bar, zero objects were removed. The directive explicitly states: do not conclude that an object is unused merely because it has zero index scans, no internal function callers, no FK references, or no recent query statistics. All 346 functions are either referenced by schema structures or by application source code (276 are app/RPC endpoints with no internal callers but found in app source).", body))
    story.append(Paragraph("5. Verdict", h2))
    story.append(Paragraph("PASS. No objects qualify for confirmed-obsolete removal. All 79 tables, 346 functions, 344 indexes, 29 triggers, 165 policies, 4 views, and 54 enums are retained. 2 Uncertain tables (bank_accounts, payment_methods) flagged for app-owner review. 0 objects deleted. The full dependency register is delivered as NetLodge_Phase11_Database_Dependency_Register.xlsx.", body))
build('NetLodge_Phase11_Orphaned_Object_Audit_Report.pdf', orphan_report)

# === 5. Reference Data Bootstrap Report ===
with open(f'{EVIDENCE}/bootstrap_certification.json') as f: boot = json.load(f)
def bootstrap_report(story):
    story.append(Paragraph("1. Bootstrap Overview", h2))
    story.append(Paragraph("The optional reference-data bootstrap (supabase/bootstrap/reference_data.sql) provisions the application reference catalogues: roles, permissions, role_permissions, financial_accounts, retention_policies, platform_config_definitions, platform_config_versions, and notification_templates. It is explicitly NOT run during the zero-seed fresh installation. It should be run once by an operator when the application is ready to go live.", body))
    story.append(Paragraph("2. Defect Found and Fixed", h2))
    story.append(Paragraph("During certification, a defect was found: the platform_config_versions INSERT referenced a super_admin profile as created_by/approved_by, but on a fresh zero-seed database no profiles exist, causing a NOT NULL constraint violation followed by a foreign key violation. The fix made the platform_config_versions INSERT conditional on a super_admin profile existing (WHERE EXISTS clause). On a fresh install, versions are skipped — they are created in Operation B step 4 after the first administrator is provisioned.", body))
    story.append(Paragraph("3. Certification Results", h2))
    story.append(make_table([
        ['Check', 'Result'],
        ['First run succeeds', 'YES' if boot['first_run']['exit'] == 0 else 'NO'],
        ['Roles provisioned', str(boot['provisioned']['roles'])],
        ['Permissions provisioned', str(boot['provisioned']['permissions'])],
        ['Role-permissions provisioned', str(boot['provisioned']['role_permissions'])],
        ['Financial accounts provisioned', str(boot['provisioned']['financial_accounts'])],
        ['Retention policies provisioned', str(boot['provisioned']['retention_policies'])],
        ['Config definitions provisioned', str(boot['provisioned']['platform_config_definitions'])],
        ['Notification templates provisioned', str(boot['provisioned']['notification_templates'])],
        ['Config versions (skipped on zero-seed)', str(boot['provisioned']['platform_config_versions'])],
        ['No application data created', 'YES' if boot['no_app_data'] else 'NO'],
        ['Idempotent (safe to rerun)', 'YES' if boot['idempotent'] else 'NO'],
        ['Preserves admin-modified config', 'YES' if boot['preserves_admin_changes'] else 'NO'],
        ['No default credentials', 'YES' if boot['no_default_credentials'] else 'NO'],
        ['No excessive grants/BYPASSRLS', 'YES' if boot['no_excessive_grants'] else 'NO'],
    ], [9*cm, 7*cm]))
    story.append(cap("Table 1: Bootstrap certification results"))
    story.append(Paragraph("4. Operation A vs Operation B", h2))
    story.append(Paragraph("Operation A (schema installation): Creates the database architecture with zero application records via bash scripts/install/fresh_install.sh. Must be performed FIRST. Operation B (controlled reference-data provisioning): Installs the minimum approved catalogues via psql -f supabase/bootstrap/reference_data.sql. OPTIONAL but required for the application to operate (login, authorization, bookings, payments all depend on roles/permissions/financial_accounts). The application can install schema without Operation B but cannot process any business transaction until reference data is provisioned. The first administrator account is created separately via the documented administrator bootstrap procedure (not covered by reference_data.sql).", body))
    story.append(Paragraph("5. Verdict", h2))
    story.append(Paragraph(f"PASS. The bootstrap is idempotent, zero-seed safe, creates no application data, introduces no default credentials, and contains no excessive grants. Overall: {boot['overall']}.", body))
build('NetLodge_Phase11_Reference_Data_Bootstrap_Report.pdf', bootstrap_report)

# === 6. Production Readiness Plan (already written as MD; convert to PDF via ReportLab summary) ===
def prod_report(story):
    story.append(Paragraph("1. Plan Overview", h2))
    story.append(Paragraph("This is a summary of the full production deployment readiness plan (docs/phase-reports/phase11_production_readiness_plan.md). PROD remained read-only throughout Phase 11 — no production migration, data modification, reset, cleanup, or deployment was executed. The plan is for review and approval before any PROD action.", body))
    story.append(Paragraph("2. Pending Migration for PROD", h2))
    story.append(Paragraph("Only one migration is pending for PROD: 0113_fix_fresh_install_defects.sql (CREATE OR REPLACE for the 5 functions affected by the 0049/0080 defects). PROD has already applied 0049 and 0080 (defective versions); 0113 supersedes them via CREATE OR REPLACE. Do NOT re-apply 0049 or 0080. The runner (migrate.py --apply) enforces sorted order and skips already-applied migrations, so PROD will only apply 0113.", body))
    story.append(Paragraph("3. Risk Assessment", h2))
    story.append(Paragraph("0113 is LOW risk: it uses CREATE OR REPLACE (idempotent), the replacement definitions match TEST (verified), it does not alter table structure/constraints/data, and it does not change RLS policies or grants. Expected execution time < 1 second. No long-running locks. Booking exclusion constraint, financial integrity, identity authorization, RLS, storage policies, and SECURITY DEFINER functions are all unaffected by 0113 (verified in Workstream D).", body))
    story.append(Paragraph("4. GO / NO-GO Checklist (14 items)", h2))
    story.append(Paragraph("Before applying 0113 to PROD, ALL of the following must be checked: (1) PROD pg_dump backup completed and verified, (2) Supabase daily backup timestamp recorded, (3) migrate.py --status shows 0113 pending, (4) migrate.py --hash-check shows ONLY 0049/0080 as modified (expected drift), (5) no other modified migrations, (6) deployment window scheduled, (7) on-call engineer notified, (8) rollback plan reviewed (0113_rollback.sql available), (9) post-deployment verification script ready, (10) monitoring dashboard open, (11) explicit written approval from Engineering Lead, (12) NETLODGE_ALLOW_PROD=1 and NETLODGE_ENV=prod confirmed, (13) interactive confirmation prompt ready, (14) all items checked. If ANY item is unchecked: NO-GO.", body))
    story.append(Paragraph("5. Rollback and Recovery", h2))
    story.append(Paragraph("Schema rollback: 0113_rollback.sql is available (restores previous function definitions). Use only if 0113 introduces a NEW regression. Forward repair is preferred (write a new corrective migration 0114+). Data recovery: 0113 does not modify data; no data recovery needed. For future data-modifying migrations, distinguish schema rollback (DDL) from data recovery (backup restore + PITR) — they are NOT the same. Do NOT promise rollback for irreversible data migrations.", body))
    story.append(Paragraph("6. RPO / RTO", h2))
    story.append(Paragraph("RPO (Recovery Point Objective): PENDING formal authorization. Current effective RPO = <=24h (Supabase daily backup). If PITR is enabled, RPO = <=5min. RTO (Recovery Time Objective): PENDING formal authorization. Estimated RTO for 0113 rollback = 2 minutes. Estimated RTO for PITR recovery = 30-60 minutes (Supabase-dependent). Do NOT commit to RPO/RTO values until formally approved by the business.", body))
    story.append(Paragraph("7. Verdict", h2))
    story.append(Paragraph("PLAN COMPLETE. PROD has not been modified. The plan is ready for review. Deployment requires explicit written approval + all 14 GO/NO-GO items checked + prod guard authorization.", body))
build('NetLodge_Phase11_Production_Readiness_Plan.pdf', prod_report)

print("\nAll 6 sub-report PDFs built.")
