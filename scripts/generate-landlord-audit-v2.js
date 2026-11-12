// NetLodge Landlord Frontend UI/UX Audit V2 — rebuild/phase-2-db-reset branch
// Generates: /home/z/my-project/download/netlodge-landlord-frontend-audit.docx

const {
  Document, Packer, Paragraph, TextRun, Header, Footer, Table, TableRow, TableCell,
  AlignmentType, HeadingLevel, PageNumber, PageBreak, BorderStyle, ShadingType,
  WidthType, TableLayoutType, NumberFormat, SectionType, TableOfContents,
} = require("docx");
const fs = require("fs");
const path = require("path");

// =================== Palette ===================
const P = {
  primary:   "0A1628", body: "000000", secondary: "6878A0", accent: "5B8DB8", surface: "F4F8FC",
  coverBg: "0A1628", coverTitle: "FFFFFF", coverSubtitle: "B0C4DE", coverMeta: "8FA8C8",
  coverAccent: "5B8DB8", coverFooter: "6B7F94",
  doneBg: "E8F5E9", doneFg: "1B5E20",
  partialBg: "FFF3E0", partialFg: "BF360C",
  missingBg: "FFEBEE", missingFg: "B71C1C",
};

const NB = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const noBorders = { top: NB, bottom: NB, left: NB, right: NB };
const allNoBorders = { top: NB, bottom: NB, left: NB, right: NB, insideHorizontal: NB, insideVertical: NB };
const thinBorder = { style: BorderStyle.SINGLE, size: 4, color: "C8D2DC" };
const tableBorders = { top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder, insideHorizontal: thinBorder, insideVertical: thinBorder };

function safeText(v, ph) {
  if (v === undefined || v === null || v === "" || String(v) === "NaN" || String(v) === "undefined") return ph || "[Please fill in]";
  return String(v);
}

function h1(text, opts) {
  return new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { before: 400, after: 160, line: 360 }, pageBreakBefore: !!(opts && opts.pageBreakBefore),
    children: [new TextRun({ text: safeText(text), bold: true, size: 32, color: P.primary, font: { ascii: "Calibri", eastAsia: "SimHei" } })] });
}
function h2(text) {
  return new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 320, after: 120, line: 340 },
    children: [new TextRun({ text: safeText(text), bold: true, size: 28, color: P.primary, font: { ascii: "Calibri", eastAsia: "SimHei" } })] });
}
function h3(text) {
  return new Paragraph({ heading: HeadingLevel.HEADING_3, spacing: { before: 240, after: 100, line: 320 },
    children: [new TextRun({ text: safeText(text), bold: true, size: 24, color: P.primary, font: { ascii: "Calibri", eastAsia: "SimHei" } })] });
}
function body(text) {
  return new Paragraph({ alignment: AlignmentType.JUSTIFIED, spacing: { line: 312, after: 120 },
    children: [new TextRun({ text: safeText(text), size: 22, color: P.body, font: { ascii: "Calibri", eastAsia: "SimSun" } })] });
}
function bodyRuns(parts) {
  return new Paragraph({ alignment: AlignmentType.JUSTIFIED, spacing: { line: 312, after: 120 },
    children: parts.map(p => new TextRun({ text: safeText(p.text), size: 22, bold: !!p.bold, italics: !!p.italics, color: p.color || P.body, font: { ascii: "Calibri", eastAsia: "SimSun" } })) });
}
function bullet(text, level) {
  return new Paragraph({ spacing: { line: 300, after: 60 }, indent: { left: 360 + (level || 0) * 360, hanging: 240 },
    children: [new TextRun({ text: "\u2022  ", size: 22, color: P.body }), new TextRun({ text: safeText(text), size: 22, color: P.body, font: { ascii: "Calibri", eastAsia: "SimSun" } })] });
}
function bulletLead(label, text) {
  return new Paragraph({ spacing: { line: 300, after: 60 }, indent: { left: 360, hanging: 240 },
    children: [new TextRun({ text: "\u2022  ", size: 22, color: P.body }), new TextRun({ text: label, size: 22, bold: true, color: P.body }), new TextRun({ text: " " + safeText(text), size: 22, color: P.body, font: { ascii: "Calibri", eastAsia: "SimSun" } })] });
}
function statusRun(status) {
  const s = String(status).toLowerCase();
  let color = P.secondary;
  if (s === "done") color = P.doneFg; else if (s === "partial") color = P.partialFg; else if (s === "missing") color = P.missingFg;
  return new TextRun({ text: status.toUpperCase(), size: 20, bold: true, color, font: { ascii: "Calibri" } });
}

function cell(content, opts) {
  let children;
  if (Array.isArray(content)) {
    children = content.map(c => c instanceof Paragraph ? c : new Paragraph({ spacing: { line: 280, after: 40 }, children: Array.isArray(c) ? c : [c] }));
  } else if (content instanceof Paragraph) {
    children = [content];
  } else {
    children = [new Paragraph({ spacing: { line: 280, after: 0 }, children: [new TextRun({ text: safeText(content), size: opts.size || 20, color: opts.color || P.body, bold: !!opts.bold, font: { ascii: "Calibri", eastAsia: "SimSun" } })] })];
  }
  return new TableCell({ children, shading: opts.fill ? { type: ShadingType.CLEAR, fill: opts.fill, color: "auto" } : undefined, margins: { top: 80, bottom: 80, left: 120, right: 120 }, verticalAlign: "center", width: opts.width ? { size: opts.width, type: WidthType.PERCENTAGE } : undefined });
}
function headerCell(text, width) { return cell(text, { fill: P.accent, color: "FFFFFF", bold: true, size: 20, width }); }
function makeTable(headers, rows, colWidths) {
  const headerRow = new TableRow({ tableHeader: true, cantSplit: true, children: headers.map((h, i) => headerCell(h, colWidths ? colWidths[i] : undefined)) });
  const dataRows = rows.map((row, ri) => {
    const fill = ri % 2 === 1 ? P.surface : undefined;
    return new TableRow({ cantSplit: true, children: row.map((c, i) => {
      if (typeof c === "object" && c !== null && !Array.isArray(c)) return cell(c.text, { fill: c.fill || fill, color: c.color, bold: c.bold, size: c.size, width: colWidths ? colWidths[i] : undefined });
      return cell(c, { fill, width: colWidths ? colWidths[i] : undefined });
    })});
  });
  return new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, layout: TableLayoutType.FIXED, borders: tableBorders, rows: [headerRow, ...dataRows] });
}
function sc(status) {
  const s = String(status).toLowerCase();
  let fill = P.surface, fg = P.secondary;
  if (s === "done") { fill = P.doneBg; fg = P.doneFg; } else if (s === "partial") { fill = P.partialBg; fg = P.partialFg; } else if (s === "missing") { fill = P.missingBg; fg = P.missingFg; }
  return { text: status.toUpperCase(), fill, color: fg, bold: true, size: 18 };
}

// =================== Cover ===================
function buildCover() {
  const padL = 1200, padR = 800;
  const titleLines = ["NetLodge Landlord Frontend", "UI/UX Audit V2"];
  const titlePt = 36, titleSize = titlePt * 2;
  const children = [];
  children.push(new Paragraph({ spacing: { before: 2200 } }));
  children.push(new Paragraph({ indent: { left: padL, right: padR }, spacing: { after: 500 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: P.coverAccent, space: 8 } },
    children: [new TextRun({ text: "T E C H N I C A L   A U D I T   R E P O R T", size: 18, color: P.coverAccent, font: { ascii: "Calibri" }, characterSpacing: 40 })] }));
  for (let i = 0; i < titleLines.length; i++) {
    children.push(new Paragraph({ indent: { left: padL }, spacing: { after: i < titleLines.length - 1 ? 120 : 300, line: Math.ceil(titlePt * 23), lineRule: "atLeast" },
      children: [new TextRun({ text: titleLines[i], size: titleSize, bold: true, color: P.coverTitle, font: { ascii: "Arial" } })] }));
  }
  children.push(new Paragraph({ indent: { left: padL }, spacing: { after: 800 },
    children: [new TextRun({ text: "Findings Against the RBAC Blueprint \u2014 rebuild/phase-2-db-reset Branch", size: 24, color: P.coverSubtitle, font: { ascii: "Arial" } })] }));
  const accentLeft = { style: BorderStyle.SINGLE, size: 8, color: P.coverAccent, space: 12 };
  const metaLines = [
    "Prepared for:  NetLodge Engineering Team",
    "Prepared by:   Z.ai Code Audit",
    "Date:          13 November 2026",
    "Repository:    github.com/haycee-sama/netlodge",
    "Branch:        rebuild/phase-2-db-reset",
    "Audit scope:   Landlord frontend UI/UX only",
    "Reference:     Blueprint Sections 4.A\u20134.H and 17.C",
    "Version:       2.0",
  ];
  for (const line of metaLines) {
    children.push(new Paragraph({ indent: { left: padL + 200 }, spacing: { after: 80 }, border: { left: accentLeft },
      children: [new TextRun({ text: line, size: 22, color: P.coverMeta, font: { ascii: "Arial" } })] }));
  }
  children.push(new Paragraph({ spacing: { before: 1600 } }));
  children.push(new Paragraph({ indent: { left: padL, right: padR }, border: { top: { style: BorderStyle.SINGLE, size: 2, color: P.coverAccent, space: 8 } }, spacing: { before: 200 },
    children: [new TextRun({ text: "Confidential \u2014 Internal Use", size: 16, color: P.coverFooter, font: { ascii: "Arial" } }), new TextRun({ text: "                                                              " }), new TextRun({ text: "Z.ai \u00b7 2026", size: 16, color: P.coverFooter, font: { ascii: "Arial" } })] }));
  return [new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, layout: TableLayoutType.FIXED, borders: allNoBorders,
    rows: [new TableRow({ height: { value: 16838, rule: "exact" }, children: [new TableCell({ shading: { type: ShadingType.CLEAR, fill: P.coverBg, color: "auto" }, borders: noBorders, children })] })] })];
}

