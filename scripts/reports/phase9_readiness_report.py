# NetLodge Phase 9 - Production Readiness Report (PDF)
import os
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import cm
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.colors import HexColor, white
from reportlab.lib.enums import TA_JUSTIFY, TA_CENTER
from reportlab.platypus import (BaseDocTemplate, Paragraph, Spacer, Table, TableStyle,
                                 PageBreak, Frame, PageTemplate, NextPageTemplate)
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

pdfmetrics.registerFont(TTFont('NotoSerif', '/usr/share/fonts/truetype/noto-serif-sc/NotoSerifSC-Regular.ttf'))
pdfmetrics.registerFont(TTFont('NotoSans', '/usr/share/fonts/truetype/chinese/NotoSansSC-Regular.ttf'))
pdfmetrics.registerFont(TTFont('NotoSansBold', '/usr/share/fonts/truetype/chinese/NotoSansSC-Bold.ttf'))
PRIMARY = HexColor('#101820'); ACCENT = HexColor('#0E6655'); BODY = HexColor('#000000')
SECONDARY = HexColor('#506070'); SURFACE = HexColor('#F2F4F6')
styles = getSampleStyleSheet()
h1 = ParagraphStyle('h1', parent=styles['Heading1'], fontName='NotoSansBold', fontSize=16, textColor=PRIMARY, spaceBefore=18, spaceAfter=8, leading=22)
h2 = ParagraphStyle('h2', parent=styles['Heading2'], fontName='NotoSansBold', fontSize=14, textColor=PRIMARY, spaceBefore=14, spaceAfter=6, leading=19)
body = ParagraphStyle('body', parent=styles['BodyText'], fontName='NotoSerif', fontSize=11, textColor=BODY, alignment=TA_JUSTIFY, firstLineIndent=18, leading=16, spaceAfter=4)
cap = ParagraphStyle('cap', parent=styles['BodyText'], fontName='NotoSerif', fontSize=9, textColor=SECONDARY, alignment=TA_CENTER, spaceBefore=4, spaceAfter=8, leading=12)
def make_table(h,r,cw):
    t=Table([h]+r,colWidths=[w*cm for w in cw],repeatRows=1)
    t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),ACCENT),('TEXTCOLOR',(0,0),(-1,0),white),('FONTNAME',(0,0),(-1,0),'NotoSansBold'),('FONTSIZE',(0,0),(-1,0),9),('FONTNAME',(0,1),(-1,-1),'NotoSerif'),('FONTSIZE',(0,1),(-1,-1),9),('ROWBACKGROUNDS',(0,1),(-1,-1),[white,SURFACE]),('GRID',(0,0),(-1,-1),0.5,HexColor('#8090A0')),('VALIGN',(0,0),(-1,-1),'TOP'),('TOPPADDING',(0,0),(-1,-1),4),('BOTTOMPADDING',(0,0),(-1,-1),4),('LEFTPADDING',(0,0),(-1,-1),5),('RIGHTPADDING',(0,0),(-1,-1),5)]));return t
def hf(c,d):
    c.saveState();c.setFont('NotoSans',8);c.setFillColor(SECONDARY)
    c.drawRightString(A4[0]-2*cm,A4[1]-1.2*cm,"NetLodge Phase 9 - Production Readiness Report")
    c.drawCentredString(A4[0]/2,1.2*cm,str(d.page));c.restoreState()
def cover(c,d):
    c.saveState();c.setFillColor(PRIMARY);c.rect(0,A4[1]-6*cm,A4[0],6*cm,fill=1,stroke=0)
    c.setFillColor(white);c.setFont('NotoSansBold',11)
    c.drawString(2.5*cm,A4[1]-2.2*cm,"P R O D U C T I O N   R E A D I N E S S")
    c.setFont('NotoSansBold',26);c.drawString(2.5*cm,A4[1]-4*cm,"NetLodge Phase 9")
    c.setFont('NotoSansBold',18);c.drawString(2.5*cm,A4[1]-5.2*cm,"Production Readiness Report")
    c.setFillColor(BODY);c.setFont('NotoSerif',10)
    y=A4[1]-8*cm
    for l in ["Repository: github.com/haycee-sama/netlodge","Branch: main","Commit: fc9a1fa","Environment: TEST (mmepornkpjfuvsmbzrlg)","Date: 2026-11-26","Classification: Internal - Production Promotion Preparation"]:
        c.drawString(2.5*cm,y,l);y-=0.6*cm
    c.setStrokeColor(ACCENT);c.setLineWidth(1);c.line(2.5*cm,2.5*cm,A4[0]-2.5*cm,2.5*cm)
    c.setFont('NotoSans',8);c.setFillColor(SECONDARY)
    c.drawString(2.5*cm,2*cm,"NetLodge Database Engineering")
    c.drawRightString(A4[0]-2.5*cm,2*cm,"Phase 9 of 9");c.restoreState()

