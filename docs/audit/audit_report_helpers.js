// NetLodge Security & Financial Integrity Audit Report
// Generates a formal .docx audit report using the docx skill design system.
// Cover: R1 (Pure Paragraph Left) + DS-1 (Deep Sea) palette.
// Structure: Cover → TOC (Roman) → Body (Arabic from 1).

const {
  Document, Packer, Paragraph, TextRun, Header, Footer, Table, TableRow, TableCell,
  AlignmentType, HeadingLevel, PageNumber, PageBreak, SectionType, NumberFormat,
  TableOfContents, BorderStyle, WidthType, ShadingType, TableLayoutType,
} = require("docx");
const fs = require("fs");

// ─────────────────────────────────────────────────────────────────────────────
// Palette (DS-1 Deep Sea for cover; formal black-on-white for body)
// ─────────────────────────────────────────────────────────────────────────────
const COVER = {
  bg: "0B1C2C", primary: "FFFFFF", accent: "529286",
  titleColor: "FFFFFF", subtitleColor: "B0B8C0", metaColor: "90989F", footerColor: "687078",
};
const BODY = {
  primary: "101820",   // headings
  body: "000000",      // pure black per Profile A formal
  secondary: "506070", // captions
  accent: "2E5F54",    // darkened table accent for white pages
  surface: "E8ECEB",   // zebra stripe
  headerBg: "2E5F54", headerText: "FFFFFF", innerLine: "BECFCC",
};

// ─────────────────────────────────────────────────────────────────────────────
// Cover layout helpers (from design-system.md)
// ─────────────────────────────────────────────────────────────────────────────
const NB = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const noBorders = { top: NB, bottom: NB, left: NB, right: NB };
const allNoBorders = { top: NB, bottom: NB, left: NB, right: NB, insideHorizontal: NB, insideVertical: NB };

function splitTitleLines(title, charsPerLine) {
  if (title.length <= charsPerLine) return [title];
  const breakAfter = new Set([..."，。、；：！？", ..."的与和及之在于为", ..."-_—–·/", ..." \t"]);
  const lines = [];
  let remaining = title;
  while (remaining.length > charsPerLine) {
    let breakAt = -1;
    for (let i = charsPerLine; i >= Math.floor(charsPerLine * 0.6); i--) {
      if (i < remaining.length && breakAfter.has(remaining[i - 1])) { breakAt = i; break; }
    }
    if (breakAt === -1) {
      const limit = Math.min(remaining.length, Math.ceil(charsPerLine * 1.3));
      for (let i = charsPerLine + 1; i < limit; i++) {
        if (breakAfter.has(remaining[i - 1])) { breakAt = i; break; }
      }
    }
    if (breakAt === -1) breakAt = charsPerLine;
    lines.push(remaining.slice(0, breakAt).trim());
    remaining = remaining.slice(breakAt).trim();
  }
  if (remaining) lines.push(remaining);
  if (lines.length > 1 && lines[lines.length - 1].length <= 2) {
    const last = lines.pop();
    lines[lines.length - 1] += last;
  }
  return lines;
}

function calcTitleLayout(title, maxWidthTwips, preferredPt = 36, minPt = 22) {
  // For English text, chars are ~0.55× the width of CJK; approximate char width = pt * 11
  const charWidth = (pt) => pt * 11;
  const charsPerLine = (pt) => Math.floor(maxWidthTwips / charWidth(pt));
  let titlePt = preferredPt;
  let lines;
  while (titlePt >= minPt) {
    const cpl = charsPerLine(titlePt);
    if (cpl < 4) { titlePt -= 2; continue; }
    lines = splitTitleLines(title, cpl);
    if (lines.length <= 3) break;
    titlePt -= 2;
  }
  if (!lines || lines.length > 3) {
    lines = splitTitleLines(title, charsPerLine(minPt));
    titlePt = minPt;
  }
  return { titlePt, titleLines: lines };
}