// =================== Body content ===================

function execSummary() {
  const out = [];
  out.push(h1("1. Executive Summary"));
  out.push(body("This audit inspects the NetLodge landlord frontend UI/UX on the rebuild/phase-2-db-reset branch against the attached RBAC, Database & API Blueprint (Sections 4.A through 4.H and Section 17.C). This is a substantially different codebase from the main branch previously audited: the rebuild branch has 592 files (vs 197 on main), 67 Supabase migrations, 34 design documents, and real phased implementation work across Phases 2\u20135."));
  out.push(bodyRuns([
    { text: "The headline finding: the landlord surface has transformed from " },
    { text: "0 pages on main", bold: true },
    { text: " to a working " },
    { text: "8-page landlord workspace backed by 33 typed API routes", bold: true },
    { text: " with a real RLS/RPC enforcement layer. The status distribution is now " },
    { text: "1 Done, 8 Partial, 0 Missing", bold: true },
    { text: " \u2014 up from 0 Done / 6 Partial / 3 Missing on main." },
  ]));
  out.push(body("The defining pattern of this branch: the API + database + RPC + RLS layer is genuinely strong, but the React UI frequently only consumes the read endpoints. Pages render lists and stat counts but do not expose create/edit/action flows even when the backing APIs exist. The API layer is approximately 90% complete; the UI layer is approximately 30% complete relative to what the APIs already support. The highest-leverage work is closing that UI gap rather than building more backend."));
  out.push(bodyRuns([
    { text: "Two HIGH-severity bugs were identified: " },
    { text: "D-1", bold: true },
    { text: " \u2014 the agents API uses column `assignment_scope` but the schema defines it as `scope` (both GET and POST are broken at runtime); " },
    { text: "D-2", bold: true },
    { text: " \u2014 the profile page expects {first_name, last_name, email, phone} from the API but the API returns {company_name, verification_status, payouts_enabled} from landlord_profiles, causing blank fields and a 400 on PATCH." },
  ]));
  out.push(body("Eight of eighteen landlord nav items link to non-existent pages (404s). The auth pages now exist (/login, /register with role selection). The RoleShell correctly mounts via the (app) layout. The security architecture is exemplary: maker-checker on payouts enforced at the RPC level, booking state-machine transitions via SECURITY DEFINER RPCs, cross-landlord concealment via 404s, rate limiting on every route, and audit logging on every state change."));
  out.push(body("This report provides a section-by-section breakdown of what exists, what is missing, the defects register, and a prioritized roadmap focused on UI completion and bug fixes rather than backend construction."));
  return out;
}

function scopeMethod() {
  const out = [];
  out.push(h1("2. Audit Scope, Method & Reference", { pageBreakBefore: true }));
  out.push(h2("2.1 Scope"));
  out.push(body("This audit covers the landlord frontend UI/UX only on the rebuild/phase-2-db-reset branch. It does not cover the student frontend, the admin frontend, Supabase RLS policy correctness (beyond what the API code reveals), the Paystack integration testing, or the background worker architecture. Those would require separate audits."));
  out.push(h2("2.2 Reference"));
  out.push(body("The audit is conducted against the attached blueprint document: Section 4 (Landlord) subsections A through H, and Section 17.C (Landlord API endpoints). The blueprint defines 14 landlord dashboard sections, 9 functional areas, 15 permission strings, and 17 API endpoints. The rebuild branch implements 33 landlord API routes (exceeding the blueprint's 17) and 8 landlord pages (covering 8 of the blueprint's 14 dashboard sections)."));
  out.push(h2("2.3 Method"));
  out.push(body("Static code inspection of the repository at /home/z/my-project/ (cloned from github.com/haycee-sama/netlodge, branch rebuild/phase-2-db-reset, HEAD commit ca95088). Every landlord design doc, all 8 landlord pages, all 33 landlord API routes, the landlord lib layer, the shared RoleShell, MessagingPage, SupportPage, page-components, relevant migrations (0002, 0004, 0005, 0006, 0010, 0012, 0024, 0031, 0032, 0036, 0037, 0050, 0054), database.types.ts (1472 lines), and the landlord test scripts were read in full. File paths cited are real and verifiable."));
  out.push(h2("2.4 Status Scheme"));
  out.push(body("Each blueprint area is rated using a three-state scheme:"));
  out.push(bullet("Done \u2014 the feature is fully implemented with working UI pages AND API routes, end-to-end."));
  out.push(bullet("Partial \u2014 the API and/or database layer exists, but the UI is missing, incomplete, or broken; or the feature has a runtime bug."));
  out.push(bullet("Missing \u2014 no implementation found anywhere in the codebase."));
  out.push(h2("2.5 Recommendation Priority"));
  out.push(bulletLead("P0:", "runtime bugs or broken user flows \u2014 must be fixed immediately."));
  out.push(bulletLead("P1:", "high-value UI gaps where the API already exists \u2014 fastest wins."));
  out.push(bulletLead("P2:", "polish, architectural cleanup, or features requiring new backend work."));
  return out;
}

function headlineMatrix() {
  const out = [];
  out.push(h1("3. Headline Findings Matrix", { pageBreakBefore: true }));
  out.push(body("The table below summarises the status of each blueprint area on the rebuild branch. Detailed findings and recommendations follow in Sections 4 through 12."));
  out.push(makeTable(
    ["Blueprint Area", "Status (main)", "Status (rebuild)", "Pages", "API Routes"],
    [
      ["4.A Registration & Verification", sc("Partial"), sc("Partial"), "1 page", "3 routes"],
      ["4.B Property Management",         sc("Partial"), sc("Partial"), "1 page (list only)", "7 routes"],
      ["4.C Unit Management",             sc("Partial"), sc("Partial"), "0 pages", "5 routes"],
      ["4.D Rental Charges",              sc("Partial"), sc("Partial"), "0 pages", "(in unit API)"],
      ["4.E Agent Appointment",           sc("Missing"), sc("Partial"), "0 pages", "3 routes (broken)"],
      ["4.F Booking Management",          sc("Partial"), sc("Partial"), "1 page (list only)", "4 routes"],
      ["4.G Financial Dashboard",         sc("Missing"), sc("Partial"), "1 page (list only)", "3 routes"],
      ["4.H Landlord Dashboard (14 sections)", sc("Partial"), sc("Partial"), "1 page (overview)", "1 route"],
      ["17.C Landlord API (17 endpoints)", sc("Missing"), sc("Done"), "n/a", "33 routes"],
    ],
    [26, 14, 14, 18, 28]
  ));
  out.push(new Paragraph({ spacing: { after: 200 }, children: [] }));
  out.push(bodyRuns([
    { text: "At a glance: ", bold: true },
    { text: "1 Done, 8 Partial, 0 Missing across 9 blueprint areas. The API layer (17.C) is Done \u2014 33 routes exceed the blueprint's 17, with exemplary authorization. The Partial ratings are uniformly caused by missing or incomplete UI, not missing backend. Two HIGH-severity bugs (D-1, D-2) affect 4.E and 4.A respectively." },
  ]));
  return out;
}

function section4A() {
  const out = [];
  out.push(h1("4. Section 4.A \u2014 Landlord Registration & Verification", { pageBreakBefore: true }));
  out.push(new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: "Status: ", size: 22, bold: true }), statusRun("Partial"), new TextRun({ text: "  (1 page + 3 API routes; field-shape mismatch bug D-2)", size: 22, color: P.secondary })] }));
  out.push(h2("4.A.1 What Exists"));
  out.push(body("Auth pages now exist. The register page supports landlord role selection. The profile page and verification-status API exist. However, the profile page and its API disagree on the data contract."));
  out.push(bulletLead("src/app/(auth)/register/page.tsx", "\u2014 register flow with student/landlord/agent role selection via signUpWithEmail()."));
  out.push(bulletLead("src/app/(auth)/login/page.tsx", "\u2014 login calls homeRouteForRole(session.role), so a landlord lands at /landlord."));
  out.push(bulletLead("src/app/(app)/landlord/profile/page.tsx", "\u2014 2-card form: display status + edit form with firstName/lastName/phone fields."));
  out.push(bulletLead("src/app/api/v1/landlord/profile/route.ts", "\u2014 GET + PATCH (requireAccountActive; PATCH allowlists company_name only)."));
  out.push(bulletLead("src/app/api/v1/landlord/verification-status/route.ts", "\u2014 GET read-only, returns landlord_profiles.verification_status + payouts_enabled."));
  out.push(bulletLead("src/app/api/v1/landlord/documents/route.ts", "\u2014 POST metadata for verification_documents (verifies case ownership)."));
  out.push(bulletLead("Migrations 0002 + 0006", "\u2014 landlord_profiles(user_id, company_name, verification_status, verified_at, payouts_enabled); verification_cases + verification_documents tables."));
  out.push(h2("4.A.2 Defect D-2 (HIGH) \u2014 Profile Page/API Mismatch"));
  out.push(body("The profile page expects { first_name, last_name, email, phone, account_status } from /api/v1/landlord/profile. The API returns { user_id, company_name, verification_status, verified_at, payouts_enabled, created_at } from landlord_profiles. The page renders blank input fields (firstName/lastName set to empty string from json.data.first_name ?? empty). PATCHing sends {first_name, last_name, phone} which the Zod .strict() schema rejects as unknown keys (400 Bad Request). This is a P0 bug \u2014 the profile page is non-functional."));
  out.push(h2("4.A.3 What Is Missing"));
  out.push(bullet("No /landlord/verification page \u2014 no UI to render the verification submission form, even though the documents API exists."));
  out.push(bullet("No /landlord/onboarding page \u2014 nav links here but the route does not exist (404)."));
  out.push(bullet("No /landlord/bank-details page \u2014 nav links here but the route does not exist. No landlord_bank_accounts table exists either; the schema only stores an opaque bank_account_ref text on payout_requests."));
  out.push(bullet("No identity-doc upload UI \u2014 the /documents API exists but no page consumes it."));
  out.push(bullet("No ownership-doc upload UI."));
  out.push(bullet("No resubmit-rejected-docs UI \u2014 the resubmit_verification_case RPC exists but no landlord surface uses it."));
  out.push(bullet("No phone/email verification step exposed in the dashboard."));
  out.push(h2("4.A.4 Recommendations"));
  out.push(bulletLead("P0:", "Fix D-2 \u2014 either extend the profile GET to join profiles(first_name, last_name, email, phone, account_status) and accept those fields in PATCH, or rewrite the page to edit company_name and surface verification status. The current state produces a 400 on every PATCH."));
  out.push(bulletLead("P1:", "Create src/app/(app)/landlord/verification/page.tsx that calls the documents API and renders the verification status + submission form. The backend is ready."));
  out.push(bulletLead("P1:", "Create src/app/(app)/landlord/bank-details/page.tsx. Decide whether to add a landlord_bank_accounts table or accept the opaque bank_account_ref string on payout_requests."));
  out.push(bulletLead("P2:", "Create /landlord/onboarding/page.tsx or remove the nav item."));
  out.push(bulletLead("P2:", "Add a resubmit-rejected-docs flow gated on case.status === 'rejected'."));
  return out;
}