doc=BaseDocTemplate("/home/z/my-project/download/NetLodge_Phase9_Production_Readiness_Report.pdf",pagesize=A4,leftMargin=2.2*cm,rightMargin=2*cm,topMargin=2*cm,bottomMargin=2*cm)
doc.addPageTemplates([PageTemplate(id='cover',frames=[Frame(0,0,A4[0],A4[1],id='c')],onPage=cover),PageTemplate(id='body',frames=[Frame(doc.leftMargin,doc.bottomMargin,doc.width,doc.height,id='n')],onPage=hf)])
s=[NextPageTemplate('cover'),PageBreak(),NextPageTemplate('body'),PageBreak()]

s.append(Paragraph("1. Executive Summary", h1))
s.append(Paragraph("This report presents the operational governance specification (Workstream E) and the production-promotion plan (Workstream F) for NetLodge. It is a preparation document only; no production migrations, schema changes, data changes, or configuration changes are authorized or executed in this phase. The report proposes recovery objectives (RPO/RTO), a monitoring specification, retention requirements, and a step-by-step production-promotion procedure. All proposed values are recommendations requiring management, legal, or compliance approval before activation. The report identifies the TEST changes that cannot safely be promoted without additional review and the outstanding blocker (full restore test) that must be resolved before production promotion.", body))

# === Workstream E: Operational Governance ===
s.append(Paragraph("2. Recovery Objectives (Workstream E)", h1))
s.append(Paragraph("The recovery objectives below are provisional recommendations based on the Supabase managed-backup model. The actual achievable objectives depend on the Supabase plan tier, backup retention configuration, and restore procedure, all of which must be confirmed before production promotion. These values require management approval.", body))
s.append(make_table(
    ["Objective","Proposed value","Basis","Approval status"],
    [
        ["Recovery Point Objective (RPO)","15 minutes","Supabase PITR with continuous WAL archiving (Pro plan)","Pending management approval"],
        ["Recovery Time Objective (RTO)","1 hour","Project-level restore from Supabase backup","Pending management approval"],
        ["Backup retention","30 days","Supabase Pro plan default; extend per compliance","Pending legal/compliance approval"],
        ["Backup frequency","Continuous (PITR)","WAL archiving + daily full backup","Pending confirmation PITR enabled"],
    ],
    [4,3,5.5,4.5]
))
s.append(Paragraph("Table 1: Proposed recovery objectives (require approval)", cap))
s.append(Paragraph("2.1 Recovery escalation procedure", h2))
s.append(Paragraph("The recovery escalation procedure is: (1) detect incident via monitoring alerts (database availability, connection saturation, or failed health checks); (2) on-call database operator acknowledges within 15 minutes; (3) assess scope (data loss, corruption, availability) and declare incident severity; (4) for severity 1 (data loss or prolonged outage), initiate Supabase project restore from the most recent valid backup via the Supabase dashboard or CLI; (5) verify restored database integrity (schema objects, row counts, financial ledger balance); (6) redirect application traffic to the restored database; (7) conduct post-incident review within 48 hours. The escalation contacts and on-call rotation must be defined by operations management before production launch.", body))

