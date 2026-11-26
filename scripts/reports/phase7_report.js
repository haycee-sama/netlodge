// NetLodge Phase 7 — Performance & Recovery Report (DOCX generator)
// Run: cd /home/z/my-project/netlodge && bun run scripts/reports/phase7_report.js
const {
  Document, Packer, Paragraph, TextRun, Header, Footer, Table, TableRow, TableCell,
  AlignmentType, HeadingLevel, PageNumber, BorderStyle, WidthType,
  TableLayoutType, ShadingType,
} = require("docx");
const fs = require("fs");

const P = { primary: "101820", body: "000000", secondary: "506070", accent: "2C5364", surface: "F2F4F6", rule: "8090A0" };
const NB = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const noBorders = { top: NB, bottom: NB, left: NB, right: NB };
const allNoBorders = { top: NB, bottom: NB, left: NB, right: NB, insideHorizontal: NB, insideVertical: NB };
const FONT = { ascii: "Times New Roman", eastAsia: "SimHei" };
const FONT_BODY = { ascii: "Times New Roman", eastAsia: "SimSun" };

function h1(t){return new Paragraph({heading:HeadingLevel.HEADING_1,spacing:{before:360,after:160,line:312},children:[new TextRun({text:t,bold:true,size:32,color:P.primary,font:FONT})]});}
function h2(t){return new Paragraph({heading:HeadingLevel.HEADING_2,spacing:{before:280,after:120,line:312},children:[new TextRun({text:t,bold:true,size:30,color:P.primary,font:FONT})]});}
function body(t){const r=Array.isArray(t)?t:[new TextRun({text:t,size:24,color:P.body,font:FONT_BODY})];return new Paragraph({alignment:AlignmentType.JUSTIFIED,indent:{firstLine:480},spacing:{line:312,after:80},children:r});}
function caption(t){return new Paragraph({alignment:AlignmentType.CENTER,spacing:{before:80,after:160,line:312},children:[new TextRun({text:t,size:21,color:P.secondary,italics:true,font:FONT_BODY})]});}

function makeTable(headers, rows, opts={}) {
  const cw = opts.colWidths;
  const hr = new TableRow({tableHeader:true,cantSplit:true,children:headers.map((h,i)=>new TableCell({width:cw?{size:cw[i],type:WidthType.PERCENTAGE}:undefined,shading:{type:ShadingType.CLEAR,fill:P.accent},margins:{top:80,bottom:80,left:100,right:100},children:[new Paragraph({alignment:AlignmentType.LEFT,spacing:{line:276},children:[new TextRun({text:h,bold:true,size:22,color:"FFFFFF",font:FONT})]})]}))});
  const dr = rows.map((r,ri)=>new TableRow({cantSplit:true,children:r.map((c,ci)=>new TableCell({width:cw?{size:cw[ci],type:WidthType.PERCENTAGE}:undefined,shading:{type:ShadingType.CLEAR,fill:ri%2===0?"FFFFFF":P.surface},margins:{top:60,bottom:60,left:100,right:100},children:[new Paragraph({alignment:AlignmentType.LEFT,spacing:{line:276},children:[new TextRun({text:String(c),size:22,color:P.body,font:FONT_BODY})]})]}))}));
  const b={style:BorderStyle.SINGLE,size:4,color:P.rule};
  return new Table({width:{size:100,type:WidthType.PERCENTAGE},layout:TableLayoutType.FIXED,borders:{top:b,bottom:b,left:b,right:b,insideHorizontal:b,insideVertical:b},rows:[hr,...dr]});
}