function section4B() {
  const out = [];
  out.push(h1("5. Section 4.B \u2014 Property Management", { pageBreakBefore: true }));
  out.push(new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: "Status: ", size: 22, bold: true }), statusRun("Partial"), new TextRun({ text: "  (1 list page + 7 API routes; no create/edit UI)", size: 22, color: P.secondary })] }));
  out.push(h2("4.B.1 What Exists"));
  out.push(body("The property API surface is comprehensive: CRUD, facilities, images with Cloudinary, and atomic creation via a SECURITY DEFINER RPC. The UI is list-only \u2014 the 'Add property' button has no onClick handler."));
  out.push(bulletLead("src/app/(app)/landlord/properties/page.tsx", "\u2014 list-only. Renders cards with name, status badge, property_type, and a 'View' link to the public /properties/[slug] page. The 'Add property' button is decorative (no onClick)."));
  out.push(bulletLead("src/app/api/v1/landlord/properties/route.ts", "\u2014 GET (paginated, joins property_ownerships) + POST (calls create_property_with_ownership RPC, status forced to draft)."));
  out.push(bulletLead("src/app/api/v1/landlord/properties/[propertyId]/route.ts", "\u2014 GET + PATCH (strict allowlist; status excluded \u2014 landlords cannot self-publish)."));
  out.push(bulletLead("src/app/api/v1/landlord/properties/[propertyId]/facilities/route.ts", "\u2014 GET / POST / DELETE."));
  out.push(bulletLead("src/app/api/v1/landlord/properties/[propertyId]/images/route.ts", "\u2014 GET + POST (signed Cloudinary upload params, server-controlled public_id)."));
  out.push(bulletLead("src/app/api/v1/landlord/properties/[propertyId]/images/register/route.ts", "\u2014 POST verifies asset via Cloudinary Admin API, validates public_id prefix, inserts metadata."));
  out.push(bulletLead("src/app/api/v1/landlord/properties/[propertyId]/images/[imageId]/route.ts", "\u2014 PATCH (cover/order) + DELETE (pending_deletion flag, Cloudinary delete, DB delete, cover reassignment)."));
  out.push(bulletLead("Migration 0024", "\u2014 create_property_with_ownership() SECURITY DEFINER RPC. Atomic property + ownership INSERT. Derives landlord from self_profile_id(). Verifies has_permission. Forces status='draft'. Audits."));
  out.push(h2("4.B.2 What Is Missing"));
  out.push(bullet("No create-property form \u2014 the 'Add property' button has no onClick handler (Defect D-4)."));
  out.push(bullet("No edit-property page \u2014 no /landlord/properties/[id]/edit. The only property detail page is the public /properties/[slug] (read-only)."));
  out.push(bullet("No photo-management UI \u2014 the 5 image API routes have no consumer."));
  out.push(bullet("No facilities-management UI \u2014 the facilities API has no consumer."));
  out.push(bullet("No 'submit for verification' button \u2014 the landlord.properties.submit_verification permission is seeded (0010) but no API route exposes it and no UI consumes it."));
  out.push(bullet("No archive/unpublish action \u2014 status is excluded from PATCH; no route transitions published to archived."));
  out.push(bullet("No path from draft to published \u2014 landlords can create draft properties but have no API or UI to publish them."));
  out.push(h2("4.B.3 Recommendations"));
  out.push(bulletLead("P0:", "Wire the 'Add property' button (D-4) to a create-property form that calls POST /api/v1/landlord/properties."));
  out.push(bulletLead("P1:", "Create src/app/(app)/landlord/properties/[propertyId]/page.tsx (edit/detail) with tabs for details, facilities, photos, and units. All backing APIs exist."));
  out.push(bulletLead("P1:", "Add the missing POST /api/v1/landlord/properties/[id]/submit route that calls the submit_property_for_verification RPC. Without it, landlords can never publish."));
  out.push(bulletLead("P2:", "Add an archive action (soft-set status='archived') with appropriate authorization."));
  return out;
}

function section4C() {
  const out = [];
  out.push(h1("6. Section 4.C \u2014 Unit Management", { pageBreakBefore: true }));
  out.push(new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: "Status: ", size: 22, bold: true }), statusRun("Partial"), new TextRun({ text: "  (0 pages + 5 API routes; no UI at all)", size: 22, color: P.secondary })] }));
  out.push(h2("4.C.1 What Exists"));
  out.push(body("The unit API surface is complete: CRUD with capacity/type validation, status transitions, and full Cloudinary image management. The UI is entirely absent \u2014 not even a list view exists."));
  out.push(bulletLead("src/app/api/v1/landlord/properties/[propertyId]/units/route.ts", "\u2014 GET + POST (name, unit_type, capacity 1-20, rent_kobo, caution_fee_kobo, legal_fee_kobo, available_from; status auto-set to available)."));
  out.push(bulletLead("src/app/api/v1/landlord/properties/[propertyId]/units/[unitId]/route.ts", "\u2014 GET + PATCH (allowlist includes status: available|held|maintenance|off_market)."));
  out.push(bulletLead("src/app/api/v1/landlord/properties/[propertyId]/units/[unitId]/images/route.ts", "+ /register/route.ts + /[imageId]/route.ts \u2014 full Cloudinary image lifecycle (max 30/unit)."));
  out.push(bulletLead("Authorization:", "requirePropertyManagement(propertyId) checks can_manage_property() SQL helper \u2014 returns true only if owns_property OR has_active_assignment (status=approved AND within validity window)."));
  out.push(bulletLead("Migration 0004", "\u2014 units table (rent_kobo, caution_fee_kobo, legal_fee_kobo, capacity, status, unit_type). unit_facilities and unit_images tables."));
  out.push(h2("4.C.2 What Is Missing"));
  out.push(bullet("No /landlord/properties/[id]/units page \u2014 no list view for units under a property."));
  out.push(bullet("No /landlord/units/[id] page \u2014 no detail or edit view."));
  out.push(bullet("No unit photo upload UI \u2014 the 3 unit image API routes have no consumer."));
  out.push(bullet("No unit-facilities management UI \u2014 unit_facilities table exists but no API route manages it (only property_facilities has an API)."));
  out.push(bullet("No occupancy-status view \u2014 no fetchCurrentOccupants function or UI."));
  out.push(bullet("No 'block unit' affordance \u2014 the API supports off_market status but no UI exposes it."));
  out.push(bullet("No booking history per unit."));
  out.push(h2("4.C.3 Notable Observations"));
  out.push(body("The legacy src/lib/supabase/landlord-service.ts (1094 lines) references a floors table and rooms table that do not exist in the rebuild schema. The rebuild uses units, not rooms, and there is no floors table. These legacy functions (fetchFloors, createFloor, fetchRooms, createRoom, bulkCreateRooms, updateRoom, deleteRoom) are dead code \u2014 none are imported by the current pages (which call the REST API directly). This is Defect D-6."));
  out.push(h2("4.C.4 Recommendations"));
  out.push(bulletLead("P1:", "Create src/app/(app)/landlord/properties/[propertyId]/units/page.tsx (list) and /units/[unitId]/page.tsx (detail/edit). All CRUD APIs are ready."));
  out.push(bulletLead("P1:", "Add a unit-facilities API route (GET/POST/DELETE) mirroring the property-facilities pattern, plus UI."));
  out.push(bulletLead("P2:", "Add fetchCurrentOccupants(unitId) \u2014 join bookings where status in (checked_in, occupied). Expose in the unit detail page."));
  out.push(bulletLead("P2:", "Delete or rewrite src/lib/supabase/landlord-service.ts against the new schema (D-6). It is dead code that will confuse future developers."));
  return out;
}