function calcCoverSpacing(params) {
  const { titleLineCount = 1, titlePt = 36, hasSubtitle = false, hasEnglishLabel = false,
    metaLineCount = 0, fixedHeight = 800, pageHeight = 16838, marginTop = 0, marginBottom = 0 } = params;
  const SAFETY = 1200;
  const usableHeight = pageHeight - marginTop - marginBottom - SAFETY;
  const titleHeight = titleLineCount * (titlePt * 23 + 200);
  const subtitleHeight = hasSubtitle ? (12 * 23 + 600) : 0;
  const englishLabelHeight = hasEnglishLabel ? (9 * 23 + 600) : 0;
  const metaHeight = metaLineCount * (10 * 23 + 100);
  const implicitParaHeight = 3 * 300;
  const contentHeight = titleHeight + subtitleHeight + englishLabelHeight + metaHeight + fixedHeight + implicitParaHeight;
  const remainingSpace = usableHeight - contentHeight;
  const safeRemaining = Math.max(remainingSpace, 400);
  const FOOTER_MIN = 800;
  const rawTop = Math.floor(safeRemaining * 0.45);
  const rawBottom = Math.floor(safeRemaining * 0.45);
  const bottomSpacing = Math.max(rawBottom, FOOTER_MIN);
  const topSpacing = Math.max(rawTop - Math.max(0, FOOTER_MIN - rawBottom), 400);
  const midSpacing = Math.max(safeRemaining - topSpacing - bottomSpacing, 0);
  return { topSpacing, midSpacing, bottomSpacing };
}

// ─────────────────────────────────────────────────────────────────────────────
// Cover (R1)
// ─────────────────────────────────────────────────────────────────────────────
function buildCover() {
  const config = {
    title: "NetLodge Security & Financial Integrity Audit",
    subtitle: "API Programme 1A / 1B / 1C  —  Branch feature/api-programme-1a-1b-1c",
    englishLabel: "SECURITY AUDIT REPORT",
    metaLines: [
      "Prepared for:  NetLodge Engineering",
      "Audited branch:  feature/api-programme-1a-1b-1c  (commit cce7a94)",
      "Audit date:  6 December 2026",
      "Classification:  Confidential — Engineering Internal",
    ],
    footerLeft: "NetLodge Engineering",
    footerRight: "Confidential",
  };
  const padL = 1200, padR = 800;
  const availableWidth = 11906 - padL - padR - 300;
  const { titlePt, titleLines } = calcTitleLayout(config.title, availableWidth, 36, 22);
  const titleSize = titlePt * 2;
  const spacing = calcCoverSpacing({
    titleLineCount: titleLines.length, titlePt,
    hasSubtitle: !!config.subtitle, hasEnglishLabel: !!config.englishLabel,
    metaLineCount: config.metaLines.length, fixedHeight: 400,
  });
  const accentLeft = { style: BorderStyle.SINGLE, size: 8, color: COVER.accent, space: 12 };
  const children = [];
  children.push(new Paragraph({ spacing: { before: spacing.topSpacing } }));
  // English label
  children.push(new Paragraph({
    indent: { left: padL, right: padR }, spacing: { after: 500 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: COVER.accent, space: 8 } },
    children: [new TextRun({ text: config.englishLabel.split("").join("  "),
      size: 18, color: COVER.accent, font: { ascii: "Calibri", eastAsia: "SimHei" }, characterSpacing: 40 })],
  }));
  // Title lines
  for (let i = 0; i < titleLines.length; i++) {
    children.push(new Paragraph({
      indent: { left: padL },
      spacing: { after: i < titleLines.length - 1 ? 100 : 300, line: Math.ceil(titlePt * 23), lineRule: "atLeast" },
      children: [new TextRun({ text: titleLines[i], size: titleSize, bold: true,
        color: COVER.titleColor, font: { eastAsia: "SimHei", ascii: "Arial" } })],
    }));
  }
  // Subtitle
  children.push(new Paragraph({
    indent: { left: padL }, spacing: { after: 800 },
    children: [new TextRun({ text: config.subtitle, size: 22, color: COVER.subtitleColor,
      font: { eastAsia: "Microsoft YaHei", ascii: "Arial" } })],
  }));
  // Meta lines
  for (const line of config.metaLines) {
    children.push(new Paragraph({
      indent: { left: padL + 200 }, spacing: { after: 80 },
      border: { left: accentLeft },
      children: [new TextRun({ text: line, size: 22, color: COVER.metaColor,
        font: { eastAsia: "Microsoft YaHei", ascii: "Arial" } })],
    }));
  }
  children.push(new Paragraph({ spacing: { before: spacing.bottomSpacing } }));
  // Footer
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

