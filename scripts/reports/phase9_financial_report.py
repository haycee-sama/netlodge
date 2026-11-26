# NetLodge Phase 9 - Financial Ledger Integrity Report (PDF via reportlab)
# Run: cd /home/z/my-project/netlodge && python3 scripts/reports/phase9_financial_report.py
import os, sys
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import cm, mm
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.colors import HexColor, white, black
from reportlab.lib.enums import TA_JUSTIFY, TA_CENTER, TA_LEFT
from reportlab.platypus import (SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle,
                                 PageBreak, Frame, PageTemplate, BaseDocTemplate)
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

# Fonts
pdfmetrics.registerFont(TTFont('NotoSerif', '/usr/share/fonts/truetype/noto-serif-sc/NotoSerifSC-Regular.ttf'))
pdfmetrics.registerFont(TTFont('NotoSans', '/usr/share/fonts/truetype/chinese/NotoSansSC-Regular.ttf'))
pdfmetrics.registerFont(TTFont('NotoSansBold', '/usr/share/fonts/truetype/chinese/NotoSansSC-Bold.ttf'))

PRIMARY = HexColor('#101820')
ACCENT = HexColor('#1A5276')
BODY = HexColor('#000000')
SECONDARY = HexColor('#506070')
SURFACE = HexColor('#F2F4F6')

styles = getSampleStyleSheet()
h1 = ParagraphStyle('h1', parent=styles['Heading1'], fontName='NotoSansBold', fontSize=16, textColor=PRIMARY, spaceBefore=18, spaceAfter=8, leading=22)
h2 = ParagraphStyle('h2', parent=styles['Heading2'], fontName='NotoSansBold', fontSize=14, textColor=PRIMARY, spaceBefore=14, spaceAfter=6, leading=19)
body = ParagraphStyle('body', parent=styles['BodyText'], fontName='NotoSerif', fontSize=11, textColor=BODY, alignment=TA_JUSTIFY, firstLineIndent=18, leading=16, spaceAfter=4)
cap = ParagraphStyle('cap', parent=styles['BodyText'], fontName='NotoSerif', fontSize=9, textColor=SECONDARY, alignment=TA_CENTER, spaceBefore=4, spaceAfter=8, leading=12)

def make_table(headers, rows, col_widths):
    data = [headers] + rows
    t = Table(data, colWidths=[w*cm for w in col_widths], repeatRows=1)
    t.setStyle(TableStyle([
        ('BACKGROUND',(0,0),(-1,0),ACCENT),('TEXTCOLOR',(0,0),(-1,0),white),
        ('FONTNAME',(0,0),(-1,0),'NotoSansBold'),('FONTSIZE',(0,0),(-1,0),9),
        ('FONTNAME',(0,1),(-1,-1),'NotoSerif'),('FONTSIZE',(0,1),(-1,-1),9),
        ('ROWBACKGROUNDS',(0,1),(-1,-1),[white,SURFACE]),
        ('GRID',(0,0),(-1,-1),0.5,HexColor('#8090A0')),
        ('VALIGN',(0,0),(-1,-1),'TOP'),('TOPPADDING',(0,0),(-1,-1),4),('BOTTOMPADDING',(0,0),(-1,-1),4),
        ('LEFTPADDING',(0,0),(-1,-1),5),('RIGHTPADDING',(0,0),(-1,-1),5),
    ]))
    return t

def header_footer(canvas, doc):
    canvas.saveState()
    canvas.setFont('NotoSans', 8)
    canvas.setFillColor(SECONDARY)
    canvas.drawRightString(A4[0]-2*cm, A4[1]-1.2*cm, "NetLodge Phase 9 — Financial Ledger Integrity Report")
    canvas.drawCentredString(A4[0]/2, 1.2*cm, str(doc.page))
    canvas.restoreState()