function section4D() {
  const out = [];
  out.push(h1("7. Section 4.D \u2014 Rental Charges", { pageBreakBefore: true }));
  out.push(new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: "Status: ", size: 22, bold: true }), statusRun("Partial"), new TextRun({ text: "  (API supports 3 charges; no UI; no 'other charges')", size: 22, color: P.secondary })] }));
  out.push(h2("4.D.1 What Exists"));
  out.push(body("The landlord-defined charges are modelled at the unit level: house rent, caution fee, and legal fee. These are snapshotted into booking_cost_breakdowns at booking creation, cleanly separated from platform fees (5.5% service fee, 10% finding fee computed at booking time)."));
  out.push(bulletLead("House rent:", "units.rent_kobo \u2014 set via the unit create/update API."));
  out.push(bulletLead("Caution fee:", "units.caution_fee_kobo \u2014 set via the unit create/update API."));
  out.push(bulletLead("Legal fee:", "units.legal_fee_kobo \u2014 set via the unit create/update API."));
  out.push(bulletLead("Platform fees (read-only):", "service_fee_rate_pct = 5.5% and finding_fee_rate_pct = 10% computed by the get_booking_pricing RPC. Snapshotted into booking_cost_breakdowns(rent_kobo, service_fee_kobo, finding_fee_kobo, legal_fee_kobo, caution_fee_kobo, total_kobo)."));
  out.push(h2("4.D.2 What Is Missing"));
  out.push(bullet("No UI to set any of these charges \u2014 the unit PATCH endpoint accepts them but no landlord page consumes it."));
  out.push(bullet("No 'other landlord-defined charges' support \u2014 the blueprint mentions 'other permitted landlord-defined charges' but the schema only models the three fixed fees. There is no additional_charges table or API."));
  out.push(bullet("No fee-breakdown display in any UI \u2014 the booking detail API exposes the full breakdown but no page renders it."));
  out.push(bullet("Orphaned translation key nav.landlord.pricing still exists with no corresponding route."));
  out.push(h2("4.D.3 Recommendations"));
  out.push(bulletLead("P1:", "Add a 'Pricing & charges' section to the unit edit page. Show the fee breakdown: rent (landlord), caution fee (landlord), legal fee (landlord), service fee 5.5% (platform, read-only), finding fee 10% (platform, read-only)."));
  out.push(bulletLead("P2:", "Decide whether to support arbitrary custom charges (e.g., generator fee, service charge). If yes, add an additional_charges table + API + UI. If no, document the decision."));
  out.push(bulletLead("P2:", "Remove the orphaned nav.landlord.pricing translation key or add the route."));
  return out;
}

function section4E() {
  const out = [];
  out.push(h1("8. Section 4.E \u2014 Agent Appointment & Authorization", { pageBreakBefore: true }));
  out.push(new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: "Status: ", size: 22, bold: true }), statusRun("Partial"), new TextRun({ text: "  (3 API routes \u2014 all broken by D-1; 0 pages)", size: 22, color: P.secondary })] }));
  out.push(h2("4.E.1 What Exists"));
  out.push(body("Three API routes exist for agent appointment. The database schema includes property_agent_assignments with scope, status, starts_at, expires_at. The create flow requires an existing agent_user_id UUID. Approve and revoke transitions are implemented. A DB-level CHECK constraint prevents assigning an agent to a property they own."));
  out.push(bulletLead("src/app/api/v1/landlord/agents/route.ts", "\u2014 GET (list assignments for owned properties) + POST (create assignment, status=pending)."));
  out.push(bulletLead("src/app/api/v1/landlord/agents/[id]/approve/route.ts", "\u2014 POST (transitions pending to approved, sets approved_at/approved_by)."));
  out.push(bulletLead("src/app/api/v1/landlord/agents/[id]/revoke/route.ts", "\u2014 POST (transitions any to revoked, sets revoked_at/revoked_by)."));
  out.push(bulletLead("Migration 0005", "\u2014 property_agent_assignments(property_id, landlord_user_id, agent_user_id, scope, status, starts_at, expires_at, approved_at, approved_by, revoked_at, revoked_by). CHECK constraint: assignment_agent_not_owner (agent_user_id <> landlord_user_id)."));
  out.push(h2("4.E.2 Defect D-1 (HIGH) \u2014 Column Name Mismatch"));
  out.push(body("The agents API routes use column assignment_scope in the .select() and .insert() calls. The actual column on property_agent_assignments is scope (confirmed in migration 0005 and database.types.ts). The code uses an `as never` cast to suppress the TypeScript error. At runtime, both GET and POST will fail with a PostgREST 'column does not exist' error. This is a P0 bug \u2014 the entire agents API surface is non-functional."));
  out.push(h2("4.E.3 What Is Missing"));
  out.push(bullet("No /landlord/agents page \u2014 nav has /landlord/staff but no page exists."));
  out.push(bullet("No /landlord/staff page either \u2014 the nav item links to a non-existent route."));
  out.push(bullet("No 'invite agent by email' flow \u2014 the POST requires an existing agent_user_id UUID. No search-by-email endpoint."));
  out.push(bullet("No 'search existing agent' endpoint."));
  out.push(bullet("No 'agent activity' view."));
  out.push(bullet("No 'agent-related bookings' view \u2014 the landlord bookings API does not filter by agent."));
  out.push(bullet("No agent-requests-assignment-then-landlord-approves flow \u2014 the current flow is landlord-creates-assignment-then-landlord-approves-their-own-request, which is not what the blueprint implies."));
  out.push(h2("4.E.4 Recommendations"));
  out.push(bulletLead("P0:", "Fix D-1 \u2014 change assignment_scope to scope in src/app/api/v1/landlord/agents/route.ts (select, insert, and zod schema field name). Remove the `as never` cast. This is a one-line-per-occurrence fix."));
  out.push(bulletLead("P1:", "Create src/app/(app)/landlord/agents/page.tsx (list + create form + approve/revoke actions). All backing APIs exist (once D-1 is fixed)."));
  out.push(bulletLead("P1:", "Add a search-agents-by-email-or-name endpoint so landlords can find existing agents without knowing their UUID."));
  out.push(bulletLead("P2:", "Reconcile /landlord/staff and /landlord/agents \u2014 they cover the same blueprint concept. Pick one name."));
  out.push(bulletLead("P2:", "Switch the agent routes from requirePermission('landlord.properties.read_own') to the dedicated landlord.agents.invite/authorize/revoke permissions (D-9)."));
  return out;
}

function section4F() {
  const out = [];
  out.push(h1("9. Section 4.F \u2014 Booking Management", { pageBreakBefore: true }));
  out.push(new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: "Status: ", size: 22, bold: true }), statusRun("Partial"), new TextRun({ text: "  (1 list page + 4 API routes; no detail page; no check-in/out UI)", size: 22, color: P.secondary })] }));
  out.push(h2("4.F.1 What Exists"));
  out.push(body("The booking API surface is strong: list with filters, full detail with snapshot, and check-in/check-out via SECURITY DEFINER RPCs. The UI is list-only \u2014 no detail page, no action buttons."));
  out.push(bulletLead("src/app/(app)/landlord/bookings/page.tsx", "\u2014 list-only. Renders reference, check_in_date to check_out_date, status badge. No filters, no detail view, no actions."));
  out.push(bulletLead("src/app/api/v1/landlord/bookings/route.ts", "\u2014 GET with page, per_page, status, property_id filters. Joins properties, booking_items, booking_cost_breakdowns."));
  out.push(bulletLead("src/app/api/v1/landlord/bookings/[id]/route.ts", "\u2014 GET full detail: items, cost breakdown, status history, cancellations, check-ins, check-outs."));
  out.push(bulletLead("src/app/api/v1/landlord/bookings/[id]/check-in/route.ts", "\u2014 POST calls landlord_check_in RPC. Verifies owns_property AND status='confirmed'. Transitions to checked_in."));
  out.push(bulletLead("src/app/api/v1/landlord/bookings/[id]/check-out/route.ts", "\u2014 POST calls landlord_check_out RPC. Verifies owns_property AND status in (checked_in, occupied). Transitions to checked_out."));
  out.push(bulletLead("Migrations 0031 + 0032", "\u2014 bookings, booking_items, booking_cost_breakdowns, booking_status_history, booking_cancellations, booking_checkins, booking_checkouts, booking_idempotency_keys. RPCs: get_booking_pricing, create_booking, cancel_booking, landlord_check_in, landlord_check_out, expire_hold."));
  out.push(h2("4.F.2 Safeguard Verification"));
  out.push(body("The blueprint requires that landlords must NOT be able to manually confirm payment. This is correctly enforced: there is no /api/v1/landlord/bookings/[id]/confirm-payment route. The confirmed status is only reachable via the Paystack webhook (src/app/api/webhooks/paystack/route.ts). The landlord_check_in RPC explicitly requires status='confirmed' and refuses all other statuses. The landlord also cannot cancel a booking \u2014 only the student can (/api/v1/student/bookings/[id]/cancel)."));
  out.push(h2("4.F.3 What Is Missing"));
  out.push(bullet("No /landlord/bookings/[id] page \u2014 no detail view. The list page does not link to one."));
  out.push(bullet("No check-in/check-out buttons \u2014 the two POST endpoints are unreachable from the UI."));
  out.push(bullet("No 'view student booking info' surface \u2014 the detail API exposes student_id but no UI renders student details."));
  out.push(bullet("No 'confirm accommodation readiness' action."));
  out.push(bullet("No 'report issues' UI linked from bookings \u2014 landlord can create a support ticket with booking_id but the support page does not surface this entry point."));
  out.push(bullet("No cancellations list view."));
  out.push(bullet("No filters in the UI (the API supports status and property_id filters)."));
  out.push(h2("4.F.4 Recommendations"));
  out.push(bulletLead("P0:", "Create src/app/(app)/landlord/bookings/[id]/page.tsx \u2014 detail view with check-in/check-out buttons. The booking notification deep-links should point here."));
  out.push(bulletLead("P1:", "Add status and property filters to the bookings list page."));
  out.push(bulletLead("P1:", "Render the full cost breakdown (rent, service fee, finding fee, legal fee, caution fee, total) on the detail page."));
  out.push(bulletLead("P2:", "Add a 'Report issue' button on the booking detail that creates a support ticket linked to the booking."));
  return out;
}

