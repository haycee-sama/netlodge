// Phase 1 Database Audit Report — Generator
// Produces /home/z/my-project/download/NetLodge_Phase1_Database_Audit_Report.docx
//
// Follows docx skill: R1 cover (Pure Paragraph Left), IG-1 palette (Ink Gold — finance/legal)
// Profile A (Formal report), 1.3x line spacing, A4, Times New Roman body (English doc).
//
// 18 sections per the audit spec; every finding includes ID, evidence, risk,
// impact, recommended action, migration-required flag, dependencies, verification.

const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, TableLayoutType,
  Header, Footer, AlignmentType, HeadingLevel, PageNumber, PageBreak,
  WidthType, BorderStyle, ShadingType, SectionType, PageOrientation,
  TableOfContents, StyleLevel, LevelFormat, NumberFormat,
} = require("docx");
const fs = require("fs");
const path = require("path");

// ─────────────────────────────────────────────────────────────────────
// Palette — IG-1 Ink Gold (finance/legal/audit)
// ─────────────────────────────────────────────────────────────────────
const P = {
  bg: "1A1A1A",
  primary: "FFFFFF",
  accent: "C9A84C",
  cover: { titleColor: "FFFFFF", subtitleColor: "B0B8C0", metaColor: "90989F", footerColor: "687078" },
  table: { headerBg: "C9A84C", headerText: "1A1A1A", accentLine: "C9A84C", innerLine: "DDD5C0", surface: "F5F2E8" },
  body: "1A1A1A",
  secondary: "606060",
  caption: "707070",
  white: "FFFFFF",
  lightGray: "F5F5F5",
  risk: { critical: "B91C1C", high: "C2410C", medium: "B45309", low: "166534" },
};

const NB = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const noBorders = { top: NB, bottom: NB, left: NB, right: NB };
const allNoBorders = { top: NB, bottom: NB, left: NB, right: NB,
                       insideHorizontal: NB, insideVertical: NB };

// ─────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────
const FONT = { ascii: "Times New Roman", eastAsia: "Times New Roman" };
const HEAD_FONT = { ascii: "Times New Roman", eastAsia: "Times New Roman" };

function body(text, opts = {}) {
  return new Paragraph({
    alignment: opts.align || AlignmentType.JUSTIFIED,
    indent: opts.indent === false ? undefined : { firstLine: 480 },
    spacing: { line: 312, before: opts.before || 0, after: opts.after || 80 },
    children: [new TextRun({ text, size: 22, color: P.body, font: FONT, ...opts.run })],
  });
}

function bodyRuns(runs, opts = {}) {
  return new Paragraph({
    alignment: opts.align || AlignmentType.JUSTIFIED,
    indent: opts.indent === false ? undefined : { firstLine: 480 },
    spacing: { line: 312, before: opts.before || 0, after: opts.after || 80 },
    children: runs.map(r => new TextRun({ size: 22, color: P.body, font: FONT, ...r })),
  });
}

function h1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    pageBreakBefore: true,
    spacing: { before: 360, after: 180, line: 312 },
    children: [new TextRun({ text, bold: true, size: 32, color: P.body, font: HEAD_FONT })],
  });
}

function h2(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 280, after: 140, line: 312 },
    children: [new TextRun({ text, bold: true, size: 28, color: P.body, font: HEAD_FONT })],
  });
}

function h3(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_3,
    spacing: { before: 220, after: 100, line: 312 },
    children: [new TextRun({ text, bold: true, size: 24, color: P.body, font: HEAD_FONT })],
  });
}

function caption(text) {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 60, after: 200, line: 280 },
    children: [new TextRun({ text, italics: true, size: 18, color: P.caption, font: FONT })],
  });
}

function bullet(text, level = 0) {
  return new Paragraph({
    indent: { left: 360 + level * 360, hanging: 220 },
    spacing: { line: 312, after: 60 },
    children: [
      new TextRun({ text: "• ", size: 22, color: P.body, font: FONT }),
      new TextRun({ text, size: 22, color: P.body, font: FONT }),
    ],
  });
}