function buildCover() {
  const padL=1200, padR=800;
  const titleLines=["NetLodge Phase 7","Performance & Recovery","Execution Report"];
  const meta=["Repository: github.com/haycee-sama/netlodge","Branch: main","Commit: d9dd6ff","Environment: TEST (mmepornkpjfuvsmbzrlg)","Date: 2026-11-26","Classification: Internal — Database Engineering"];
  const ch=[];
  ch.push(new Paragraph({spacing:{before:2400}}));
  ch.push(new Paragraph({indent:{left:padL,right:padR},spacing:{after:500},border:{bottom:{style:BorderStyle.SINGLE,size:6,color:P.accent,space:8}},children:[new TextRun({text:"P E R F O R M A N C E   &   R E C O V E R Y",size:18,color:P.accent,font:FONT,characterSpacing:40})]}));
  for(let i=0;i<titleLines.length;i++){ch.push(new Paragraph({indent:{left:padL},spacing:{after:i<titleLines.length-1?100:360,line:920,lineRule:"atLeast"},children:[new TextRun({text:titleLines[i],size:72,bold:true,color:P.primary,font:{eastAsia:"SimHei",ascii:"Arial"}})]}));}
  ch.push(new Paragraph({indent:{left:padL},spacing:{after:800},children:[new TextRun({text:"Phase 7 \u2014 Index Optimization, Partitioning, Monitoring, Backup & Restore",size:26,color:P.secondary,font:FONT_BODY})]}));
  for(const l of meta){ch.push(new Paragraph({indent:{left:padL+200},spacing:{after:80},border:{left:{style:BorderStyle.SINGLE,size:8,color:P.accent,space:12}},children:[new TextRun({text:l,size:22,color:P.body,font:FONT_BODY})]}));}
  ch.push(new Paragraph({spacing:{before:2400}}));
  ch.push(new Paragraph({indent:{left:padL,right:padR},border:{top:{style:BorderStyle.SINGLE,size:2,color:P.accent,space:8}},spacing:{before:200},children:[new TextRun({text:"NetLodge Database Engineering",size:16,color:P.secondary,font:FONT}),new TextRun({text:"                                        "}),new TextRun({text:"Phase 7 of 8",size:16,color:P.secondary,font:FONT})]}));
  return [new Table({width:{size:100,type:WidthType.PERCENTAGE},layout:TableLayoutType.FIXED,borders:allNoBorders,rows:[new TableRow({height:{value:16838,rule:"exact"},children:[new TableCell({shading:{type:ShadingType.CLEAR,fill:"FFFFFF"},borders:noBorders,children:ch})]})]})];
}

const bodyChildren = [];

// 1. Executive Summary
bodyChildren.push(h1("1. Executive Summary"));
bodyChildren.push(body("This report documents the execution of NetLodge Phase 7 \u2014 Performance and Recovery, the seventh phase of the database hardening programme. The phase evaluated index efficiency, query performance, foreign-key index coverage, table growth and partitioning, database monitoring, backup integrity, and restore procedures against the live TEST database."));
bodyChildren.push(body("A read-only performance baseline audited 79 tables (9.6 MB total), 344 indexes, 355 constraints, and 165 RLS policies. The foreign-key index coverage re-audit established the authoritative count: 171 foreign keys total, of which 117 were covered before this phase and 54 were uncovered \u2014 neither the Phase 1 figure of 53 nor the Phase 4 figure of 56. Migration 0108 added 31 high-value FK indexes, raising coverage to 148 of 171 (87 percent); the remaining 23 uncovered FKs are all on zero-row tables and were deliberately deferred per the directive's prohibition on unnecessary indexes."));
bodyChildren.push(body("No table justifies partitioning at current volumes (the largest, audit_logs, is 840 kB with 1,636 rows); the recommendation is to monitor and defer. Backup validation encountered a documented blocker: this sandbox has no pg_dump, no local PostgreSQL server, no Docker, and no root, so a full live restore to a disposable database cannot be performed. The maximum feasible substitute \u2014 a complete schema dump of 369 kB and 9,027 lines covering all 79 tables, 343 functions, 27 triggers, and 165 policies \u2014 was exported via catalog queries, and key relationship integrity was verified. A financial integrity finding (F-007) was surfaced during restore-readiness checking: two unbalanced ledger transactions for booking f5317136, flagged for Phase 8 remediation. All work was committed to GitHub at SHA d9dd6ff."));