function section4G() {
  const out = [];
  out.push(h1("10. Section 4.G \u2014 Financial Dashboard", { pageBreakBefore: true }));
  out.push(new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: "Status: ", size: 22, bold: true }), statusRun("Partial"), new TextRun({ text: "  (1 list page + 3 API routes; no request-payout UI; no overview cards)", size: 22, color: P.secondary })] }));
  out.push(h2("4.G.1 What Exists"));
  out.push(body("The finance API surface covers overview (balance), payouts (list + request), and ledger (read-only). Maker-checker is enforced at the RPC level. The UI is list-only \u2014 the payouts page shows a list but no request button and no overview cards."));
  out.push(bulletLead("src/app/(app)/landlord/payouts/page.tsx", "\u2014 list-only. Renders amount (kobo to NGN), created date, status badge. No request button, no overview cards."));
  out.push(bulletLead("src/app/api/v1/landlord/finance/overview/route.ts", "\u2014 GET calls get_user_balance RPC. Returns gross_allocated_kobo, pending_payout_kobo, approved_payout_kobo, paid_kobo, available_kobo."));
  out.push(bulletLead("src/app/api/v1/landlord/finance/payouts/route.ts", "\u2014 GET (own payouts, RLS-gated) + POST calls request_payout RPC. Validates amount > 0. RPC checks balance and raises 'Payout amount exceeds available balance' (409)."));
  out.push(bulletLead("src/app/api/v1/landlord/finance/ledger/route.ts", "\u2014 GET (paginated, read-only). Relies on RLS for user-scoping."));
  out.push(bulletLead("Migrations 0036 + 0037", "\u2014 financial_ledger_entries, payout_requests, financial_accounts. RPCs: get_user_balance, request_payout, approve_payout_request (maker-checker), reject_payout_request."));
  out.push(h2("4.G.2 Safeguard Verification"));
  out.push(body("The blueprint requires that landlords must NOT be able to edit ledger records or mark their own payouts successful. Both are correctly enforced:"));
  out.push(bullet("Ledger: /api/v1/landlord/finance/ledger is GET-only. No POST/PATCH/DELETE. financial_ledger_entries has no INSERT/UPDATE/DELETE policies for authenticated users."));
  out.push(bullet("Payouts: approve_payout_request RPC requires finance.payout.review permission (mapped only to finance_admin/root_admin/super_admin, NOT landlord) AND explicitly raises 'Cannot approve your own payout request' if request_user_id = actor. The approve route lives under /admin/finance/payouts/[id]/approve, not /landlord/."));
  out.push(h2("4.G.3 What Is Missing"));
  out.push(bullet("No 'request payout' button in the UI \u2014 the POST endpoint is unreachable from the payouts page."));
  out.push(bullet("No financial overview cards on the payouts page (gross, pending, approved, paid, available are not displayed \u2014 only the dashboard surfaces available_balance_kobo)."));
  out.push(bullet("No ledger display \u2014 the /finance/ledger endpoint exists but no UI consumes it."));
  out.push(bullet("No downloadable statements \u2014 no CSV/PDF export endpoint. csv-export.ts and receipt-pdf.ts exist in lib/utils but are not wired."));
  out.push(bullet("No refunds display \u2014 landlords have no read endpoint for refunds affecting their properties."));
  out.push(bullet("No platform-deductions breakdown \u2014 service_fee_kobo and finding_fee_kobo visible in booking detail but not summarized on a finance page."));
  out.push(bullet("No /landlord/transactions page (nav item exists, 404s). No /landlord/finance page either."));
  out.push(h2("4.G.4 Recommendations"));
  out.push(bulletLead("P0:", "Add a 'Request payout' form to the payouts page. Call POST /api/v1/landlord/finance/payouts with amount_kobo. Show the available balance and validate the amount client-side."));
  out.push(bulletLead("P1:", "Add financial overview cards (gross, pending, approved, paid, available) to the payouts page or a dedicated /landlord/finance page."));
  out.push(bulletLead("P1:", "Render the ledger on a /landlord/transactions page. Wire csv-export.ts to a download button."));
  out.push(bulletLead("P2:", "Reconcile /landlord/transactions and /landlord/payouts with the blueprint's 'Financial overview' \u2014 either consolidate into /landlord/finance with tabs, or document the split."));
  out.push(bulletLead("P2:", "Audit the RLS policy on financial_ledger_entries (D-7) \u2014 confirm it correctly scopes to entries for bookings on properties the landlord owns."));
  return out;
}

function section4H() {
  const out = [];
  out.push(h1("11. Section 4.H \u2014 Landlord Dashboard (14 Blueprint Sections)", { pageBreakBefore: true }));
  out.push(new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: "Status: ", size: 22, bold: true }), statusRun("Partial"), new TextRun({ text: "  (overview page excellent; 8 of 14 sections have pages)", size: 22, color: P.secondary })] }));
  out.push(h2("4.H.1 What Exists"));
  out.push(body("The dashboard overview page is genuinely well-built. It fetches /api/v1/landlord/overview and renders verification status, available balance, 8 stat cards, recent bookings, and quick links. The (app) layout correctly mounts RoleShell."));
  out.push(bulletLead("src/app/(app)/layout.tsx", "\u2014 client component. Uses usePathname() to pick role (/landlord* maps to 'landlord'). Renders RoleShell role={role}."));
  out.push(bulletLead("src/app/(app)/landlord/page.tsx", "\u2014 dashboard. Fetches overview API. Renders: 2 top cards (verification status + available balance), 8 stat cards (properties, units, bookings, agents, messages, reviews, notifications, support), recent bookings list (max 5), 4 quick-link cards."));
  out.push(bulletLead("src/app/api/v1/landlord/overview/route.ts", "\u2014 comprehensive aggregation: properties by status, units count, bookings by status group, conversations, reviews, pending payouts, unread notifications, support tickets, active agents, available balance via get_user_balance RPC, recent bookings."));
  out.push(bulletLead("src/components/shared/role-shell.tsx", "\u2014 fully functional. Sidebar, top bar, sign-out, notification bell (links to /landlord/notifications which 404s), profile dropdown, mobile drawer, role-mismatch redirect, login redirect."));
  out.push(h2("4.H.2 Blueprint Section Coverage"));
  out.push(makeTable(
    ["Blueprint Section", "Nav Route", "Page Built?", "Notes"],
    [
      ["1. Overview",              "/landlord",              sc("Done"),    "Excellent \u2014 8 stat cards + verification + balance + recent bookings"],
      ["2. My properties",         "/landlord/properties",   sc("Partial"), "List only; no create/edit UI"],
      ["3. Units",                 "(not in nav)",           sc("Missing"), "No page; no nav item"],
      ["4. Bookings",              "/landlord/bookings",     sc("Partial"), "List only; no detail page; no check-in/out UI"],
      ["5. Students/occupancy",    "(not in nav)",           sc("Missing"), "No page; no nav item"],
      ["6. Agents",                "/landlord/staff",        sc("Missing"), "Nav exists; page does not; API broken (D-1)"],
      ["7. Financial overview",    "/landlord/transactions", sc("Missing"), "Nav exists; page does not; /landlord/payouts is partial"],
      ["8. Payouts",               "/landlord/payouts",      sc("Partial"), "List only; no request button; no overview cards"],
      ["9. Verification",          "/landlord/verification", sc("Missing"), "Nav exists; page does not; API exists"],
      ["10. Messages",             "/landlord/messages",     sc("Done"),    "Page exists; backed by conversations API"],
      ["11. Reviews",              "/landlord/reviews",      sc("Done"),    "Page exists; backed by reviews + respond API"],
      ["12. Notifications",        "/landlord/notifications",sc("Missing"), "Nav exists; page does not; bell icon 404s"],
      ["13. Support",              "/landlord/support",      sc("Done"),    "Page exists; backed by tickets API"],
      ["14. Settings",             "/landlord/settings",     sc("Missing"), "Nav exists; page does not"],
    ],
    [22, 22, 14, 42]
  ));
  out.push(new Paragraph({ spacing: { after: 200 }, children: [] }));
  out.push(h2("4.H.3 Defect D-3 \u2014 RoleShell landlordVerified Query Broken"));
  out.push(body("RoleShell lines 178-180 query supabase.from('properties').select('id', {count:'exact',head:true}).eq('landlord_id', session.userId).eq('verification_status','approved'). The rebuild properties table has neither landlord_id (ownership is via property_ownerships) nor verification_status (it lives on landlord_profiles). The query silently errors and landlordVerified defaults to false. The 'Get started' nav item never hides even after the landlord has approved properties. This is a MEDIUM-severity bug."));
  out.push(h2("4.H.4 Nav Discrepancies (8 of 18 links 404)"));
  out.push(body("The nav emits 18 items. 8 link to non-existent pages: /landlord/onboarding, /landlord/availability, /landlord/transactions, /landlord/bank-details, /landlord/staff, /landlord/verification, /landlord/reports, /landlord/notifications, /landlord/referrals, /landlord/settings. Visiting any of these produces a 404. This is Defect D-5."));
  out.push(h2("4.H.5 Recommendations"));
  out.push(bulletLead("P0:", "Fix D-3 \u2014 re-target the landlordVerified query at property_ownerships joined to landlord_profiles.verification_status='approved', or remove the flag check entirely."));
  out.push(bulletLead("P1:", "Either build or remove the 8 orphan nav items (D-5). At minimum, remove the links until the pages exist to avoid 404s in production."));
  out.push(bulletLead("P1:", "Add /landlord/notifications/page.tsx \u2014 the notification bell icon links here and currently 404s."));
  out.push(bulletLead("P2:", "Add the missing blueprint sections: Units, Students/occupancy, Agents, Financial overview, Verification, Settings."));
  return out;
}