s.append(Paragraph("3. Monitoring Specification (Workstream E)", h1))
s.append(Paragraph("The monitoring specification identifies the metrics available in the Supabase plan, their collection source, and provisional warning and critical thresholds. All thresholds are provisional recommendations requiring operational approval; the TEST database's low volume provides insufficient evidence for production thresholds. The responsible operator column assumes a dedicated database or DevOps operator; NetLodge should confirm ownership.", body))
s.append(make_table(
    ["Metric","Source","Frequency","Warning","Critical"],
    [
        ["Database availability","Supabase dashboard / pg_isready","1 min","<99.9%","<99%"],
        ["DB CPU %","Supabase dashboard","1 min",">70%",">90%"],
        ["DB memory %","Supabase dashboard","1 min",">80%",">95%"],
        ["Connection pool utilization","pg_stat_activity","30 sec",">70%",">90%"],
        ["Active sessions","pg_stat_activity","30 sec",">50",">100"],
        ["Slow queries (>1s)","pg_stat_statements","5 min",">10/min",">50/min"],
        ["Lock waits","pg_stat_activity","30 sec",">5",">20"],
        ["Deadlocks","pg_stat_database","5 min",">0",">3"],
        ["Long-running txns (>5m)","pg_stat_activity","1 min",">0",">3"],
        ["Disk usage %","Supabase dashboard","5 min",">75%",">90%"],
        ["Table bloat (dead tuples)","pg_stat_user_tables","1 hr",">20%",">40%"],
        ["Failed migrations","schema_migrations","on event",">0",">0"],
        ["Backup status","Supabase dashboard","1 hr","missed","2+ missed"],
        ["Booking failures","audit_logs (action)","5 min",">5/min",">20/min"],
        ["Payment reconciliation failures","run_financial_reconciliation","on run",">0",">3"],
        ["Unbalanced financial transactions","v_unbalanced_journals","15 min",">0",">0"],
        ["Privileged administrative actions","audit_logs (severity=warning)","on event","review","review"],
        ["Repeated authorization failures","security_events","5 min",">10/min",">50/min"],
    ],
    [4.5,4,2,2.5,2.5]
))
s.append(Paragraph("Table 2: Provisional monitoring specification (thresholds require operational approval)", cap))

s.append(Paragraph("4. Retention Requirements (Workstream E)", h1))
s.append(Paragraph("The retention framework (migration 0106) established a policy catalogue with eight data categories. No retention period has been approved; every seeded policy has approved_at = NULL, so no records will be archived or deleted until a business or legal owner approves a period. The table below identifies each category, the proposed retention approach, and the approval required. The directive explicitly forbids inventing legal retention periods.", body))
s.append(make_table(
    ["Data category","Proposed approach","Approval required"],
    [
        ["KYC documents","Archive after verification + N years (Nigerian NDPA: per legal counsel)","Legal/compliance"],
        ["Verification records","Retain for account lifetime + dispute window","Operations"],
        ["Security events","Retain 1 year (security investigation)","Security"],
        ["Audit logs","Retain 1-3 years (regulatory + audit)","Compliance"],
        ["Financial records","Retain 7 years (tax/accounting standard)","Finance/legal"],
        ["Booking records","Retain for account lifetime + dispute window","Operations"],
        ["Payment records","Retain 7 years (financial regulation)","Finance/legal"],
        ["Deleted/withdrawn user info","Anonymize after withdrawal + retention period","Legal/compliance (NDPA)"],
    ],
    [4,7,5]
))
s.append(Paragraph("Table 3: Retention requirements (require approval before activation)", cap))
s.append(Paragraph("4.1 Decisions requiring management, legal, or compliance approval", h2))
s.append(Paragraph("The following decisions are flagged for approval and must not be activated without sign-off: (1) the approved RPO and RTO targets for production; (2) the backup retention period (minimum 30 days recommended, longer if required by Nigerian data-protection law or financial regulation); (3) the retention periods for each of the eight data categories above; (4) the monitoring thresholds (provisional values may cause alert fatigue or missed incidents); (5) the on-call rotation and escalation contacts; (6) the production database size tier and Supabase plan; (7) which admin_action_approvals categories require two-person approval in production. These are business and compliance decisions, not database-engineering decisions, and the directive prohibits inventing them.", body))