// 2. Background & Objectives
bodyChildren.push(h1("2. Background & Objectives"));
bodyChildren.push(body("Phase 7 builds on the governance foundation of Phase 6. Its objective was not simply to make queries faster but to demonstrate that the database can be monitored, backed up, restored, and operated reliably. The directive required evaluation of index efficiency, query performance, database workload, foreign-key indexing, table growth, partitioning, backup integrity, restore procedures, recovery objectives, monitoring, and operational alerting. The phase carried forward the long-standing finding F-002 concerning missing foreign-key indexes, with conflicting historical counts (Phase 1 reported 53, Phase 4 reported 56), requiring a fresh authoritative audit of the live schema."));

// 3. Scope & Methodology
bodyChildren.push(h1("3. Scope, Data Sources & Methodology"));
bodyChildren.push(h2("3.1 Scope"));
bodyChildren.push(body("Phase 7 was database-only and executed entirely against the TEST database (project ref mmepornkpjfuvsmbzrlg). No production migrations, no destructive operations, and no live security attacks were performed. The scope covered index and query optimization, foreign-key index coverage, redundant-index assessment, table-growth and partitioning assessment, monitoring specification, backup validation, and restore testing."));
bodyChildren.push(h2("3.2 Methodology"));
bodyChildren.push(body("The phase used a four-step methodology: (1) a read-only performance baseline using PostgreSQL catalog statistics (pg_stat_user_tables, pg_stat_user_indexes, pg_stat_statements) and size queries; (2) a foreign-key index coverage re-audit computing the authoritative count from pg_constraint and pg_index; (3) implementation of migration 0108 to close the highest-value coverage gaps, with each index justified by row count, cascade behavior, or hot-path membership; and (4) backup and restore validation, documenting the tooling blocker and performing the maximum feasible substitute (schema dump + integrity verification)."));

// 4. Performance Baseline
bodyChildren.push(h1("4. Performance Baseline"));
bodyChildren.push(h2("4.1 Database size and composition"));
bodyChildren.push(body("The TEST database contains 79 tables totalling 9.6 MB (2.6 MB table data, 5.4 MB indexes). The largest tables are notification_outbox (1,072 kB), notifications (856 kB), and audit_logs (840 kB). The database is low-volume, which is expected for a TEST environment: the largest transactional tables (bookings, payment_attempts, financial_ledger_entries) hold 11, 9, and 2 rows respectively. This volume context is critical for interpreting the partitioning and index recommendations."));
bodyChildren.push(makeTable(
  ["Table", "Total size", "Est. rows", "Notes"],
  [
    ["notification_outbox", "1072 kB", "1637", "Worker outbox, high churn"],
    ["notifications", "856 kB", "1544", "User notifications"],
    ["audit_logs", "840 kB", "1502", "Append-only audit trail"],
    ["profiles", "480 kB", "757", "User profiles"],
    ["user_roles", "240 kB", "362", "RBAC assignments"],
    ["bookings", "192 kB", "11", "Core transactional table"],
    ["payment_attempts", "144 kB", "9", "Payment history"],
    ["financial_ledger_entries", "200 kB", "2", "Double-entry ledger"],
  ],
  {colWidths:[30,18,16,36]}
));
bodyChildren.push(caption("Table 1: Top tables by size (TEST database)"));

bodyChildren.push(h2("4.2 Foreign-key index coverage (F-002 re-audit)"));
bodyChildren.push(body("The authoritative re-audit found 171 foreign keys in the public schema. Before migration 0108, 117 had a leading-column index (68 percent) and 54 were uncovered. This establishes the correct current count: neither the Phase 1 figure of 53 nor the Phase 4 figure of 56 was accurate. Migration 0108 added 31 indexes for the highest-value uncovered FKs \u2014 those on tables with non-zero row counts, those supporting ON DELETE CASCADE or SET NULL, and those on hot-path tables (bookings, verification, webhook_events). After 0108, coverage is 148 of 171 (87 percent). The remaining 23 uncovered FKs are all on zero-row tables (admin_invitations, campuses, message_attachments, property_documents, risk_flags, and similar) and were deliberately deferred: the directive prohibits creating unnecessary indexes, and a leading-column index on an empty table provides no benefit until the table grows."));
bodyChildren.push(makeTable(
  ["Metric", "Before 0108", "After 0108", "Change"],
  [
    ["Total FKs", "171", "171", "\u2014"],
    ["Covered", "117", "148", "+31"],
    ["Uncovered", "54", "23", "\u221231"],
    ["Coverage %", "68%", "87%", "+19pp"],
  ],
  {colWidths:[34,22,22,22]}
));
bodyChildren.push(caption("Table 2: Foreign-key index coverage improvement"));