function section17C() {
  const out = [];
  out.push(h1("12. Section 17.C \u2014 Landlord API Endpoints", { pageBreakBefore: true }));
  out.push(new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: "Status: ", size: 22, bold: true }), statusRun("Done"), new TextRun({ text: "  (33 routes \u2014 exceeds the 17-endpoint blueprint; 1 bug D-1)", size: 22, color: P.secondary })] }));
  out.push(h2("17.C.1 Overview"));
  out.push(body("The landlord API surface is Done. 33 routes under src/app/api/v1/landlord/ exceed the blueprint's 17 conceptual endpoints. The authorization model is exemplary: requireAuth for overview, requireAccountActive for profile/verification/support, requirePermission(code) for everything else, requirePropertyManagement(propertyId) for every property-scoped route. Identity is always derived from self_profile_id() \u2014 never from a body field. Every route calls enforceRateLimit. Every state-changing route either calls a SECURITY DEFINER RPC that re-verifies identity + permission + ownership inside the transaction, or uses a strict Zod allowlist + requirePropertyManagement."));
  out.push(h2("17.C.2 Full Route Inventory (33 routes)"));
  out.push(makeTable(
    ["Route", "Methods", "Authorization", "Status"],
    [
      ["/landlord/overview", "GET", "requireAuth", sc("Done")],
      ["/landlord/profile", "GET, PATCH", "requireAccountActive", sc("Partial"),],
      ["/landlord/verification-status", "GET", "requireAccountActive", sc("Done")],
      ["/landlord/documents", "POST", "requireAccountActive + case-ownership", sc("Done")],
      ["/landlord/properties", "GET, POST", "landlord.properties.read_own / .create", sc("Done")],
      ["/landlord/properties/[id]", "GET, PATCH", "requirePropertyManagement", sc("Done")],
      ["/landlord/properties/[id]/facilities", "GET, POST, DELETE", "requirePropertyManagement", sc("Done")],
      ["/landlord/properties/[id]/images", "GET, POST", "requirePropertyManagement", sc("Done")],
      ["/landlord/properties/[id]/images/register", "POST", "requirePropertyManagement", sc("Done")],
      ["/landlord/properties/[id]/images/[imageId]", "PATCH, DELETE", "requirePropertyManagement", sc("Done")],
      ["/landlord/properties/[id]/units", "GET, POST", "requirePropertyManagement", sc("Done")],
      ["/landlord/properties/[id]/units/[unitId]", "GET, PATCH", "requirePropertyManagement", sc("Done")],
      ["/landlord/properties/[id]/units/[unitId]/images", "GET, POST", "requirePropertyManagement", sc("Done")],
      ["/landlord/.../units/[unitId]/images/register", "POST", "requirePropertyManagement", sc("Done")],
      ["/landlord/.../units/[unitId]/images/[imageId]", "PATCH, DELETE", "requirePropertyManagement", sc("Done")],
      ["/landlord/bookings", "GET", "landlord.bookings.read_managed", sc("Done")],
      ["/landlord/bookings/[id]", "GET", "landlord.bookings.read_managed", sc("Done")],
      ["/landlord/bookings/[id]/check-in", "POST", "landlord.bookings.checkin", sc("Done")],
      ["/landlord/bookings/[id]/check-out", "POST", "landlord.bookings.checkout", sc("Done")],
      ["/landlord/agents", "GET, POST", "landlord.properties.read_own", sc("Partial")],
      ["/landlord/agents/[id]/approve", "POST", "landlord.properties.read_own", sc("Done")],
      ["/landlord/agents/[id]/revoke", "POST", "landlord.properties.read_own", sc("Done")],
      ["/landlord/finance/overview", "GET", "landlord.finance.read_own", sc("Done")],
      ["/landlord/finance/payouts", "GET, POST", "landlord.finance.read_own / .payout.request", sc("Done")],
      ["/landlord/finance/ledger", "GET", "landlord.finance.read_own", sc("Done")],
      ["/landlord/conversations", "GET", "landlord.messaging.read", sc("Done")],
      ["/landlord/conversations/[id]/messages", "GET, POST", "landlord.messaging.read / .send", sc("Done")],
      ["/landlord/reviews", "GET", "landlord.reviews.respond", sc("Done")],
      ["/landlord/reviews/[id]/respond", "POST", "landlord.reviews.respond", sc("Done")],
      ["/landlord/support/tickets", "GET, POST", "requireAccountActive / support.tickets.create", sc("Done")],
      ["/landlord/support/tickets/[id]", "GET", "requireAccountActive", sc("Done")],
      ["/landlord/support/tickets/[id]/reopen", "POST", "requireAccountActive", sc("Done")],
      ["/landlord/support/tickets/[id]/messages", "POST", "requireAccountActive", sc("Done")],
    ],
    [34, 14, 30, 22]
  ));
  out.push(new Paragraph({ spacing: { after: 200 }, children: [] }));
  out.push(h2("17.C.3 Mapping to Blueprint's 17 Endpoints"));
  out.push(body("The blueprint's 17 conceptual endpoints map to the 33 routes as follows: profile (2 routes), verification (2 routes), properties CRUD (2 routes), property submit-for-verification (MISSING \u2014 permission seeded but no route), property images (5 routes), property facilities (1 route with 3 methods), units CRUD (2 routes), unit images (5 routes), bookings list + detail (2 routes), booking check-in/out (2 routes), agent assignment (3 routes, broken), finance overview (1 route), payouts (2 routes), messages (2 routes), reviews (2 routes), support (4 routes). The only blueprint endpoint with no route is property submit-for-verification."));
  out.push(h2("17.C.4 Security Posture"));
  out.push(bullet("Cross-landlord IDOR: concealed behind 404s in every property-scoped route. Existence of another landlord's property is never leaked."));
  out.push(bullet("Mass-assignment: every PATCH route uses Zod .strict() allowlists. Property PATCH excludes status. Unit PATCH includes status (intentional for availability)."));
  out.push(bullet("Rate limiting: every route calls enforceRateLimit. Mutations: 10/min fail-closed. Reads: 60/min fail-open."));
  out.push(bullet("Audit logging: every state-changing RPC (landlord_check_in/out, request_payout, respond_to_review, send_message, create_ticket, add_ticket_message) inserts audit_logs rows inside the transaction."));
  out.push(bullet("Maker-checker: approve_payout_request RPC raises 'Cannot approve your own payout request' if requester = actor, enforced at the RPC level."));
  out.push(h2("17.C.5 Recommendations"));
  out.push(bulletLead("P0:", "Fix D-1 \u2014 the agents routes are broken at runtime due to the assignment_scope vs scope column mismatch."));
  out.push(bulletLead("P1:", "Add the missing POST /api/v1/landlord/properties/[id]/submit route for verification submission. The permission and RPC exist; only the HTTP route is missing."));
  out.push(bulletLead("P2:", "Tighten /landlord/overview to use requirePermission or requireRole('landlord') instead of the lightest requireAuth check (D-8)."));
  out.push(bulletLead("P2:", "Switch /landlord/agents/* from requirePermission('landlord.properties.read_own') to the dedicated landlord.agents.invite/authorize/revoke permissions (D-9)."));
  return out;
}