// Horizontal-only data table (default per skill)
function dataTable(headers, rows, opts = {}) {
  const colWidths = opts.colWidths || headers.map(() => Math.floor(100 / headers.length));
  const headerCells = headers.map((h, i) => new TableCell({
    width: { size: colWidths[i], type: WidthType.PERCENTAGE },
    shading: { type: ShadingType.CLEAR, fill: P.table.headerBg },
    borders: { top: { style: BorderStyle.SINGLE, size: 4, color: P.body },
               bottom: { style: BorderStyle.SINGLE, size: 4, color: P.body },
               left: NB, right: NB },
    margins: { top: 80, bottom: 80, left: 100, right: 100 },
    children: [new Paragraph({ spacing: { line: 280 },
      children: [new TextRun({ text: String(h), bold: true, size: 18,
        color: P.table.headerText, font: HEAD_FONT })] })],
  }));
  const dataRows = rows.map((row, idx) => new TableRow({
    cantSplit: true,
    children: row.map((cell, i) => {
      const cellText = cell === null || cell === undefined ? "" : String(cell);
      const lines = cellText.split("\n");
      return new TableCell({
        width: { size: colWidths[i], type: WidthType.PERCENTAGE },
        shading: { type: ShadingType.CLEAR, fill: idx % 2 === 0 ? P.white : P.table.surface },
        borders: { top: NB, bottom: { style: BorderStyle.SINGLE, size: 1, color: P.table.innerLine },
                   left: NB, right: NB },
        margins: { top: 60, bottom: 60, left: 100, right: 100 },
        children: lines.map((ln, li) => new Paragraph({
          spacing: { line: 260, after: li === lines.length - 1 ? 0 : 40 },
          children: [new TextRun({ text: ln, size: 17, color: P.body, font: FONT })],
        })),
      });
    }),
  }));
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    borders: { top: { style: BorderStyle.SINGLE, size: 4, color: P.body },
               bottom: { style: BorderStyle.SINGLE, size: 4, color: P.body },
               left: NB, right: NB,
               insideHorizontal: { style: BorderStyle.SINGLE, size: 1, color: P.table.innerLine },
               insideVertical: NB },
    rows: [new TableRow({ tableHeader: true, cantSplit: true, children: headerCells }), ...dataRows],
  });
}

function riskBadge(level) {
  const colors = { CRITICAL: P.risk.critical, HIGH: P.risk.high, MEDIUM: P.risk.medium, LOW: P.risk.low };
  return new TextRun({ text: ` [${level}] `, bold: true, color: colors[level] || P.body, font: FONT, size: 22 });
}

// ─────────────────────────────────────────────────────────────────────
// COVER (R1)
// ─────────────────────────────────────────────────────────────────────
function buildCover() {
  const config = {
    title: "NetLodge Database Audit — Phase 1",
    subtitle: "Existing Database Discovery, Security Inspection & Baseline Report",
    englishLabel: "DATABASE AUDIT",
    metaLines: [
      "Role: Chief Database Architect, Senior PostgreSQL Engineer",
      "Environment: TEST (project ref mmepornkpjfuvsmbzrlg)",
      "Inspection date: 2026-11-18",
      "PostgreSQL version: 17.11 (Supabase)",
      "Read-only audit — no database modifications",
    ],
    footerLeft: "NetLodge — Confidential",
    footerRight: "Phase 1 of N — 18 November 2026",
  };

  const padL = 1200, padR = 800;
  const availableWidth = 11906 - padL - padR - 300;
  // title fits one line — use 32pt
  const titlePt = 32;
  const titleLines = [config.title];

  const accentLeft = { style: BorderStyle.SINGLE, size: 8, color: P.accent, space: 12 };
  const children = [];

  children.push(new Paragraph({ spacing: { before: 3200 } }));

  // English label with accent underline
  children.push(new Paragraph({
    indent: { left: padL, right: padR }, spacing: { after: 500 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: P.accent, space: 8 } },
    children: [new TextRun({ text: config.englishLabel.split("").join("  "),
      size: 18, color: P.accent, font: HEAD_FONT, characterSpacing: 40 })],
  }));

  // Title
  for (const line of titleLines) {
    children.push(new Paragraph({
      indent: { left: padL },
      spacing: { after: 300, line: Math.ceil(titlePt * 23), lineRule: "atLeast" },
      children: [new TextRun({ text: line, size: titlePt * 2, bold: true,
        color: P.cover.titleColor, font: HEAD_FONT })],
    }));
  }

  // Subtitle
  children.push(new Paragraph({
    indent: { left: padL }, spacing: { after: 800 },
    children: [new TextRun({ text: config.subtitle, size: 24, color: P.cover.subtitleColor, font: HEAD_FONT })],
  }));

  // Meta lines
  for (const line of config.metaLines) {
    children.push(new Paragraph({
      indent: { left: padL + 200 }, spacing: { after: 80 },
      border: { left: accentLeft },
      children: [new TextRun({ text: line, size: 22, color: P.cover.metaColor, font: HEAD_FONT })],
    }));
  }

  children.push(new Paragraph({ spacing: { before: 2400 } }));

  // Footer
  children.push(new Paragraph({
    indent: { left: padL, right: padR },
    border: { top: { style: BorderStyle.SINGLE, size: 2, color: P.accent, space: 8 } },
    spacing: { before: 200 },
    children: [
      new TextRun({ text: config.footerLeft, size: 16, color: P.cover.footerColor, font: HEAD_FONT }),
      new TextRun({ text: "                                        " }),
      new TextRun({ text: config.footerRight, size: 16, color: P.cover.footerColor, font: HEAD_FONT }),
    ],
  }));

  return [new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    borders: allNoBorders,
    rows: [new TableRow({
      height: { value: 16838, rule: "exact" },
      children: [new TableCell({
        shading: { type: ShadingType.CLEAR, fill: P.bg }, borders: noBorders,
        children,
      })],
    })],
  })];
}