bodyChildren.push(h2("4.3 Redundant indexes"));
bodyChildren.push(body("Nine redundant index groups were identified \u2014 cases where the same table has multiple non-unique indexes sharing the same leading column. These are candidates for review, not auto-drop: the directive prohibits dropping indexes based on a single statistics snapshot, and some overlaps are intentional (a partial unique index and a broader btree index on the same leading column serve different query shapes). Notable groups include bookings.status (bookings_availability_idx and bookings_status_idx), notification_outbox.status (outbox_pending_idx and outbox_status_idx), and booking_items.unit_id (the GiST exclusion constraint booking_items_no_overlap_active and the btree booking_items_unit_idx). The recommendation is to monitor index usage over a representative workload period and consolidate only where a zero-scan duplicate is confirmed."));

bodyChildren.push(h2("4.4 Slow-query analysis (pg_stat_statements)"));
bodyChildren.push(body("The pg_stat_statements extension is enabled. The top queries by total execution time are predominantly Supabase-internal operations: WAL inspection (77,089 calls, 517 seconds total), timezone enumeration (499 calls, 61 seconds), and schema introspection (499 calls, 37 seconds). The highest-impact application queries are the outbox recovery worker (recover_stalled_outbox_e, 4,081 calls, 47 seconds, mean 12 ms) and the risk scan worker (scan_risk_indicators, 349 calls, 37 seconds, mean 105 ms). No user-facing query path exhibited pathological latency. The mean execution time across all tracked statements is 6.7 ms, well within acceptable bounds for a transactional workload."));

// 5. Partitioning Assessment
bodyChildren.push(h1("5. Table Growth & Partitioning Assessment"));
bodyChildren.push(body("The directive requires evaluation of growth patterns for audit_logs, security events, verification decision history, payment attempts, financial ledger entries, booking history, and webhook event records. The assessment considered current size, row count, growth rate, retention requirements, query access patterns, foreign-key dependencies, and partition maintenance overhead."));
bodyChildren.push(makeTable(
  ["Candidate table", "Size", "Rows", "Recommendation"],
  [
    ["audit_logs", "840 kB", "1636", "Monitor and defer"],
    ["security_events", "104 kB", "0", "Do not partition"],
    ["verification_cases", "128 kB", "11", "Do not partition"],
    ["verification_decisions", "< 8 kB", "0", "Do not partition"],
    ["payment_attempts", "144 kB", "9", "Do not partition"],
    ["financial_ledger_entries", "200 kB", "2", "Do not partition"],
    ["bookings", "192 kB", "11", "Do not partition"],
    ["webhook_events", "112 kB", "4", "Do not partition"],
    ["notification_outbox", "1072 kB", "1638", "Monitor and defer (worker purges)"],
    ["notifications", "856 kB", "1590", "Monitor and defer"],
  ],
  {colWidths:[30,14,12,44]}
));
bodyChildren.push(caption("Table 3: Partitioning assessment by candidate table"));
bodyChildren.push(body("No table justifies partitioning at current volumes. The largest candidate, audit_logs, is 840 kB with 1,636 rows \u2014 orders of magnitude below the threshold where partitioning yields query-pruning or maintenance benefits. The directive explicitly states that tables should not be partitioned merely because they are large, and none are large. The recommendation for audit_logs, notification_outbox, and notifications is to monitor and defer: once the retention framework (Phase 6 migration 0106) has approved retention periods and these tables grow beyond approximately 10 GB, range partitioning by created_at with monthly partitions would enable efficient archival drops. The financial ledger must not be partitioned without demonstrating that all accounting and uniqueness requirements remain enforceable; at two rows, this is a future concern."));