def build_cover(canvas, doc):
    canvas.saveState()
    canvas.setFillColor(PRIMARY)
    canvas.rect(0, A4[1]-6*cm, A4[0], 6*cm, fill=1, stroke=0)
    canvas.setFillColor(white)
    canvas.setFont('NotoSansBold', 11)
    canvas.drawString(2.5*cm, A4[1]-2.2*cm, "F I N A N C I A L   L E D G E R   I N T E G R I T Y")
    canvas.setFont('NotoSansBold', 26)
    canvas.drawString(2.5*cm, A4[1]-4*cm, "NetLodge Phase 9")
    canvas.setFont('NotoSansBold', 18)
    canvas.drawString(2.5*cm, A4[1]-5.2*cm, "Financial Ledger Integrity Report")
    canvas.setFillColor(BODY)
    canvas.setFont('NotoSerif', 10)
    y = A4[1]-8*cm
    for line in ["Repository: github.com/haycee-sama/netlodge","Branch: main","Commit: fc9a1fa",
                 "Environment: TEST (mmepornkpjfuvsmbzrlg)","Date: 2026-11-26",
                 "Classification: Internal — Database Financial Integrity"]:
        canvas.drawString(2.5*cm, y, line); y -= 0.6*cm
    canvas.setStrokeColor(ACCENT); canvas.setLineWidth(1)
    canvas.line(2.5*cm, 2.5*cm, A4[0]-2.5*cm, 2.5*cm)
    canvas.setFont('NotoSans', 8); canvas.setFillColor(SECONDARY)
    canvas.drawString(2.5*cm, 2*cm, "NetLodge Database Engineering")
    canvas.drawRightString(A4[0]-2.5*cm, 2*cm, "Phase 9 of 9")
    canvas.restoreState()

doc = BaseDocTemplate("/home/z/my-project/download/NetLodge_Phase9_Financial_Ledger_Integrity_Report.pdf",
    pagesize=A4, leftMargin=2.2*cm, rightMargin=2*cm, topMargin=2*cm, bottomMargin=2*cm)
frame = Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height, id='normal')
doc.addPageTemplates([
    PageTemplate(id='cover', frames=[Frame(0,0,A4[0],A4[1],id='cover')], onPage=build_cover),
    PageTemplate(id='body', frames=[frame], onPage=header_footer),
])

story = [PageBreak()]
# Switch to body template
from reportlab.platypus import NextPageTemplate
story.insert(0, NextPageTemplate('cover'))
story.append(NextPageTemplate('body'))
story.append(PageBreak())

story.append(Paragraph("1. Executive Summary", h1))
story.append(Paragraph("This report documents the investigation, root-cause analysis, and remediation of finding F-007 — two unbalanced financial ledger transactions associated with booking f5317136. The finding was identified during Phase 7 restore-readiness checking and resolved in Phase 9 Workstream A. The remediation used compensating entries (no deletion, no silent modification of historical records), and the root cause was traced to a pre-atomic-check version of the allocation logic. The current allocate_booking_finances function prevents recurrence through an atomic balance check. Eight regression tests verify the remediation, and full-ledger reconciliation confirms zero unbalanced transactions.", body))

story.append(Paragraph("2. Investigation", h1))
story.append(Paragraph("2.1 Affected booking", h2))
story.append(Paragraph("Booking f5317136-454b-4b98-8a83-9944256f81bd has status checked_out and was created on 2026-11-12 at 19:44:56 UTC. The complete ledger history for this booking contains exactly two entries, both created at 19:48:04 — approximately four minutes after the booking itself. The two entries are in separate transactions with different transaction IDs, and neither has a matching debit.", body))
story.append(make_table(
    ["Transaction ID","Entry type","Account","Debit (kobo)","Credit (kobo)","Description"],
    [
        ["828fc5a4...","landlord_payable","3000","0","25,000,000","Rent payable to landlord"],
        ["65b402e2...","legal_fee_allocation","3100","0","1,250,000","Legal fee payable to landlord"],
    ],
    [3.2,3.5,1.5,2.2,2.5,4.5]
))
story.append(Paragraph("Table 1: The two orphan ledger entries for booking f5317136", cap))

story.append(Paragraph("2.2 Per-transaction balance", h2))
story.append(Paragraph("Each orphan transaction contains a single credit with no debit, producing an imbalance equal to the credit amount. Transaction 828fc5a4 has an imbalance of -25,000,000 kobo (credits exceed debits), and transaction 65b402e2 has an imbalance of -1,250,000 kobo. Both violate the double-entry invariant that sum(debit) must equal sum(credit) per transaction.", body))

story.append(Paragraph("2.3 Missing prerequisites", h2))
story.append(Paragraph("The booking has no booking_cost_breakdowns row (no cost snapshot) and no payment_attempts row with status success (no successful payment). The current allocate_booking_finances function requires both before proceeding: it raises 'Cost snapshot not found' if the snapshot is absent, and 'No successful payment found' if no success payment exists. The function would therefore refuse to run on this booking, proving it cannot reproduce the partial write. Additionally, no booking_financial_allocations row references either orphan transaction — the allocation never completed.", body))

