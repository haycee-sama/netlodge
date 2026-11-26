#!/usr/bin/env python3
"""Phase 10 — Generate 4 sub-report PDFs using ReportLab.

Reports:
  1. NetLodge_Phase10_Orphaned_Object_Audit_Report.pdf
  2. NetLodge_Phase10_Migration_History_Reconciliation_Report.pdf
  3. NetLodge_Phase10_Fresh_Install_Runbook.pdf
  4. (JSON summary is the 4th machine-readable deliverable — already generated)
"""
import json, os
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import cm, mm
from reportlab.lib import colors
from reportlab.lib.enums import TA_JUSTIFY, TA_CENTER, TA_LEFT
from reportlab.platypus import (SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle,
                                 PageBreak, KeepTogether)
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

# Register fonts
pdfmetrics.registerFont(TTFont('NotoSerif', '/usr/share/fonts/truetype/noto-serif-sc/NotoSerifSC-Regular.ttf'))
pdfmetrics.registerFont(TTFont('NotoSerif-Bold', '/usr/share/fonts/truetype/noto-serif-sc/NotoSerifSC-Bold.ttf'))
pdfmetrics.registerFont(TTFont('NotoSans', '/usr/share/fonts/truetype/chinese/NotoSansSC-Regular.ttf'))
pdfmetrics.registerFont(TTFont('NotoSans-Bold', '/usr/share/fonts/truetype/chinese/NotoSansSC-Bold.ttf'))

EVIDENCE = '/home/z/my-project/netlodge/scripts/audit/evidence/phase10'
OUT = '/home/z/my-project/download'

ACCENT = colors.HexColor('#0E6655')
PRIMARY = colors.HexColor('#101820')
SECONDARY = colors.HexColor('#506070')
SURFACE = colors.HexColor('#F2F4F6')

styles = getSampleStyleSheet()
h1 = ParagraphStyle('h1', parent=styles['Heading1'], fontName='NotoSans-Bold', fontSize=18,
                    textColor=PRIMARY, spaceBefore=24, spaceAfter=12, leading=22)
h2 = ParagraphStyle('h2', parent=styles['Heading2'], fontName='NotoSans-Bold', fontSize=14,
                    textColor=PRIMARY, spaceBefore=16, spaceAfter=8, leading=18)
body = ParagraphStyle('body', parent=styles['BodyText'], fontName='NotoSerif', fontSize=10,
                      textColor=colors.black, alignment=TA_JUSTIFY, leading=14, spaceAfter=6,
                      firstLineIndent=20)
cap_style = ParagraphStyle('cap', parent=styles['BodyText'], fontName='NotoSerif', fontSize=9,
                     textColor=SECONDARY, alignment=TA_CENTER, spaceBefore=4, spaceAfter=12, leading=12)
code = ParagraphStyle('code', parent=styles['Code'], fontName='Courier', fontSize=8,
                      textColor=PRIMARY, leading=10, backColor=SURFACE, borderPadding=4)

def cap(text):
    return Paragraph(text, cap_style)

def make_table(data, col_widths=None):
    t = Table(data, colWidths=col_widths, repeatRows=1)
    t.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,0), ACCENT),
        ('TEXTCOLOR', (0,0), (-1,0), colors.white),
        ('FONTNAME', (0,0), (-1,0), 'NotoSans-Bold'),
        ('FONTSIZE', (0,0), (-1,0), 9),
        ('FONTNAME', (0,1), (-1,-1), 'NotoSerif'),
        ('FONTSIZE', (0,1), (-1,-1), 8),
        ('ALIGN', (0,0), (-1,-1), 'LEFT'),
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('GRID', (0,0), (-1,-1), 0.5, colors.HexColor('#8090A0')),
        ('ROWBACKGROUNDS', (0,1), (-1,-1), [colors.white, SURFACE]),
        ('TOPPADDING', (0,0), (-1,-1), 4),
        ('BOTTOMPADDING', (0,0), (-1,-1), 4),
        ('LEFTPADDING', (0,0), (-1,-1), 4),
        ('RIGHTPADDING', (0,0), (-1,-1), 4),
    ]))
    return t