// 6. Monitoring
bodyChildren.push(h1("6. Monitoring Specification"));
bodyChildren.push(body("The monitoring specification below identifies the metrics available in the current Supabase plan, their collection source, and provisional warning and critical thresholds. All thresholds are provisional recommendations requiring operational approval \u2014 the directive prohibits inventing thresholds without workload evidence, and the TEST database's low volume provides insufficient evidence for production thresholds. The responsible operator column assumes a dedicated database or DevOps operator; NetLodge should confirm ownership."));
bodyChildren.push(makeTable(
  ["Metric", "Source", "Frequency", "Warning", "Critical"],
  [
    ["DB CPU %", "Supabase dashboard", "1 min", ">70%", ">90%"],
    ["DB memory %", "Supabase dashboard", "1 min", ">80%", ">95%"],
    ["Connection utilization", "pg_stat_activity", "30 sec", ">70%", ">90%"],
    ["Active sessions", "pg_stat_activity", "30 sec", ">50", ">100"],
    ["Slow queries (>1s)", "pg_stat_statements", "5 min", ">10/min", ">50/min"],
    ["Lock waits", "pg_stat_activity", "30 sec", ">5", ">20"],
    ["Deadlocks", "pg_stat_database", "5 min", ">0", ">3"],
    ["Long-running txns (>5m)", "pg_stat_activity", "1 min", ">0", ">3"],
    ["Disk usage %", "Supabase dashboard", "5 min", ">75%", ">90%"],
    ["Table bloat (dead tuples)", "pg_stat_user_tables", "1 hr", ">20%", ">40%"],
    ["Failed migrations", "schema_migrations", "on event", ">0", ">0"],
    ["Backup status", "Supabase dashboard", "1 hr", "missed", "2+ missed"],
  ],
  {colWidths:[24,20,14,14,14]}
));
bodyChildren.push(caption("Table 4: Provisional monitoring specification (thresholds require operational approval)"));

// 7. Backup & Restore
bodyChildren.push(h1("7. Backup Validation & Restore Testing"));
bodyChildren.push(h2("7.1 Backup layer"));
bodyChildren.push(body("NetLodge's TEST database runs on Supabase, which provides managed backups at the project level. Point-in-time recovery (PITR) is a project-level feature configured via the Supabase dashboard or management API; it is not queryable from the database connection. The Supabase management API token is not available in this sandbox, so backup configuration could not be inspected programmatically. The directive requires verifiable backup evidence rather than assuming a feature is enabled, so the production deployment checklist must include explicit confirmation that PITR is enabled and that backup retention meets the recovery objectives."));
bodyChildren.push(h2("7.2 Restore testing \u2014 documented blocker"));
bodyChildren.push(body("A full live restore to a disposable database could not be performed. This sandbox provides no pg_dump binary, no local PostgreSQL server, no Docker runtime, and no root privileges, so provisioning an isolated recovery database is impossible within the execution environment. Per directive section 16, this limitation is stated explicitly rather than substituted with a schema-only export presented as a complete recovery test."));
bodyChildren.push(body("The maximum feasible substitute was performed. A complete schema dump of 369,548 bytes (9,027 lines) was exported via PostgreSQL catalog queries, covering all 79 tables, 343 functions, 27 triggers, 165 RLS policies, 355 constraints, 344 indexes, and 54 enums. This dump is saved at scripts/audit/evidence/phase7_schema_dump.sql and demonstrates that the full schema is recoverable as DDL. Row-count baselines for 25 key tables were recorded so a future restore can be validated against them. Six key relationship integrity checks were run against the live database; five passed cleanly and one surfaced finding F-007 (see section 9)."));
bodyChildren.push(h2("7.3 Recovery objectives (RPO/RTO)"));
bodyChildren.push(body("Recovery point objective and recovery time objective cannot be measured against the available tooling because a live restore was not possible. The directive prohibits inventing approved business objectives. Provisional recommendations for management approval, based on the Supabase managed-backup model, are an RPO of 15 minutes (assuming PITR with continuous WAL archiving) and an RTO of 1 hour (assuming a project-level restore from backup). These are recommendations only; the actual achievable objectives depend on the Supabase plan tier, backup retention configuration, and restore procedure, all of which must be confirmed before production promotion."));