story.append(Paragraph("3. Root Cause", h1))
story.append(Paragraph("The orphan entries were written by an earlier, buggy version of the allocation logic that predates the current allocate_booking_finances implementation. The current function generates a single transaction ID at the start (v_transaction_id uuid := gen_random_uuid()), writes all debit and credit entries under that ID within one transaction, and verifies the balance before commit. The balance check is: select count(*) into v_overlap_count from (select sum(debit_kobo) d, sum(credit_kobo) c from public.financial_ledger_entries where transaction_id = v_transaction_id) s where s.d <> s.c; if v_overlap_count > 0 then raise exception 'Ledger imbalance'. Any partial write that leaves the transaction unbalanced triggers this exception and rolls back the entire transaction, so the current function cannot produce an unbalanced state.", body))
story.append(Paragraph("The orphan entries have different transaction IDs, which means they were not written by a single atomic allocation call. They were likely produced by an older code path that inserted individual credit entries without a corresponding debit and without a balance check. The exact historical code path is not recoverable (it has since been replaced), but the structural evidence — separate transactions, credit-only entries, no allocation row, no cost snapshot, no success payment — is consistent with a partial allocation that was interrupted or incorrectly structured before the atomic-check version was deployed.", body))

story.append(Paragraph("4. Remediation", h1))
story.append(Paragraph("Migration 0111 appended two compensating debit entries — one per orphan transaction — to the existing adjustment account 9000 (Adjustment Account, equity). Each compensating entry is a debit-only row that brings its transaction into balance. The original orphan entries (the landlord_payable and legal_fee_allocation credits) were preserved untouched: no deletion, no update (the ledger_no_update trigger would block updates regardless). A new entry_type 'correction' was added to the ledger_entry_type enum to classify the compensating entries. An audit_logs row (action 'finance.f007_corrected') records the correction with full traceability, including the finding ID, action taken, and the idempotency keys of the compensating entries.", body))
story.append(make_table(
    ["Transaction","Compensating entry","Debit (kobo)","Account","Result"],
    [
        ["828fc5a4","f007-corr-828fc5a4","25,000,000","9000","Balanced (25M D = 25M C)"],
        ["65b402e2","f007-corr-65b402e2","1,250,000","9000","Balanced (1.25M D = 1.25M C)"],
    ],
    [3,4,2.5,1.5,5.5]
))
story.append(Paragraph("Table 2: Compensating entries appended by migration 0111", cap))

story.append(Paragraph("5. Recurrence Prevention", h1))
story.append(Paragraph("The issue cannot recur under the current allocate_booking_finances implementation for three reasons. First, the function writes all entries under a single transaction ID, so a partial write would leave that transaction unbalanced and trigger the balance-check exception. Second, the balance check runs before commit and raises 'Ledger imbalance' if sum(debit) does not equal sum(credit), rolling back the entire transaction. Third, the booking_financial_allocations idempotency guard (unique constraint on booking_id) prevents duplicate allocations: if an allocation row already exists for a booking, the function returns early without writing new entries, so a retry cannot produce a second set of ledger entries.", body))

story.append(Paragraph("6. Regression Tests", h1))
story.append(Paragraph("Eight regression tests verify the remediation. All eight pass.", body))
story.append(make_table(
    ["Test","Description","Result"],
    [
        ["F007-1","Full-ledger reconciliation: zero unbalanced transactions","PASS"],
        ["F007-2","Both F-007 transactions balance after compensating entries","PASS"],
        ["F007-3","Original orphan entries preserved (not deleted/modified)","PASS"],
        ["F007-4","Compensating correction entries present (acct 9000, type correction)","PASS"],
        ["F007-5","Unbalanced partial write detected by v_unbalanced_journals","PASS"],
        ["F007-6","allocate_booking_finances refuses affected booking (precondition error)","PASS"],
        ["F007-7a","Ledger UPDATE blocked (ledger_no_update trigger)","PASS"],
        ["F007-7b","Ledger DELETE blocked (ledger_no_delete trigger)","PASS"],
    ],
    [2,10,3]
))
story.append(Paragraph("Table 3: F-007 regression test results (8/8 PASS)", cap))

story.append(Paragraph("7. Full-Ledger Reconciliation", h1))
story.append(Paragraph("After remediation, the entire financial ledger contains four entries across two transactions, both balanced. The v_unbalanced_journals view returns zero rows. No other booking has ledger entries (the two transactions are the complete ledger). The reconciliation confirms that no unexplained financial ledger imbalance remains.", body))

story.append(Paragraph("8. Conclusion", h1))
story.append(Paragraph("Finding F-007 is closed. The root cause is documented (pre-atomic-check allocation logic), the remediation is verified (compensating entries balance both transactions, original entries preserved), recurrence is prevented (atomic balance check + idempotency guard), and the full regression suite passes. The financial ledger is balanced and immutable."))

doc.build(story)
print("Wrote /home/z/my-project/download/NetLodge_Phase9_Financial_Ledger_Integrity_Report.pdf")