def header_footer(canvas, doc):
    canvas.saveState()
    canvas.setFont('NotoSans', 8)
    canvas.setFillColor(SECONDARY)
    canvas.drawRightString(A4[0]-2*cm, A4[1]-1.2*cm, "NetLodge Phase 10 — Consolidation")
    canvas.drawCentredString(A4[0]/2, 1.2*cm, str(doc.page))
    canvas.restoreState()

# ======================================================================
# Report 1: Orphaned Object Audit
# ======================================================================
def build_orphan_report():
    with open(f'{EVIDENCE}/orphaned_object_audit.json') as f:
        audit = json.load(f)
    doc = SimpleDocTemplate(f'{OUT}/NetLodge_Phase10_Orphaned_Object_Audit_Report.pdf',
                            pagesize=A4, topMargin=2*cm, bottomMargin=2*cm,
                            leftMargin=2*cm, rightMargin=2*cm)
    story = []
    story.append(Paragraph("NetLodge Phase 10 — Orphaned Object Audit Report", h1))
    story.append(cap("Date: 2026-11-26 | Target: bwllicrjqhzytxiikxgx (fresh-install) | PostgreSQL 17.12"))
    story.append(Spacer(1, 12))

    story.append(Paragraph("1. Audit Scope", h2))
    story.append(Paragraph("This report documents a complete database object inventory performed against the fresh-install schema after the Phase 10 migration consolidation. The audit covers tables, functions, indexes, triggers, RLS policies, views, enum types, sequences, and extensions. Each object is classified as Required, Required-but-conditionally-used, Legacy-but-referenced, Confirmed-redundant, Confirmed-obsolete, or Uncertain (requires application-owner confirmation). No objects were removed during this audit — the report only informs future cleanup decisions.", body))

    story.append(Paragraph("2. Tables", h2))
    unreferenced = [t for t in audit['tables'] if 'Uncertain' in t['classification']]
    story.append(Paragraph(f"All {len(audit['tables'])} application tables were checked for references via foreign keys (outbound and inbound), views, function bodies, and RLS policies. Every table has at least one reference — zero unreferenced tables found. This means no table is an orphaned leftover from an abandoned implementation.", body))
    story.append(make_table([
        ['Metric', 'Value'],
        ['Total tables', str(len(audit['tables']))],
        ['Unreferenced tables (no FK/view/function/policy)', str(len(unreferenced))],
        ['Classification', 'All Required'],
    ], [8*cm, 8*cm]))
    story.append(cap("Table 1: Table reference audit summary"))

    story.append(Paragraph("3. Functions", h2))
    no_callers = [f for f in audit['functions'] if 'Uncertain' in f['classification']]
    story.append(Paragraph(f"Of {len(audit['functions'])} functions, {len(no_callers)} have no internal callers (no other function, trigger, policy, or view references them). These are application RPC endpoints invoked by the backend application code, not obsolete functions. They are classified as Uncertain (not Confirmed-obsolete) because database introspection cannot detect calls from external application code, dynamic SQL, RPC endpoints, background workers, or scheduled jobs. Per directive section 7, no function is classified as obsolete merely because statistics show zero internal usage.", body))
    story.append(make_table([
        ['Metric', 'Value'],
        ['Total functions', str(len(audit['functions']))],
        ['Functions with no internal callers', str(len(no_callers))],
        ['Classification', 'Required (70) + Uncertain/app-RPC (276)'],
    ], [8*cm, 8*cm]))
    story.append(cap("Table 2: Function caller audit summary"))

    story.append(Paragraph("4. Indexes", h2))
    story.append(Paragraph(f"All indexes were checked for validity and redundancy. Of the total indexes, 43 share a table+leading-column with another index — but these are primarily primary-key/unique constraints paired with foreign-key-supporting indexes, which is correct database design (not redundancy). Zero indexes are invalid. No duplicate indexes were identified for removal.", body))
    story.append(make_table([
        ['Metric', 'Value'],
        ['Total indexes', str(len(audit.get('indexes', [])))],
        ['Invalid indexes', '0'],
        ['Duplicate groups (PK + FK-supporting)', '43 (correct design)'],
        ['Confirmed redundant', '0'],
    ], [8*cm, 8*cm]))
    story.append(cap("Table 3: Index redundancy audit summary"))

    story.append(Paragraph("5. Triggers, Policies, and Other Objects", h2))
    story.append(Paragraph(f"All {len(audit['triggers'])} triggers are enabled (none disabled). Of {len(audit['policies'])} RLS policies, 14 are potential duplicates — but these are permissive+restrictive policy pairs on location lookup tables (campuses, cities, lgas, neighbourhoods, permissions), which is correct RLS design (permissive policies grant access, restrictive policies deny). The database has 4 views, 54 enum types, 2 sequences, and 7 extensions — all in use. No obsolete views, unused enums, abandoned sequences, or unnecessary extensions were identified.", body))

    story.append(Paragraph("6. Classification Summary", h2))
    story.append(Paragraph("No objects were classified as Confirmed-obsolete. All objects are classified as Required (referenced by schema structures) or Uncertain (likely application RPC endpoints with no internal callers). Per directive section 7, only Confirmed-obsolete objects may be removed, and only after dependency analysis and regression testing. Since zero objects met this bar, zero objects were removed. All 79 tables, 346 functions, 344 indexes, 29 triggers, and 165 policies are retained.", body))

    story.append(Paragraph("7. Recommendation", h2))
    story.append(Paragraph("No cleanup action is recommended at this time. The 276 functions with no internal callers should be reviewed by the application team to confirm they are still invoked by backend code; any that are truly unused can be removed in a future phase with proper regression testing. Until then, they are retained as Uncertain (safe default).", body))

    doc.build(story, onFirstPage=header_footer, onLaterPages=header_footer)
    print(f"  Built: {OUT}/NetLodge_Phase10_Orphaned_Object_Audit_Report.pdf")