// ─────────────────────────────────────────────────────────────────────────────
// Body element helpers
// ─────────────────────────────────────────────────────────────────────────────
function h1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 360, after: 160 },
    children: [new TextRun({ text, bold: true, size: 32, color: BODY.primary,
      font: { ascii: "Times New Roman", eastAsia: "SimHei" } })],
  });
}
function h2(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 280, after: 120 },
    children: [new TextRun({ text, bold: true, size: 28, color: BODY.primary,
      font: { ascii: "Times New Roman", eastAsia: "SimHei" } })],
  });
}
function h3(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_3,
    spacing: { before: 220, after: 100 },
    children: [new TextRun({ text, bold: true, size: 26, color: BODY.primary,
      font: { ascii: "Times New Roman", eastAsia: "SimHei" } })],
  });
}
function p(text, opts = {}) {
  return new Paragraph({
    alignment: AlignmentType.JUSTIFIED,
    indent: opts.noIndent ? undefined : { firstLine: 360 },
    spacing: { line: 312, after: opts.after ?? 80 },
    children: [new TextRun({ text, size: 22, color: BODY.body,
      font: { ascii: "Times New Roman", eastAsia: "SimSun" } })],
  });
}
function pRich(runs, opts = {}) {
  return new Paragraph({
    alignment: AlignmentType.JUSTIFIED,
    indent: opts.noIndent ? undefined : { firstLine: 360 },
    spacing: { line: 312, after: opts.after ?? 80 },
    children: runs,
  });
}
function run(text, opts = {}) {
  return new TextRun({ text, size: 22, color: opts.color || BODY.body, bold: opts.bold || false,
    italics: opts.italics || false,
    font: { ascii: "Times New Roman", eastAsia: "SimSun" } });
}
function mono(text) {
  return new TextRun({ text, size: 20, color: BODY.body,
    font: { ascii: "Consolas", eastAsia: "SimSun" } });
}
function bullet(text) {
  return new Paragraph({
    spacing: { line: 312, after: 60 },
    indent: { left: 540, hanging: 220 },
    children: [
      new TextRun({ text: "•  ", size: 22, color: BODY.body, font: { ascii: "Times New Roman" } }),
      new TextRun({ text, size: 22, color: BODY.body,
        font: { ascii: "Times New Roman", eastAsia: "SimSun" } }),
    ],
  });
}
function caption(text) {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 60, after: 200 },
    children: [new TextRun({ text, size: 19, italics: true, color: BODY.secondary,
      font: { ascii: "Times New Roman", eastAsia: "SimSun" } })],
  });
}
function spacer() {
  return new Paragraph({ spacing: { after: 80 }, children: [] });
}