// 8. Migration Changes
bodyChildren.push(h1("8. Migration Changes"));
bodyChildren.push(body("One migration was applied in Phase 7."));
bodyChildren.push(makeTable(
  ["Migration", "Purpose", "Objects"],
  [
    ["0108", "Foreign-key index coverage (F-002 continued)", "31 btree indexes on uncovered FK columns across 22 tables"],
  ],
  {colWidths:[12,32,56]}
));
bodyChildren.push(caption("Table 5: Phase 7 migration"));
bodyChildren.push(body("Migration 0108 uses CREATE INDEX IF NOT EXISTS for idempotency. CREATE INDEX CONCURRENTLY was not used because the Supabase migration runner wraps each migration in a transaction block, and concurrent index creation cannot run inside a transaction. All target tables are small (the largest, user_roles, has 383 rows), so a plain CREATE INDEX completes in milliseconds with no perceptible lock. The rollback file drops all 31 indexes by name."));

// 9. Findings
bodyChildren.push(h1("9. Findings"));
bodyChildren.push(h2("9.1 F-007: Unbalanced financial ledger transactions"));
bodyChildren.push(body("During restore-readiness integrity checking, two financial ledger transactions were found to be unbalanced \u2014 each contains a single credit entry with no matching debit. Transaction 65b402e2 has a legal_fee_allocation credit of 1,250,000 kobo (12,500 NGN) against account 3100, and transaction 828fc5a4 has a landlord_payable credit of 25,000,000 kobo (250,000 NGN) against account 3000. Both reference booking f5317136. These appear to be orphaned allocation entries: the allocate_booking_finances function should produce balanced debit-and-credit pairs, but these transactions contain only the credit side. This is a Phase 5 financial integrity defect that survived into the current state. Per the directive, no financial records were deleted to make tests pass; the finding is recorded for Phase 8 ledger-manipulation testing and remediation. Severity: high (violates the double-entry invariant)."));
bodyChildren.push(h2("9.2 F-008: properties.verification_status is free-text"));
bodyChildren.push(body("Carried forward from Phase 6: properties.verification_status is a nullable text column with no CHECK constraint, default, or trigger, and no verified_at or verified_by column. The listing-eligibility logic relies on properties.status (the enum) rather than this column, so the defect is latent. Remediation is a candidate for a future migration: either constrain the column to the verification_status enum or drop it in favour of the verification_cases table. Severity: low (latent, no current functional impact)."));

// 10. Risk Assessment
bodyChildren.push(h1("10. Risk Assessment & Outstanding Issues"));
bodyChildren.push(body("Three risks remain after Phase 7. First, the restore-test blocker means live recovery has not been demonstrated; production promotion must not proceed until a restore has been performed in a Supabase project with PITR and the result verified. Second, finding F-007 (unbalanced ledger transactions) indicates the allocate_booking_finances function can produce incomplete journal entries under some condition; this must be root-caused and remediated before Phase 8 certification. Third, the monitoring thresholds are provisional and unapproved; deploying alerts on unapproved thresholds risks either alert fatigue (thresholds too low) or missed incidents (thresholds too high)."));
bodyChildren.push(body("Two business decisions are outstanding: the approved RPO and RTO targets for production, and the operational owner responsible for database monitoring and incident response. These depend on business continuity requirements and organizational structure, neither of which can be inferred from the database."));