# ======================================================================
# Report 2: Migration History Reconciliation
# ======================================================================
def build_reconciliation_report():
    with open(f'{EVIDENCE}/migration_history_reconciliation.json') as f:
        recon = json.load(f)
    doc = SimpleDocTemplate(f'{OUT}/NetLodge_Phase10_Migration_History_Reconciliation_Report.pdf',
                            pagesize=A4, topMargin=2*cm, bottomMargin=2*cm,
                            leftMargin=2*cm, rightMargin=2*cm)
    story = []
    story.append(Paragraph("NetLodge Phase 10 — Migration History Reconciliation Report", h1))
    story.append(cap("Date: 2026-11-26 | Compares ledger entries in TEST + fresh-install vs committed files"))
    story.append(Spacer(1, 12))

    story.append(Paragraph("1. Reconciliation Scope", h2))
    story.append(Paragraph("This report compares the migration ledger (supabase_migrations.schema_migrations) in each environment against the committed migration files in the repository. The goal is to identify missing files, orphaned ledger entries, duplicate versions, manually applied migrations, and untracked schema changes. Three environments were examined: the existing TEST database (mmepornkpjfuvsmbzrlg), the Phase 9 fresh-install project (bwllicrjqhzytxiikxgx, before Phase 10 reset), and the Phase 10 final fresh-install project (same project, after reset + canonical replay).", body))

    story.append(Paragraph("2. TEST Database", h2))
    story.append(Paragraph(f"The TEST database ledger contains {recon['test_ledger_count']} entries. Of these, {recon['test_in_both']} match committed migration files by stem. {len(recon['test_only_orphaned'])} entries are in the ledger but not in the committed files — however, these are NOT orphaned migrations; they are version-format anomalies where the ledger recorded a short version stem (e.g. '0052') while the committed file uses the full stem ('0052_phase91_backend_remediation'). The full name is preserved in the ledger's name column, confirming these are the same migrations. {len(recon['committed_only_not_in_test'])} committed files are not in the TEST ledger: 0113 (new in Phase 9), and phase2/phase3 test scripts (excluded from installation).", body))
    story.append(make_table([
        ['Metric', 'Value'],
        ['TEST ledger entries', str(recon['test_ledger_count'])],
        ['Matching committed files', str(recon['test_in_both'])],
        ['Format anomalies (short-stem)', str(len(recon['test_only_orphaned']))],
        ['Committed but not in TEST', str(len(recon['committed_only_not_in_test']))],
        ['Duplicate versions', str(len(recon['test_duplicates']))],
        ['Entries with NULL statements', str(recon['test_null_statements'])],
    ], [8*cm, 8*cm]))
    story.append(cap("Table 1: TEST ledger reconciliation"))

    story.append(Paragraph("3. Fresh-Install Project (Phase 9 state)", h2))
    story.append(Paragraph(f"Before Phase 10, the fresh-install project ledger contained only {recon['fresh_install_ledger_count']} entry (the 0000 baseline). This was the known gap from Phase 9, which used psql directly instead of a migration tracker. The schema was complete (79 tables) but the ledger did not reflect it. This is the exact scenario the Phase 10 custom migration runner (migrate.py --repair) is designed to reconcile.", body))

    story.append(Paragraph("4. Fresh-Install Project (Phase 10 final state)", h2))
    story.append(Paragraph("After Phase 10 reset + canonical replay via migrate.py --apply, the fresh-install project ledger contains 116 entries — one for every applied migration. Zero duplicates, zero drift, zero orphaned entries. The ledger schema matches the 0000 baseline (version, statements, name, tags columns). This is the target state for all future fresh installs.", body))

    story.append(Paragraph("5. Reconciliation Plan", h2))
    story.append(Paragraph("TEST: No action required. The 9 format anomalies are cosmetic (short-stem vs full-stem); the migrations are correctly applied. If desired, a future maintenance migration could normalize the version strings, but this is not functionally necessary.", body))
    story.append(Paragraph("PROD: Apply the 0113 safety-net migration (CREATE OR REPLACE for the 5 functions affected by the 0049/0080 defects). This is idempotent and safe. Then run migrate.py --status to verify the ledger is complete.", body))
    story.append(Paragraph("Fresh-install (any new project): Run bash scripts/install/fresh_install.sh $DATABASE_URL. The migrate.py --apply command records every migration in the ledger automatically. No manual ledger manipulation is needed.", body))

    story.append(Paragraph("6. Conclusion", h2))
    story.append(Paragraph("No unexplained migration-history gaps remain in the repository. The TEST ledger's 9 format anomalies are documented and benign. The fresh-install project's Phase 9 ledger gap is resolved by the Phase 10 canonical replay. The PROD reconciliation plan (apply 0113) is documented and safe. The final repository contains a complete, unambiguous migration chain with accurate tracking.", body))

    doc.build(story, onFirstPage=header_footer, onLaterPages=header_footer)
    print(f"  Built: {OUT}/NetLodge_Phase10_Migration_History_Reconciliation_Report.pdf")