// Horizontal-only table helper (Profile A formal)
function table(headerCells, dataRows, colWidths) {
  const headerRow = new TableRow({
    tableHeader: true, cantSplit: true,
    children: headerCells.map((text, i) => new TableCell({
      width: { size: colWidths[i], type: WidthType.PERCENTAGE },
      shading: { type: ShadingType.CLEAR, fill: BODY.headerBg },
      margins: { top: 80, bottom: 80, left: 100, right: 100 },
      children: [new Paragraph({
        spacing: { line: 276 },
        children: [new TextRun({ text, bold: true, size: 19, color: BODY.headerText,
          font: { ascii: "Times New Roman", eastAsia: "SimHei" } })],
      })],
    })),
  });
  const rows = dataRows.map((cells, ri) => new TableRow({
    cantSplit: true,
    children: cells.map((cellText, ci) => new TableCell({
      width: { size: colWidths[ci], type: WidthType.PERCENTAGE },
      shading: ri % 2 === 0 ? { type: ShadingType.CLEAR, fill: "FFFFFF" } : { type: ShadingType.CLEAR, fill: BODY.surface },
      margins: { top: 70, bottom: 70, left: 100, right: 100 },
      children: cellText.split("\n").map(line => new Paragraph({
        spacing: { line: 264, after: 20 },
        children: [new TextRun({ text: line, size: 18, color: BODY.body,
          font: { ascii: "Times New Roman", eastAsia: "SimSun" } })],
      })),
    })),
  }));
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    borders: {
      top: { style: BorderStyle.SINGLE, size: 6, color: BODY.accent },
      bottom: { style: BorderStyle.SINGLE, size: 6, color: BODY.accent },
      left: { style: BorderStyle.NONE }, right: { style: BorderStyle.NONE },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 1, color: BODY.innerLine },
      insideVertical: { style: BorderStyle.NONE },
    },
    rows: [headerRow, ...rows],
  });
}

// Severity badge color
function sevColor(sev) {
  return { Critical: "B91C1C", High: "C2410C", Medium: "B45309", Low: "0369A1", Informational: "6B7280" }[sev] || BODY.body;
}

// ─────────────────────────────────────────────────────────────────────────────
// Footer helpers
// ─────────────────────────────────────────────────────────────────────────────
function pageNumFooter() {
  return new Footer({
    children: [new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, color: "808080",
        font: { ascii: "Times New Roman" } })],
    })],
  });
}
function reportHeader() {
  return new Header({
    children: [new Paragraph({
      alignment: AlignmentType.RIGHT,
      children: [new TextRun({ text: "NetLodge Security & Financial Integrity Audit",
        size: 18, color: "808080", font: { ascii: "Times New Roman" } })],
    })],
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// FRONT MATTER (Abstract + TOC) — Roman numerals
// ─────────────────────────────────────────────────────────────────────────────
function buildFrontMatter() {
  const els = [];
  // Abstract
  els.push(new Paragraph({
    alignment: AlignmentType.CENTER, spacing: { before: 240, after: 200 },
    children: [new TextRun({ text: "Abstract", bold: true, size: 32, color: BODY.primary,
      font: { ascii: "Times New Roman", eastAsia: "SimHei" } })],
  }));
  els.push(p(
    "This report documents a security and financial-integrity audit of the NetLodge accommodation marketplace, performed against the feature/api-programme-1a-1b-1c branch (commit cce7a94) following the merge of the T2 financial lifecycle execution layer, the T3 service_role de-escalation, and the T6 grant and least-privilege hygiene migrations. The audit covered 113 numbered database migrations (0000 through 0131), three core financial remote procedure calls, 195 API routes, eight cron jobs, the Paystack webhook, and the project's configuration and test coverage. Thirty-one discrete findings were identified across four severity bands, ranging from a critical production database credential committed to version history through to low-severity grant-hygiene and type-safety gaps. The headline prior defect — the zero-reconciliation hole in which a verified payment could be confirmed without a ledger allocation — is confirmed closed by migration 0126, and is now backstopped by reconciliation detection views added in 0128. The report concludes with a prioritised remediation roadmap and a task breakdown plan for the next programme phase."
  ));
  els.push(spacer());
  // TOC title (NOT a heading)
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
  // No trailing PageBreak — the next section (NEXT_PAGE) already starts a new page.
  // A PageBreak here would combine with the section break to produce a blank page.
  return els;
}

module.exports = {
  buildCover, buildFrontMatter, h1, h2, h3, p, pRich, run, mono, bullet, caption, spacer,
  table, sevColor, pageNumFooter, reportHeader, BODY, COVER,
  Document, Packer, Paragraph, TextRun, SectionType, NumberFormat, PageBreak,
};