# === Workstream F: Production Promotion Plan ===
s.append(Paragraph("5. Production-Promotion Plan (Workstream F)", h1))
s.append(Paragraph("This plan is prepared only; it is NOT executed in Phase 9. No production migrations, schema changes, data changes, or configuration changes are authorized. The plan assumes a separately authorized production-promotion phase with a dedicated window, rollback capability, and stakeholder sign-off.", body))
s.append(make_table(
    ["Step","Action","Verification","Rollback"],
    [
        ["1","Production database baseline audit","Record table/function/trigger/index counts + row counts","N/A (read-only)"],
        ["2","TEST-to-PROD schema difference analysis","Compare schemas; confirm PROD has all 0103-0112 migrations","N/A (read-only)"],
        ["3","Migration dependency + ordering review","Confirm 0103-0112 apply cleanly in order","Replay rollbacks in reverse"],
        ["4","Data migration requirements","Identify any data backfill (e.g. F-007 compensating entries)","Restore from pre-migration backup"],
        ["5","Environment-specific configuration","Confirm PROD extensions, RLS, storage buckets, env vars","Revert config"],
        ["6","Function + permission verification","Test approve/reject/assign_role/run_financial_reconciliation","Revoke grants"],
        ["7","RLS + Storage policy verification","Re-run Phase 8 cross-user/cross-landlord tests on PROD","N/A (read-only)"],
        ["8","Financial integrity pre-deployment checks","Run v_unbalanced_journals + reconciliation on PROD","N/A (read-only)"],
        ["9","Booking + payment regression tests","Run concurrent-booking + duplicate-payment tests on PROD","N/A (read-only)"],
        ["10","Backup confirmation before deployment","Confirm PITR enabled + recent successful backup","N/A (verification)"],
        ["11","Apply migrations 0103-0112 to PROD","Apply in order; verify ledger after each","Execute rollbacks in reverse order"],
        ["12","Post-deployment validation","Re-run full 84-test suite against PROD","Restore from pre-deployment backup"],
        ["13","Monitoring + incident response activation","Enable alerts per Table 2; confirm on-call","Disable alerts"],
    ],
    [1,4.5,5.5,4.5]
))
s.append(Paragraph("Table 4: Production-promotion procedure (prepare only, do not execute)", cap))

s.append(Paragraph("6. TEST Changes Requiring Additional Review", h1))
s.append(Paragraph("The following Phase 9 TEST changes cannot safely be promoted to production without additional review. (1) Migration 0111 (F-007 compensating entries): these entries correct a TEST-specific data defect. Production may or may not have the same orphan entries; a production-specific F-007 audit must be run before applying 0111, and the compensating entries must be generated against production's actual orphan transactions (not the TEST transaction IDs). (2) Migration 0112 (F-008 normalization): the UPDATE statements that normalize NULL to not_submitted and verified to approved must be reviewed against production's actual values; if production has different stray values, the normalization may need adjustment. (3) The monitoring thresholds and RPO/RTO values are provisional and unapproved; they must not be activated in production without sign-off.", body))

s.append(Paragraph("7. Rollback Procedures", h1))
s.append(Paragraph("Every Phase 9 migration has a matching rollback SQL file. Migration 0111 rollback removes only the two compensating correction entries (by idempotency key) and the audit_logs row; the original orphan entries are preserved (not deleted). Migration 0112 rollback drops the sync trigger and CHECK constraint, drops the default, and restores the original values (approved to verified, not_submitted to NULL). Rollbacks should be executed in reverse migration order (0112, then 0111) if a full rollback is required. Before executing any rollback in production, a fresh backup must be taken, and the rollback must be tested in a staging environment first. The rollback scripts are idempotent and safe to re-run.", body))

s.append(Paragraph("8. Outstanding Blocker", h1))
s.append(Paragraph("One blocker must be resolved before production promotion: a full live restore test must be performed. The Phase 9 logical restore test verified schema and data recoverability but could not perform a full pg_dump-based restore (no PG 17 pg_dump available). Before production promotion, one of the following must be available and exercised: a pg_dump 17.x binary for a standard dump/restore cycle; the Supabase CLI with a management API token to trigger a project-level backup and restore; or a Supabase project with PITR enabled for a point-in-time restore to a fresh project. The Supabase managed-backup layer (PITR) is the recommended production restore mechanism. See the Backup & Restore Validation Report for full details.", body))

s.append(Paragraph("9. Recommendation", h1))
s.append(Paragraph("NetLodge is ready for a separately authorized production-promotion phase, subject to three conditions. First, the full live restore test blocker must be resolved (a PG 17 pg_dump or Supabase CLI/management API token must be available, and a live restore must be performed and verified). Second, the production-specific F-007 and F-008 audits must be run against the production database before applying migrations 0111 and 0112, and the compensating entries and normalization must be adjusted to production's actual data. Third, the operational governance values (RPO, RTO, monitoring thresholds, retention periods, on-call rotation) must receive management, legal, and compliance approval before activation.", body))
s.append(Paragraph("With those conditions met, the database has no open critical or high findings, all 84 regression tests pass, the financial ledger is balanced and immutable, property verification is constrained and synchronized, and every prior finding is closed with live evidence. The recommendation is to proceed to a separately authorized production-promotion phase using the procedure in Table 4."))

doc.build(s)
print("Wrote /home/z/my-project/download/NetLodge_Phase9_Production_Readiness_Report.pdf")