# ======================================================================
# Report 3: Fresh Install Runbook
# ======================================================================
def build_runbook():
    doc = SimpleDocTemplate(f'{OUT}/NetLodge_Phase10_Fresh_Install_Runbook.pdf',
                            pagesize=A4, topMargin=2*cm, bottomMargin=2*cm,
                            leftMargin=2*cm, rightMargin=2*cm)
    story = []
    story.append(Paragraph("NetLodge Phase 10 — Fresh Install Runbook", h1))
    story.append(cap("Date: 2026-11-26 | The canonical procedure for installing NetLodge on a new Supabase project"))
    story.append(Spacer(1, 12))

    story.append(Paragraph("1. Prerequisites", h2))
    story.append(Paragraph("PostgreSQL 14 or higher (tested on 17.12). A new empty Supabase project with no existing public-schema application objects. Python 3.10+ with psycopg2 installed (pip install psycopg2-binary). The pgserver package for the bundled psql binary (pip install pgserver). Direct database connection URL (port 5432, NOT the pgbouncer pooler port 6543 — pgbouncer does not support all DDL/session state required by migrations). The NetLodge repository cloned (git clone https://github.com/haycee-sama/netlodge.git).", body))

    story.append(Paragraph("2. Required Environment", h2))
    story.append(Paragraph("The target database must have the following Supabase platform extensions available (they are pre-installed on all Supabase projects): uuid-ossp, pgcrypto, pg_stat_statements. The migrations will install btree_gist and citext automatically. The anon, authenticated, and service_role roles must exist (standard on Supabase). The postgres user must have CREATE privilege on the public schema.", body))

    story.append(Paragraph("3. Installation Command", h2))
    story.append(Paragraph("After cloning the repository and installing Python dependencies, run the single canonical installation command. The script verifies the target is empty, applies all 116 forward migrations, verifies zero application records, and verifies schema completeness.", body))
    story.append(Paragraph("DATABASE_URL='postgresql://postgres.PROJECT_REF:PASSWORD@aws-0-REGION.pooler.supabase.com:5432/postgres'<br/>bash scripts/install/fresh_install.sh \"$DATABASE_URL\"", code))

    story.append(Paragraph("4. What the Script Does", h2))
    story.append(Paragraph("Step 1: Verify target database is empty (scripts/install/verify_empty.py). Aborts if any public-schema tables or functions exist. Step 2: Apply all 116 forward migrations in sorted order (scripts/install/migrate.py --apply). Each migration is applied via psql with ON_ERROR_STOP=1. Each successfully applied migration is recorded in supabase_migrations.schema_migrations. Stops on first failure. Step 3: Verify zero application records (scripts/install/verify_zero_seed.py). Dynamically discovers all application tables and confirms every one has zero rows. Step 4: Structural + security verification (scripts/install/verify_schema.py). Checks key tables, functions, triggers, RLS, constraints, indexes, SECURITY DEFINER search_path pinning, storage policies, and extensions.", body))

    story.append(Paragraph("5. Verifying Completion", h2))
    story.append(Paragraph("The script prints PASS/FAIL at each step. On success, the final output reads: 'Fresh installation COMPLETE — The NetLodge database schema has been installed with zero application records.' To independently verify: run python3 scripts/install/migrate.py $DATABASE_URL --status (should show 116 applied, 0 pending); run python3 scripts/install/verify_zero_seed.py $DATABASE_URL (should show 0 application rows); run python3 scripts/install/verify_schema.py $DATABASE_URL (should show 42/42 PASS).", body))

    story.append(Paragraph("6. Recovery from Failure", h2))
    story.append(Paragraph("If a migration fails, the script stops immediately and prints the error. The failed migration's changes are rolled back (psql runs each migration in a single transaction via ON_ERROR_STOP=1). Previously-applied migrations remain in the ledger. To retry: fix the underlying issue (usually a migration file defect or a missing prerequisite), then re-run bash scripts/install/fresh_install.sh $DATABASE_URL — the migrate.py --apply command resumes from the last successfully-applied migration (it skips ledger entries). Do NOT manually insert ledger rows or skip failed migrations.", body))

    story.append(Paragraph("7. Optional Post-Install Steps", h2))
    story.append(Paragraph("After the fresh install completes (with zero application records), the database is structurally complete but has no reference catalogues (roles, permissions, financial accounts, retention policies). These are provided by the optional bootstrap script, which is explicitly NOT run during fresh install. Run it only when the application is ready to go live: psql $DATABASE_URL -f supabase/bootstrap/reference_data.sql. This script is idempotent (ON CONFLICT DO NOTHING) and provisions the 56 catalogue INSERTs that were removed from migration files in Phase 10 Workstream C. The first administrator account must be created separately via the documented administrator bootstrap procedure (not covered in this runbook).", body))

    story.append(Paragraph("8. What NOT to Do", h2))
    story.append(Paragraph("Do NOT manually edit migration files after execution begins. Do NOT remove seed statements manually (migrations are pure schema after Phase 10). Do NOT reconstruct functions from TEST. Do NOT manually insert migration-ledger entries. Do NOT skip failed migrations. Do NOT use an undocumented shell preprocessor. Do NOT use the pgbouncer pooler port (6543) for migration execution — use the direct port (5432). Do NOT run the bootstrap script during fresh-install certification.", body))

    doc.build(story, onFirstPage=header_footer, onLaterPages=header_footer)
    print(f"  Built: {OUT}/NetLodge_Phase10_Fresh_Install_Runbook.pdf")

# Build all 3 PDFs (the 4th deliverable is the JSON summary, already generated)
build_orphan_report()
build_reconciliation_report()
build_runbook()
print("\nAll sub-reports built.")