function crossCutting() {
  const out = [];
  out.push(h1("13. Defects Register & Cross-Cutting Issues", { pageBreakBefore: true }));
  out.push(body("Eleven issues were identified during the audit. Two are HIGH severity (runtime bugs), three are MEDIUM (broken UX flows), and six are LOW or INFO (architectural inconsistencies and dead code)."));
  out.push(h2("13.1 Defects Summary Table"));
  out.push(makeTable(
    ["ID", "Severity", "Area", "Description"],
    [
      ["D-1",  sc("Partial"), "4.E Agents",       "Column name mismatch: API uses assignment_scope, schema defines scope. GET and POST broken at runtime."],
      ["D-2",  sc("Partial"), "4.A Profile",      "Page expects {first_name,last_name,phone} from API; API returns {company_name,verification_status}. PATCH returns 400."],
      ["D-3",  sc("Partial"), "4.H Shell",        "RoleShell landlordVerified query references non-existent properties.landlord_id and verification_status columns. Get started nav never hides."],
      ["D-4",  sc("Partial"), "4.B Properties",   "Add property button has no onClick handler. POST endpoint unreachable from UI."],
      ["D-5",  sc("Partial"), "4.H Nav",          "8 of 18 nav items link to non-existent pages (404s)."],
      ["D-6",  sc("Partial"), "4.C Legacy",       "landlord-service.ts (1094 lines) is dead code \u2014 references floors, rooms, landlord_id columns that do not exist in rebuild schema."],
      ["D-7",  sc("Partial"), "4.G Ledger",       "Ledger endpoint relies entirely on RLS for user-scoping; no explicit filter. Worth a dedicated RLS audit."],
      ["D-8",  sc("Partial"), "17.C Overview",    "Overview route uses requireAuth (lightest) instead of requirePermission or requireRole('landlord')."],
      ["D-9",  sc("Partial"), "17.C Agents",      "Agent routes use landlord.properties.read_own instead of dedicated landlord.agents.invite/authorize/revoke permissions."],
      ["D-10", sc("Partial"), "4.A Verification", "Verification status is read-only and does not gate any action (publishing, payouts). is_verified() helper exists but unused."],
      ["D-11", sc("Missing"), "UI Gap",           "No request-payout UI, no check-in/out UI, no create-property UI, no edit-property UI, no photo/facility UI \u2014 all backing APIs exist."],
    ],
    [8, 12, 18, 62]
  ));
  out.push(new Paragraph({ spacing: { after: 200 }, children: [] }));
  out.push(h2("13.2 Positive Highlights"));
  out.push(body("Despite the UI gaps, several aspects of this codebase are genuinely exemplary:"));
  out.push(bulletLead("Authorization architecture:", "src/lib/auth/authorization.ts (296 lines) provides typed server-only helpers \u2014 requireAuth, requireAccountActive, requirePermission, requirePropertyOwnership, requirePropertyManagement, requireActiveAssignment, requireRole. Every landlord route uses these. Identity always from self_profile_id()."));
  out.push(bulletLead("Transactional property creation:", "create_property_with_ownership RPC (0024) is SECURITY DEFINER, fixed search_path, derives landlord from self_profile_id(), verifies has_permission, forces status='draft', audits. Atomic \u2014 no orphaned rows."));
  out.push(bulletLead("Cloudinary image management:", "signed uploads with server-controlled public_id, server-side asset verification, file-type/size validation, max-image caps, duplicate prevention, cover-image lifecycle, reliable deletion via pending_deletion flag. 17/17 HTTP tests pass."));
  out.push(bulletLead("Maker-checker on payouts:", "enforced at the RPC level \u2014 approve_payout_request raises 'Cannot approve your own payout request' even if a landlord obtained finance.payout.review permission."));
  out.push(bulletLead("Booking state machine:", "landlord_check_in and landlord_check_out RPCs verify owns_property + status precondition inside FOR UPDATE row lock, insert check-in/out records, write status history, and audit. Landlord API cannot reach confirmed status \u2014 only the Paystack webhook can."));
  out.push(bulletLead("Concealment:", "every property-scoped route returns 404 (not 403) when access is denied \u2014 existence of another landlord's property is never leaked."));
  out.push(bulletLead("Test coverage:", "218+ HTTP integration checks across the landlord surface, including cross-landlord IDOR, mass-assignment rejection, balance enforcement, maker-checker, and Cloudinary upload/delete with real assets."));
  out.push(h2("13.3 Database Schema Completeness"));
  out.push(body("database.types.ts is regenerated (1472 lines) and includes all RPCs the API routes call: create_property_with_ownership, landlord_check_in, landlord_check_out, request_payout, respond_to_review, send_message, create_ticket, change_ticket_status, add_ticket_message, get_user_balance, log_audit_event. 67 migrations define the full schema. This is a stark contrast to the main branch where database.types.ts was missing 11+ tables. The rebuild branch has a reproducible schema."));
  out.push(h2("13.4 Auth Pages Now Exist"));
  out.push(body("src/app/(auth)/ contains login, register, forgot-password, verify-email, reset-password, and callback pages. The register page lets users self-select student/landlord/agent role. The login page calls homeRouteForRole(session.role) so a landlord lands at /landlord after sign-in. This was the single biggest blocker on main \u2014 it is now resolved."));
  return out;
}

function conclusions() {
  const out = [];
  out.push(h1("14. Conclusions & Prioritized Roadmap", { pageBreakBefore: true }));
  out.push(h2("14.1 Conclusion"));
  out.push(body("The rebuild/phase-2-db-reset branch has transformed the landlord frontend from a scaffolded shell into a working platform. The API layer (17.C) is Done \u2014 33 routes with exemplary authorization, RPC-based state machines, maker-checker on payouts, and comprehensive test coverage. The database schema is complete and reproducible (67 migrations, 1472-line typed schema). The auth flow works end-to-end. The dashboard overview is genuinely useful."));
  out.push(body("The gap is the UI layer. Eight landlord pages exist, but most are list-only \u2014 they consume read endpoints without exposing create/edit/action flows. The backing APIs for property creation, unit management, photo upload, check-in/check-out, payout requests, and agent appointment all exist but are unreachable from the UI. Two HIGH-severity bugs (D-1 agents column mismatch, D-2 profile page/API mismatch) affect runtime behavior. Eight nav items link to 404s."));
  out.push(bodyRuns([
    { text: "Estimated completion: ", bold: true },
    { text: "API layer 90%, UI layer 30%, overall landlord frontend approximately " },
    { text: "55%", bold: true },
    { text: " \u2014 up from 10% on main. The highest-leverage work is fixing the two P0 bugs and building the missing UIs that already have working APIs." },
  ]));
  out.push(h2("14.2 Prioritized Roadmap"));
  out.push(makeTable(
    ["Phase", "Priority", "Deliverables", "Unblocks", "Effort"],
    [
      ["1. Bug Fixes", "P0", "Fix D-1 (agents column scope); Fix D-2 (profile page/API contract); Fix D-3 (landlordVerified query); Fix D-4 (Add property button onClick)", "4.E; 4.A; 4.H", "S"],
      ["2. Property & Unit UI", "P1", "/landlord/properties/[id] edit page with facilities + photos + units tabs; /landlord/properties/[id]/units list + detail; wire create-property form; add submit-for-verification route + button", "4.B; 4.C; 4.D", "L"],
      ["3. Booking & Finance UI", "P1", "/landlord/bookings/[id] detail with check-in/out buttons; payouts page: add request button + overview cards; /landlord/transactions ledger page with CSV export", "4.F; 4.G", "M"],
      ["4. Verification & Agents UI", "P1", "/landlord/verification page; /landlord/agents page (list + create + approve/revoke); /landlord/bank-details page; /landlord/notifications page", "4.A; 4.E; 4.H", "M"],
      ["5. Cleanup & Polish", "P2", "Remove 8 orphan nav items or build pages; delete dead landlord-service.ts (D-6); tighten overview authorization (D-8); switch agent permissions (D-9); add verification gates (D-10); reconcile /staff vs /agents, /transactions vs /finance", "All", "S"],
    ],
    [14, 10, 46, 16, 14]
  ));
  out.push(new Paragraph({ spacing: { after: 200 }, children: [] }));
  out.push(h2("14.3 Critical Path"));
  out.push(bulletLead("Step 1:", "Fix D-1 (one-line column rename in agents route) and D-2 (profile page/API contract). These are runtime bugs blocking 4.E and 4.A."));
  out.push(bulletLead("Step 2:", "Wire the Add property button (D-4) and build the property edit page with photo/facility/unit tabs. This unblocks the core landlord workflow."));
  out.push(bulletLead("Step 3:", "Build the booking detail page with check-in/check-out buttons. This closes the booking management loop."));
  out.push(bulletLead("Step 4:", "Add the payout request form and financial overview cards. This closes the finance loop."));
  out.push(bulletLead("Step 5:", "Build the verification page and agents page. These close the remaining Partial areas."));
  out.push(body("After these five steps, all nine blueprint areas move to Done or near-Done. The backend is ready \u2014 the work is UI construction and bug fixes."));
  out.push(h2("14.4 Risk Notes"));
  out.push(bullet("D-1 is a runtime bug that will surface immediately when any landlord tries to use the agents feature. Fix it before any demo or release."));
  out.push(bullet("D-2 produces a 400 error on every profile PATCH. The profile page appears to work (it renders) but cannot save. Users will report data loss."));
  out.push(bullet("The 8 orphan nav items (D-5) create a poor user experience \u2014 clicking any of them shows a 404. At minimum, remove the links until the pages exist."));
  out.push(bullet("The dead landlord-service.ts (D-6) will confuse future developers who grep for landlord functions and find 1094 lines of code that references non-existent tables. Delete or rewrite it."));
  out.push(bullet("Verification status not gating any action (D-10) is a latent product risk. If the product requires verified landlords to publish or request payouts, the gate must be added. Confirm with the product owner."));
  return out;
}