// ─────────────────────────────────────────────────────────────────────
// BODY CONTENT — loaded from external data file (audit_content.js)
// ─────────────────────────────────────────────────────────────────────
const content = require("./audit_content.js");

function buildBody() {
  const out = [];
  // Each section is a function returning an array of paragraphs/tables
  for (const section of content.sections) {
    out.push(...section({ h1, h2, h3, body, bodyRuns, bullet, caption, dataTable, riskBadge, P, FONT, HEAD_FONT, AlignmentType }));
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────
// DOCUMENT ASSEMBLY
// ─────────────────────────────────────────────────────────────────────
const doc = new Document({
  creator: "NetLodge Chief Database Architect",
  title: "NetLodge Phase 1 Database Audit Report",
  description: "Read-only Phase 1 audit of the existing NetLodge TEST database",
  styles: {
    default: {
      document: {
        run: { font: FONT, size: 22, color: P.body },
        paragraph: { spacing: { line: 312 } },
      },
      heading1: {
        run: { font: HEAD_FONT, size: 32, bold: true, color: P.body },
        paragraph: { spacing: { before: 360, after: 180, line: 312 } },
      },
      heading2: {
        run: { font: HEAD_FONT, size: 28, bold: true, color: P.body },
        paragraph: { spacing: { before: 280, after: 140, line: 312 } },
      },
      heading3: {
        run: { font: HEAD_FONT, size: 24, bold: true, color: P.body },
        paragraph: { spacing: { before: 220, after: 100, line: 312 } },
      },
    },
  },
  sections: [
    // Cover section
    {
      properties: {
        page: { size: { width: 11906, height: 16838, orientation: PageOrientation.PORTRAIT },
                margin: { top: 0, bottom: 0, left: 0, right: 0 } },
      },
      children: buildCover(),
    },
    // Body section
    {
      properties: {
        type: SectionType.NEXT_PAGE,
        page: { size: { width: 11906, height: 16838, orientation: PageOrientation.PORTRAIT },
                margin: { top: 1440, bottom: 1440, left: 1701, right: 1417 },
                pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL } },
      },
      footers: {
        default: new Footer({
          children: [new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, color: P.secondary, font: FONT })],
          })],
        }),
      },
      headers: {
        default: new Header({
          children: [new Paragraph({
            alignment: AlignmentType.RIGHT,
            border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: P.accent, space: 4 } },
            children: [new TextRun({ text: "NetLodge — Phase 1 Database Audit", size: 16, color: P.secondary, font: FONT })],
          })],
        }),
      },
      children: buildBody(),
    },
  ],
});

Packer.toBuffer(doc).then(buf => {
  const out = "/home/z/my-project/download/NetLodge_Phase1_Database_Audit_Report.docx";
  fs.writeFileSync(out, buf);
  console.log("Wrote", out, "(", buf.length, "bytes )");
}).catch(err => {
  console.error("FAILED:", err);
  process.exit(1);
});