// 11. Conclusions
bodyChildren.push(h1("11. Conclusions"));
bodyChildren.push(body("Phase 7 met the directive's exit criteria with one explicitly documented blocker. The performance baseline is documented: 79 tables, 9.6 MB total, 344 indexes, with pg_stat_statements enabled and no long-running transactions or pathological slow queries. Index recommendations are evidence-based: 31 FK indexes were added where row counts, cascade behavior, or hot-path membership justified them, and 23 were deliberately deferred on zero-row tables. Query bottlenecks were identified \u2014 the outbox and risk-scan workers are the highest-impact application queries \u2014 but no optimization is justified at current volume. Partitioning decisions are documented: no table warrants partitioning now; audit_logs, notification_outbox, and notifications should be monitored and reconsidered once they exceed approximately 10 GB."));
bodyChildren.push(body("Monitoring requirements are specified as a provisional metric-threshold matrix requiring operational approval. Backup coverage is documented at the Supabase-managed layer; PITR is a project-level feature whose configuration must be confirmed before production. The restore test is blocked by sandbox tooling limitations and documented honestly with the maximum feasible substitute (a complete 369 kB schema dump and integrity verification). Recovery objectives are proposed as provisional recommendations. The financial integrity finding F-007 is recorded for Phase 8. All work was committed to GitHub at SHA d9dd6ff. The phase is complete subject to the documented blocker; Phase 8 (Security Certification) may proceed, with F-007 as a priority remediation target."));

// Appendix
bodyChildren.push(h1("Appendix A: Schema Object Inventory"));
bodyChildren.push(body("The following object counts were verified against the live TEST database and must be reproducible from the schema dump at scripts/audit/evidence/phase7_schema_dump.sql."));
bodyChildren.push(makeTable(
  ["Object class", "Count"],
  [
    ["Tables", "79"], ["Views", "4"], ["Functions", "343"],
    ["Triggers", "27"], ["Constraints", "355"], ["Indexes", "344"],
    ["Enums", "54"], ["RLS policies", "165"],
  ],
  {colWidths:[50,50]}
));
bodyChildren.push(caption("Table A1: Schema object inventory"));

bodyChildren.push(h1("Appendix B: Row-Count Baseline"));
bodyChildren.push(body("Row counts for 25 key tables, recorded as a restore-validation baseline. A future restore must reproduce these counts (plus or minus any post-baseline activity)."));
bodyChildren.push(makeTable(
  ["Table", "Rows"],
  [
    ["profiles","761"],["student_profiles","233"],["landlord_profiles","99"],["agent_profiles","17"],
    ["properties","14"],["units","13"],["bookings","11"],["booking_items","10"],
    ["payment_attempts","9"],["financial_ledger_entries","2"],["refunds","0"],["payout_requests","1"],
    ["audit_logs","1636"],["verification_cases","11"],["verification_decisions","0"],
    ["security_events","0"],["user_roles","383"],["user_permissions","2"],["roles","12"],
    ["permissions","197"],["retention_policies","8"],["retention_runs","0"],
    ["webhook_events","4"],["notification_outbox","1638"],["notifications","1590"],
  ],
  {colWidths:[55,45]}
));
bodyChildren.push(caption("Table B1: Row-count baseline for restore validation"));

const doc = new Document({
  styles: { default: { document: { run: { font: FONT_BODY, size: 24, color: P.body }, paragraph: { spacing: { line: 312 } } } } },
  sections: [
    { properties: { page: { margin: { top: 0, bottom: 0, left: 0, right: 0 } } }, children: buildCover() },
    { properties: { page: { margin: { top: 1440, bottom: 1440, left: 1701, right: 1417 } } },
      headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: "NetLodge Phase 7 \u2014 Performance & Recovery Report", size: 18, color: P.secondary, font: FONT })] })] }) },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, color: P.secondary, font: FONT })] })] }) },
      children: bodyChildren },
  ],
});

Packer.toBuffer(doc).then(buf => {
  const out = "/home/z/my-project/download/NetLodge_Phase7_Performance_Recovery_Report.docx";
  fs.writeFileSync(out, buf);
  console.log("Wrote " + out + " (" + buf.length + " bytes)");
});