function appendix() {
  const out = [];
  out.push(h1("Appendix A \u2014 Landlord File Inventory (rebuild branch)", { pageBreakBefore: true }));
  out.push(body("This appendix lists the key landlord-related files on the rebuild/phase-2-db-reset branch, grouped by category."));
  out.push(h2("A.1 Landlord Pages (8)"));
  out.push(bullet("src/app/(app)/landlord/page.tsx \u2014 dashboard overview"));
  out.push(bullet("src/app/(app)/landlord/properties/page.tsx \u2014 properties list (list-only)"));
  out.push(bullet("src/app/(app)/landlord/bookings/page.tsx \u2014 bookings list (list-only)"));
  out.push(bullet("src/app/(app)/landlord/payouts/page.tsx \u2014 payouts list (list-only)"));
  out.push(bullet("src/app/(app)/landlord/messages/page.tsx \u2014 messaging"));
  out.push(bullet("src/app/(app)/landlord/profile/page.tsx \u2014 profile (broken by D-2)"));
  out.push(bullet("src/app/(app)/landlord/reviews/page.tsx \u2014 reviews"));
  out.push(bullet("src/app/(app)/landlord/support/page.tsx \u2014 support tickets"));
  out.push(h2("A.2 Landlord API Routes (33)"));
  out.push(bullet("src/app/api/v1/landlord/overview/route.ts"));
  out.push(bullet("src/app/api/v1/landlord/profile/route.ts"));
  out.push(bullet("src/app/api/v1/landlord/verification-status/route.ts"));
  out.push(bullet("src/app/api/v1/landlord/documents/route.ts"));
  out.push(bullet("src/app/api/v1/landlord/properties/route.ts (GET, POST)"));
  out.push(bullet("src/app/api/v1/landlord/properties/[propertyId]/route.ts (GET, PATCH)"));
  out.push(bullet("src/app/api/v1/landlord/properties/[propertyId]/facilities/route.ts"));
  out.push(bullet("src/app/api/v1/landlord/properties/[propertyId]/images/route.ts + /register + /[imageId] (5 routes)"));
  out.push(bullet("src/app/api/v1/landlord/properties/[propertyId]/units/route.ts + /[unitId] + /images/* (7 routes)"));
  out.push(bullet("src/app/api/v1/landlord/bookings/route.ts + /[id] + /check-in + /check-out (4 routes)"));
  out.push(bullet("src/app/api/v1/landlord/agents/route.ts (broken D-1) + /[id]/approve + /[id]/revoke (3 routes)"));
  out.push(bullet("src/app/api/v1/landlord/finance/overview + /payouts + /ledger (3 routes)"));
  out.push(bullet("src/app/api/v1/landlord/conversations/route.ts + /[id]/messages (2 routes)"));
  out.push(bullet("src/app/api/v1/landlord/reviews/route.ts + /[id]/respond (2 routes)"));
  out.push(bullet("src/app/api/v1/landlord/support/tickets/route.ts + /[id] + /[id]/reopen + /[id]/messages (4 routes)"));
  out.push(h2("A.3 Auth Pages"));
  out.push(bullet("src/app/(auth)/login/page.tsx"));
  out.push(bullet("src/app/(auth)/register/page.tsx (role selection: student/landlord/agent)"));
  out.push(bullet("src/app/(auth)/forgot-password/page.tsx"));
  out.push(bullet("src/app/(auth)/verify-email/page.tsx"));
  out.push(bullet("src/app/(auth)/reset-password/page.tsx"));
  out.push(bullet("src/app/(auth)/callback/page.tsx"));
  out.push(h2("A.4 Library & Security"));
  out.push(bullet("src/lib/auth/authorization.ts \u2014 typed server-only authorization helpers (296 lines)"));
  out.push(bullet("src/lib/auth/permissions.ts \u2014 roleNavGroups('landlord') emits 18 nav items"));
  out.push(bullet("src/lib/auth/auth-context.tsx \u2014 useRequireRole() hook"));
  out.push(bullet("src/lib/supabase/landlord-service.ts \u2014 DEAD CODE (1094 lines, references non-existent tables) \u2014 see D-6"));
  out.push(bullet("src/lib/supabase/server.ts \u2014 createTypedClient (server Supabase with cookies)"));
  out.push(bullet("src/lib/supabase/database.types.ts \u2014 regenerated, 1472 lines, complete"));
  out.push(bullet("src/lib/cloudinary/server.ts \u2014 signed upload params + asset verification"));
  out.push(h2("A.5 Design Documents"));
  out.push(bullet("docs/rebuild/17-landlord-api-design.md \u2014 landlord API design spec"));
  out.push(bullet("docs/rebuild/18-landlord-security-closure.md \u2014 landlord security closure"));
  out.push(bullet("docs/rebuild/04-identity-and-authorization.md \u2014 RBAC architecture"));
  out.push(bullet("docs/rebuild/08-implementation-progress.md \u2014 phased progress tracker"));
  out.push(bullet("docs/rebuild/15-api-architecture-and-authorization.md \u2014 API auth model"));
  out.push(h2("A.6 Migrations (landlord-relevant)"));
  out.push(bullet("supabase/migrations/0002_landlord_agent_profiles.sql \u2014 landlord_profiles table"));
  out.push(bullet("supabase/migrations/0004_properties_units.sql \u2014 properties, units, ownerships, facilities, images"));
  out.push(bullet("supabase/migrations/0005_property_agent_assignments.sql \u2014 agent assignments (scope column)"));
  out.push(bullet("supabase/migrations/0006_verification_cases.sql \u2014 verification workflow"));
  out.push(bullet("supabase/migrations/0010_roles_permissions_seed.sql \u2014 10 roles + 55 permissions"));
  out.push(bullet("supabase/migrations/0024_create_property_with_ownership_rpc.sql \u2014 atomic property creation"));
  out.push(bullet("supabase/migrations/0031_0032_booking_engine.sql \u2014 bookings + check-in/out RPCs"));
  out.push(bullet("supabase/migrations/0036_0037_finance.sql \u2014 ledger + payouts + maker-checker RPCs"));
  out.push(bullet("supabase/migrations/0050_messaging_reviews.sql \u2014 conversations + reviews"));
  out.push(bullet("supabase/migrations/0054_support_tickets.sql \u2014 support ticket workflow"));
  out.push(h2("A.7 Test Scripts"));
  out.push(bullet("scripts/tests/http-landlord-api.test.ts \u2014 20 checks: auth boundaries, property CRUD, unit CRUD, ownership integrity"));
  out.push(bullet("scripts/tests/http-landlord-images.test.ts \u2014 17 checks: Cloudinary upload, cross-landlord denial, SVG rejection, cover management"));
  out.push(bullet("scripts/tests/run-landlord-tests.sh \u2014 boots next dev on port 3001, runs the API tests"));
  out.push(bullet("scripts/tests/http-finance-api.test.ts \u2014 finance overview, payout request, self-approval prevention"));
  out.push(bullet("scripts/tests/http-booking-api.test.ts \u2014 booking lifecycle"));
  out.push(bullet("scripts/tests/http-phase10.test.ts \u2014 landlord reviews"));
  out.push(bullet("scripts/tests/http-phase11.test.ts \u2014 support tickets"));
  return out;
}

// =================== Footer / Header / TOC ===================
function bodyFooter() {
  return new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, color: "808080", font: { ascii: "Calibri" } })] })] });
}
function bodyHeader() {
  return new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: "NetLodge Landlord Frontend Audit V2", size: 18, color: "808080", font: { ascii: "Calibri" } })] })] });
}
function tocSection() {
  return [
    new Paragraph({ spacing: { before: 200, after: 240 }, alignment: AlignmentType.CENTER, children: [new TextRun({ text: "Table of Contents", size: 32, bold: true, color: P.primary, font: { ascii: "Calibri", eastAsia: "SimHei" } })] }),
    new TableOfContents("Table of Contents", { hyperlink: true, headingStyleRange: "1-3" }),
    new Paragraph({ spacing: { before: 200 }, alignment: AlignmentType.CENTER, children: [new TextRun({ text: "Right-click the table above and choose 'Update Field' to refresh page numbers.", size: 18, italics: true, color: P.secondary, font: { ascii: "Calibri" } })] }),
  ];
}

// =================== Assembly ===================
const bodyChildren = [
  ...execSummary(),
  ...scopeMethod(),
  ...headlineMatrix(),
  ...section4A(),
  ...section4B(),
  ...section4C(),
  ...section4D(),
  ...section4E(),
  ...section4F(),
  ...section4G(),
  ...section4H(),
  ...section17C(),
  ...crossCutting(),
  ...conclusions(),
  ...appendix(),
];

const doc = new Document({
  creator: "Z.ai Code Audit",
  title: "NetLodge Landlord Frontend UI/UX Audit V2",
  description: "Audit of NetLodge landlord frontend on rebuild/phase-2-db-reset branch",
  styles: {
    default: {
      document: { run: { font: { ascii: "Calibri", eastAsia: "SimSun" }, size: 22, color: P.body }, paragraph: { spacing: { line: 312 } } },
      heading1: { run: { font: { ascii: "Calibri", eastAsia: "SimHei" }, size: 32, bold: true, color: P.primary }, paragraph: { spacing: { before: 400, after: 160 } } },
      heading2: { run: { font: { ascii: "Calibri", eastAsia: "SimHei" }, size: 28, bold: true, color: P.primary }, paragraph: { spacing: { before: 320, after: 120 } } },
      heading3: { run: { font: { ascii: "Calibri", eastAsia: "SimHei" }, size: 24, bold: true, color: P.primary }, paragraph: { spacing: { before: 240, after: 100 } } },
    },
  },
  sections: [
    { properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 0, bottom: 0, left: 0, right: 0 } } }, children: buildCover() },
    { properties: { type: SectionType.NEXT_PAGE, page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, bottom: 1440, left: 1701, right: 1417 }, pageNumbers: { start: 1, formatType: NumberFormat.UPPER_ROMAN } } }, headers: { default: bodyHeader() }, footers: { default: bodyFooter() }, children: tocSection() },
    { properties: { type: SectionType.NEXT_PAGE, page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, bottom: 1440, left: 1701, right: 1417 }, pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL } } }, headers: { default: bodyHeader() }, footers: { default: bodyFooter() }, children: bodyChildren },
  ],
});

const outDir = "/home/z/my-project/download";
const outPath = path.join(outDir, "netlodge-landlord-frontend-audit.docx");
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
Packer.toBuffer(doc).then(buf => { fs.writeFileSync(outPath, buf); console.log("OK wrote", outPath, "(" + buf.length + " bytes)"); }).catch(err => { console.error("FAIL", err); process.exit(1); });
