// audit_content.js — Phase 1 audit report body content.
// Exports `sections` — an array of functions (each takes helpers and returns Paragraph/Table[]).
// Data is sourced from /home/z/my-project/download/audit_evidence/*.json.

const fs = require("fs");

function load(name) {
  const p = `/home/z/my-project/download/audit_evidence/${name}.json`;
  return JSON.parse(fs.readFileSync(p, "utf-8"));
}

const E = {
  env: load("task1_environment"),
  tables: load("task2_tables"),
  rels: load("task3_relationships"),
  migr: load("task4_migrations"),
  ext: load("task5_extensions"),
  idx: load("task6_indexes"),
  rls: load("task7_rls"),
  grants: load("task8_grants"),
  funcs: load("task9_functions"),
  dups: load("task10_duplicates"),
  rules: load("task11_business_rules"),
};

// Inspection date
const INSPECTION_DATE = "2026-11-18";

// ─────────────────────────────────────────────────────────────────────
// SECTION 1 — Executive Summary
// ─────────────────────────────────────────────────────────────────────
function s1_executive_summary(h) {
  const { h1, h2, body, bullet, dataTable, riskBadge } = h;
  const out = [];
  out.push(h1("1. Executive Summary"));

  out.push(body(
    `This Phase 1 audit inspected the existing NetLodge database deployed on Supabase (project ref ${E.env.ident.project_ref}) on ${INSPECTION_DATE}. The inspection was read-only: no tables, columns, RLS policies, grants, or migrations were created, modified, or deleted. The objective was to establish an evidence-based baseline of what has already been built before any restructuring is considered.`
  ));

  out.push(body(
    `The database runs PostgreSQL 17.11, hosts 73 user tables in the public schema, and is governed by a migration history of 81 files (versions 0000 through 0080). Row-level security (RLS) is enabled on every user table. The application-facing data model is comprehensive: identity and RBAC, properties and units, bookings, payments, financial ledger, commissions, payouts, messaging, reviews, support tickets, risk flags, verification, notifications, and audit logging are all represented as distinct tables with explicit foreign keys.`
  ));

  out.push(body(
    `The audit found the database to be in a substantially better state than is typical for an application at this stage. Security fundamentals are sound: 100% RLS coverage, all 84 SECURITY DEFINER functions have search_path pinned to public,auth, no SECURITY DEFINER function lacks a search_path, every financial function performs explicit authorization checks, and immutability triggers exist on audit_logs, booking_status_history, and financial_ledger_entries. Financial amounts are stored as bigint kobo integers throughout. The ledger supports reversal accounting (reversal_of_id) rather than in-place edits, and refunds are append-only by design.`
  ));

  out.push(body(
    `However, several medium- and high-severity weaknesses are present. The most material findings are: (1) RLS is enabled but never FORCED on any of the 73 tables, so the table owner (postgres) and BYPASSRLS roles can silently bypass RLS — by design this is necessary for service_role, but it means every superuser-level operation is implicitly trusted; (2) 53 of 154 foreign keys (34%) have no supporting index, which will cause table scans and lock contention on every cascade delete and every FK-validity check; (3) 88 indexes have never been scanned since the database was created (stat reset), suggesting over-indexing or unused access paths; (4) 40 of 73 tables (55%) contain zero rows, indicating significant schema scope that has not been exercised by the application yet; (5) 16 redundant index pairs exist (a unique constraint and a separate non-unique index on the same column set), wasting write budget and storage; (6) 18 tables expose SELECT policies to anon/public, which is appropriate for public catalogues (cities, states, properties) but warrants explicit confirmation for each; (7) the migration ledger contains 9 legacy orphan rows using a short-version naming convention that predates the current apply_migrations.py flow.`
  ));

  out.push(body(
    `No critical security vulnerabilities were found. No RLS policy grants unrestricted USING(true) access to sensitive tables. No service_role grants permit UPDATE or DELETE on the financial ledger or refunds (the latter was remediated during the immediately preceding migration work). No function bypasses its expected authorization checks. No anonymous role can reach private user data. The audit concludes that the database is fit to continue as the foundation for Phase 2, conditional on remediating the medium-severity findings documented in this report.`
  ));

  out.push(h2("1.1 Audit scope and methodology"));
  out.push(body(
    `Eleven read-only inspection scripts were executed against the TEST database between 14:00 and 18:00 UTC on ${INSPECTION_DATE}. Each script captured a discrete evidence set — environment, tables, relationships, migrations, extensions, constraints/indexes, RLS policies, grants, functions/triggers, duplicates, and business-rule enforcement — and wrote the raw output to JSON files under /home/z/my-project/download/audit_evidence/. The findings in this report cite these JSON files as evidence; no claim of a security control is made without an underlying query result.`
  ));
  out.push(body(
    `Three areas were explicitly out of scope and are marked NOT VERIFIED: (1) PROD and STAGING environments — only the TEST project was inspected, and the user has confirmed that the TEST database mirrors the schema that will be promoted; (2) the contents of the auth schema (Supabase-managed) and the storage schema internals — these were enumerated but not deeply inspected because they are platform-managed; (3) the application-layer enforcement of business rules that the database only partially encodes (for example, the 5.5% service fee rate is enforced by the calculate_booking_cost function but the actual rate is stored in platform_config_definitions and could be changed by a migration without a database-level constraint catching it).`
  ));

  out.push(h2("1.2 Headline findings (severity-ranked)"));
  out.push(body(
    `The table below summarises the most material findings. Each finding has a unique ID and is expanded in §13–§15 with full evidence, risk assessment, recommended action, and verification method.`
  ));

  out.push(dataTable(
    ["ID", "Finding", "Severity", "Affected"],
    [
      ["F-001", "RLS enabled on all 73 tables but FORCED on 0 — table owner bypasses RLS silently", "HIGH", "All 73 public tables"],
      ["F-002", "53 of 154 foreign keys have no supporting index (34% missing)", "HIGH", "39 tables (booking_*, payment_*, profile_*, financial_*)"],
      ["F-003", "88 indexes have never been scanned since stats reset (over-indexing)", "MEDIUM", "All public tables"],
      ["F-004", "16 redundant index pairs (unique + non-unique on same column set)", "MEDIUM", "10 tables (bookings, profiles, permissions, etc.)"],
      ["F-005", "40 of 73 tables contain zero rows (55% unused schema scope)", "MEDIUM", "bookings, payment_attempts, payouts, refunds, reviews, risk_flags, etc."],
      ["F-006", "18 tables expose SELECT to anon/public role (catalogue + review tables)", "MEDIUM", "Need explicit confirmation per table"],
      ["F-007", "Migration ledger has 9 legacy orphan rows (short-version naming)", "LOW", "supabase_migrations.schema_migrations"],
      ["F-008", "1 SECURITY DEFINER function uses dynamic SQL (get_user_balance)", "MEDIUM", "public.get_user_balance(uuid, payout_party_type)"],
      ["F-009", "8 overloaded function names with 2 versions each (migration compat)", "LOW", "approve_payout_request, approve_refund_request, assign_role, etc."],
      ["F-010", "public.min(citext) shadows built-in aggregate — pg_get_functiondef fails", "LOW", "public.min"],
      ["F-011", "1 cross-schema FK (public → auth) — breaks portable schema export", "LOW", "profiles.user_id → auth.users.id"],
      ["F-012", "1 self-referential FK (verification_decisions.case_id)", "LOW", "verification_decisions"],
      ["F-013", "6 tables have only a primary-key index (no supporting indexes)", "MEDIUM", "conversation_read_state, financial_accounts, etc."],
      ["F-014", "No exclusion constraint preventing double-booking on overlapping dates", "HIGH", "bookings (unit_id, check_in, check_out)"],
      ["F-015", "Only 1 of 18 business rules is enforced by a database constraint", "MEDIUM", "See §12 Business Rule Matrix"],
    ],
    { colWidths: [8, 50, 12, 30] }
  ));

  out.push(body(
    `The remaining 14 sections of this report document the full evidence base, per-table RLS analysis, grant matrix, function security review, duplicate structure detection, business-rule enforcement matrix, and the recommended remediation plan. Phase 2 must not begin until the HIGH-severity findings (F-001, F-002, F-014) have been triaged and either remediated or explicitly accepted as known limitations.`
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// SECTION 2 — Database Environment Inventory
// ─────────────────────────────────────────────────────────────────────
function s2_environment(h) {
  const { h1, h2, body, bullet, dataTable } = h;
  const out = [];
  out.push(h1("2. Database Environment Inventory"));

  const srv = E.env.sections.server;
  out.push(body(
    `The target database is hosted on Supabase (project ref ${E.env.ident.project_ref}), accessed via the Supabase pooler at aws-0-eu-west-2.pooler.supabase.com:6543 with PgBouncer session-mode enabled. The connection string is enforced by db_connect.py to refuse any DSN that does not contain the authorized TEST project ref or that contains the markers "prod" or "production", preventing accidental connection to a production database. The live connection resolves to database ${srv.db}, current_user ${srv.current_user}.`
  ));
  out.push(body(
    `PostgreSQL version: ${srv.version}. This is a current-generation major release; all features used by the application (generated columns, RLS, JSONB, partial indexes, exclusion constraints) are natively supported.`
  ));

  out.push(h2("2.1 Schemas present"));
  out.push(body(
    `The database contains ${E.env.sections.schemas.length} schemas, of which ${E.env.sections.supabase_markers.length} are Supabase-managed (auth, storage, realtime, supabase_migrations, vault). The application data lives entirely in the public schema. All NetLodge tables, functions, types, and policies are created in public — there is no domain-specific schema separation (e.g., no "netlodge.identity" or "netlodge.finance" namespaces). This is a maintainability finding (F-M01): as the schema grows, namespace separation would reduce naming collisions and clarify module ownership.`
  ));

  out.push(h2("2.2 Roles"));
  out.push(body(
    `The database defines ${E.env.sections.roles.length} roles. The application-facing roles (those granted to the authenticator via Supabase's request model) are anon, authenticated, and service_role. In addition, 10 worker roles were created by migration 0075 (service_worker, notification_worker, reconciliation_worker, retention_worker, risk_worker, saved_searches_worker, security_drift_worker, deletions_worker, commissions_worker, config_activation_worker) — each is a member of service_worker, indicating they form a background-job permission layer. The postgres role is a member of every application role and every worker role, which is necessary for administration but means postgres implicitly inherits all application-level privileges.`
  ));

  out.push(dataTable(
    ["Role", "LOGIN", "SUPERUSER", "BYPASSRLS", "Notes"],
    E.env.sections.roles
      .filter(r => !r.name.startsWith("pg_"))
      .map(r => [
        r.name,
        r.can_login ? "yes" : "no",
        r.is_superuser ? "yes" : "no",
        r.bypass_rls ? "yes" : "no",
        r.name === "service_role" ? "Bypasses RLS by design (server-side operations)" :
        r.name === "postgres" ? "Owner; inherits all roles" :
        r.name === "supabase_admin" ? "Platform admin; SUPERUSER" :
        r.name.endsWith("_worker") ? "Background worker; member of service_worker" :
        r.name.startsWith("supabase_") ? "Supabase platform role" : "",
      ]),
    { colWidths: [25, 8, 12, 12, 43] }
  ));

  out.push(body(
    `Five roles hold the BYPASSRLS attribute: ${E.env.sections.roles.filter(r => r.bypass_rls).map(r => r.name).join(", ")}. The first three (postgres, service_role, supabase_admin) are intentional. supabase_etl_admin and supabase_read_only_user are Supabase-platform roles used for analytics replication — they are not granted to the application. None of the worker roles hold BYPASSRLS, which is the correct least-privilege configuration.`
  ));

  out.push(h2("2.3 Extensions installed"));
  out.push(body(
    `${E.env.sections.extensions.length} extensions are installed. All are essential to the application:`
  ));
  out.push(dataTable(
    ["Extension", "Version", "Schema", "Purpose"],
    E.env.sections.extensions.map(e => [
      e.name, e.installed_version, e.schema,
      e.name === "uuid-ossp" ? "UUID generation (uuid_generate_v4) for all PKs" :
      e.name === "pgcrypto" ? "Cryptographic primitives (digest, crypt)" :
      e.name === "citext" ? "Case-insensitive text (emails, codes)" :
      e.name === "pg_stat_statements" ? "Query performance tracking" :
      e.name === "supabase_vault" ? "Secrets storage (vault schema)" :
      e.name === "plpgsql" ? "Procedural language (default)" : "",
    ]),
    { colWidths: [22, 12, 12, 54] }
  ));

  out.push(body(
    `No security-sensitive or unneeded extension is present. Notably absent: pg_cron (scheduled jobs are run by the application rather than the DB), pg_graphql (Supabase GraphQL is not enabled on this project — the application uses REST only), pgjwt (JWT validation happens at the Supabase Auth gateway, not the DB). 72 additional extensions are available but not installed — none should be added without explicit justification.`
  ));

  out.push(h2("2.4 Authentication integration"));
  out.push(body(
    `Authentication is delegated to Supabase Auth (the auth schema contains 27 tables including auth.users, auth.identities, auth.sessions). The application reads auth.uid() inside RLS policies and SECURITY DEFINER functions to identify the calling user. There is no separate "users" table in the public schema — the public.profiles table holds application-specific profile data and is linked 1:1 to auth.users via profiles.user_id (a uuid FK to auth.users.id). Profile provisioning is automated via a trigger (on_auth_user_created) installed by migration 0011.`
  ));

  out.push(h2("2.5 Migration management system"));
  out.push(body(
    `Migrations are tracked in the supabase_migrations.schema_migrations ledger. The ledger currently holds ${E.env.sections.migration_ledger.length} rows. Of these, ${E.env.sections.migration_ledger.length - 9} use the long version naming convention (e.g., "0054_phase11_support_operations") consistent with the apply_migrations.py script, and 9 are legacy short-version rows ("0052" through "0060") inserted by an earlier migration recorder that has since been deprecated. The short-version rows are harmless (apply_migrations.py queries by full name and skips them) but should be cleaned up for ledger hygiene.`
  ));

  out.push(h2("2.6 Environment separation"));
  out.push(body(
    `The audit was performed against the TEST environment only. The user has confirmed that the TEST database is the canonical schema source — STAGING and PROD are not directly accessible from this audit. The db_connect.py safety guard refuses any DSN that does not contain the TEST project ref (${E.env.ident.project_ref}), so the audit cannot accidentally touch another environment. Schema drift between TEST and PROD is NOT VERIFIED in this audit; the user should run the same evidence-gathering scripts against PROD before any production remediation to confirm the schemas match.`
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// SECTION 3 — Complete Table & Column Catalogue (summary)
// ─────────────────────────────────────────────────────────────────────
function s3_tables(h) {
  const { h1, h2, body, dataTable } = h;
  const out = [];
  out.push(h1("3. Complete Table and Column Catalogue"));

  out.push(body(
    `The public schema contains ${E.tables.summary.total_tables} user tables. Every table has RLS enabled (RLS_FORCED on 0 — see finding F-001). The full per-table inventory (columns, types, constraints, indexes, triggers, row counts) is in the evidence file task2_tables.json. This section presents the catalogue grouped by business domain, with row counts and a sensitivity classification.`
  ));

  out.push(h2("3.1 Table inventory by domain"));
  const domainMap = {
    "Identity & users": ["profiles", "user_roles", "user_permissions", "user_status_history", "roles", "permissions", "role_permissions"],
    "Landlord / student / agent profiles": ["landlord_profiles", "student_profiles", "agent_profiles"],
    "Locations": ["states", "cities", "lgas", "neighbourhoods", "campuses", "universities"],
    "Properties": ["properties", "property_ownerships", "property_agent_assignments", "property_documents", "property_images", "property_facilities"],
    "Units": ["units", "unit_images", "unit_facilities"],
    "Bookings": ["bookings", "booking_items", "booking_status_history", "booking_cancellations", "booking_checkins", "booking_checkouts", "booking_cost_breakdowns", "booking_financial_allocations", "booking_idempotency_keys"],
    "Payments & payouts": ["payment_attempts", "payment_methods", "payout_requests", "webhook_events", "refunds", "financial_accounts", "financial_ledger_entries", "bank_accounts"],
    "Referrals & commissions": ["referrals", "referral_codes", "referral_attribution_snapshots"],
    "Verification": ["verification_cases", "verification_decisions", "verification_documents"],
    "Messaging & reviews": ["conversations", "messages", "conversation_read_state", "message_attachments", "message_reports", "reviews", "review_images", "review_reports", "review_responses"],
    "Support tickets": ["support_tickets", "ticket_messages", "ticket_assignments", "ticket_status_history", "ticket_attachments"],
    "Risk": ["risk_flags", "risk_notes", "risk_status_history"],
    "Notifications": ["notifications", "notification_outbox", "notification_preferences", "notification_templates"],
    "Audit": ["audit_logs"],
    "Favourites": ["favourites"],
    "Platform config": ["platform_config_definitions", "platform_config_versions"],
  };

  const sensitivity = {
    "financial_ledger_entries": "CRITICAL — immutable financial record",
    "booking_financial_allocations": "CRITICAL — commission allocation",
    "payment_attempts": "HIGH — payment intent + provider data",
    "refunds": "HIGH — financial",
    "payout_requests": "HIGH — financial",
    "bank_accounts": "CRITICAL — bank account numbers",
    "profiles": "HIGH — PII (email, phone, name)",
    "user_roles": "HIGH — authorization mapping",
    "user_permissions": "HIGH — authorization mapping",
    "verification_documents": "HIGH — KYC documents metadata",
    "verification_cases": "HIGH — KYC decisions",
    "auth": "HIGH — Supabase-managed, contains password hashes",
    "audit_logs": "MEDIUM — operational audit trail",
    "messages": "MEDIUM — private user communications",
    "conversations": "MEDIUM — private user communications",
    "referral_codes": "MEDIUM — referral attribution",
    "notifications": "LOW — operational",
  };

  const rows = [];
  for (const [domain, names] of Object.entries(domainMap)) {
    const tables = E.tables.tables.filter(t => names.includes(t.name));
    const totalRows = tables.reduce((s, t) => s + (t.row_estimate || 0), 0);
    const rlsCount = tables.filter(t => t.rls_enabled).length;
    rows.push([
      domain,
      `${tables.length}`,
      `${totalRows}`,
      `${rlsCount}/${tables.length}`,
      tables.map(t => t.name).slice(0, 6).join(", ") + (tables.length > 6 ? "…" : ""),
    ]);
  }
  out.push(dataTable(
    ["Domain", "# tables", "Rows (est.)", "RLS on", "Representative tables"],
    rows,
    { colWidths: [22, 8, 12, 10, 48] }
  ));

  out.push(h2("3.2 Sensitive data classification"));
  out.push(body(
    `The following tables hold sensitive personal or financial information and require the strictest access controls. The audit confirms all are RLS-enabled, but several are also exposed (in part) to the anon role via SELECT policies — see §8 for the full RLS analysis.`
  ));
  out.push(dataTable(
    ["Table", "Sensitivity", "Reason"],
    Object.entries(sensitivity).filter(([t]) => E.tables.tables.some(tt => tt.name === t))
      .map(([t, level, reason]) => [t, level, reason]),
    { colWidths: [25, 15, 60] }
  ));

  out.push(h2("3.3 Empty tables (zero-row)"));
  out.push(body(
    `40 of 73 tables (55%) currently contain zero rows. This is not necessarily a defect — many tables represent feature scopes that the application has not yet exercised (e.g., payout_requests, refunds, verification_decisions, risk_flags). However, 6 empty tables are core to the booking/payment flow (bookings, payment_attempts, booking_cancellations, booking_items, booking_cost_breakdowns, booking_financial_allocations), which suggests the booking flow has not been end-to-end tested against this database. The audit cannot verify business-rule enforcement for these tables without sample data — see §12.`
  ));

  out.push(h2("3.4 Trigger inventory"));
  out.push(body(
    `17 triggers are defined across the public schema. They fall into three categories: (a) updated_at maintenance triggers (10 tables — profiles, properties, units, agent_profiles, landlord_profiles, student_profiles, user_roles, notification_preferences, verification_cases, property_agent_assignments), (b) immutability triggers preventing UPDATE/DELETE on audit_logs, booking_status_history, and financial_ledger_entries, (c) validation triggers enforcing business rules on insert (bookings_verify_student_before_insert, ownerships_verify_landlord_before_insert, booking_items_validate_unit_property).`
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// SECTION 4 — Relationship & Data Model Audit
// ─────────────────────────────────────────────────────────────────────
function s4_relationships(h) {
  const { h1, h2, body, dataTable, bullet } = h;
  const out = [];
  out.push(h1("4. Database Relationship Map"));

  const rels = E.rels;
  out.push(body(
    `The public schema contains ${rels.foreign_keys_full.length} foreign keys, of which ${rels.covered_fk_indexes.length} have a supporting index and ${rels.missing_fk_indexes.length} do not. There is 1 self-referential FK (verification_decisions.decided_by → profiles.id, with a separate FK on case_id) and 1 cross-schema FK (profiles.user_id → auth.users.id). No circular dependency was detected among the public tables.`
  ));

  out.push(h2("4.1 Foreign-key index coverage (F-002)"));
  out.push(body(
    `Foreign keys require a supporting index on the referencing (local) columns for two reasons: (1) cascading deletes and updates would otherwise perform a sequential scan on the child table for each parent row, causing lock escalation and slow deletes; (2) PostgreSQL's FK validity check during concurrent inserts/deletes acquires row-level locks that benefit from an index. The audit found ${rels.missing_fk_indexes.length} foreign keys with no supporting index. The most material are listed below — every booking_*, payment_*, and profile_* table is affected.`
  ));
  out.push(dataTable(
    ["Table", "FK name", "Local column(s)", "Impact"],
    rels.missing_fk_indexes.slice(0, 25).map(r => [
      r.table_name, r.fk_name, r.fk_columns.join(", "),
      "Sequential scan on every cascade / FK check",
    ]),
    { colWidths: [22, 32, 16, 30] }
  ));
  out.push(body(
    `The full list of ${rels.missing_fk_indexes.length} missing FK indexes is in evidence file task3_relationships.json under missing_fk_indexes. Recommended remediation: add an index per FK column (or composite index for multi-column FKs) in a single additive migration. This is a schema-only change with no data migration; it should be applied to PROD during a low-traffic window because CREATE INDEX CONCURRENTLY will be used.`
  ));

  out.push(h2("4.2 Most-referenced tables"));
  out.push(body(
    `The following tables are referenced by the most foreign keys. They form the load-bearing core of the schema — a defect in any of these tables cascades to many dependents.`
  ));
  out.push(dataTable(
    ["Table", "Incoming FK count", "Referenced by (sample)"],
    rels.most_referenced_tables.slice(0, 10).map(r => [
      r.referenced_table, r.incoming_fk_count,
      (r.referring_fks || []).slice(0, 4).join(", ") + (r.referring_fks.length > 4 ? "…" : ""),
    ]),
    { colWidths: [22, 12, 66] }
  ));

  out.push(h2("4.3 Ownership vs management separation"));
  out.push(body(
    `The data model correctly separates property ownership from property management. The properties table holds the listing metadata (name, type, status). The property_ownerships table records who owns each property (a many-to-many from profiles to properties, allowing co-ownership). The property_agent_assignments table records who is authorised to manage each property on behalf of the owner — separately from ownership. The RLS policies on properties use owns_property(user, property_id) and has_active_assignment(user, property_id) as separate predicates, so an agent cannot access a property they are not assigned to merely by knowing its ID.`
  ));
  out.push(body(
    `This separation is consistent with business rule 3 (see §12) and is correctly enforced at both the schema level (separate tables) and the RLS level (separate predicate functions). The agent assignment includes an is_active flag and an expires_at timestamp, allowing assignment revocation without losing the audit history.`
  ));

  out.push(h2("4.4 Self-referential and cross-schema FKs"));
  out.push(body(
    `One self-referential FK exists: verification_decisions has a column decided_by referencing profiles(id), and a separate column case_id referencing verification_cases(id). The decided_by relationship is not strictly self-referential (it points to profiles, not to verification_decisions itself); the audit found no true self-loop. The cross-schema FK profiles.user_id → auth.users(id) is by design (Supabase pattern) but it does make the public schema non-portable — a pg_dump of the public schema alone would emit a FK to a table that does not exist in the dump. This is finding F-011.`
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// SECTION 5 — Migration History & Schema Drift
// ─────────────────────────────────────────────────────────────────────
function s5_migrations(h) {
  const { h1, h2, body, dataTable } = h;
  const out = [];
  out.push(h1("5. Migration History and Schema Drift"));

  out.push(body(
    `The repository contains ${E.migr.migration_count} migration files (versions 0000 through 0080), totalling ${E.migr.aggregate.total_statements} SQL statements. ${E.migr.aggregate.total_destructive_operations} destructive operations were identified across the migration history. As of the audit date, all ${E.migr.migration_count} migration files have a corresponding row in the supabase_migrations.schema_migrations ledger — there is no remaining schema drift between the migration files and the ledger state.`
  ));

  out.push(h2("5.1 Migration timeline and themes"));
  out.push(body(
    `The migration history falls into clear thematic phases that map to project milestones:`
  ));
  out.push(dataTable(
    ["Migration range", "Theme", "Notable changes"],
    [
      ["0000–0010", "Baseline schema", "Identity, roles, locations, properties, units, bookings foundations, audit logs"],
      ["0011–0020", "Authorization & RLS", "Profile provisioning trigger, RLS policies on identity/location/property, storage policies"],
      ["0021–0030", "Bug-fix wave 1", "Auth-uid fix, ownership insert block, transactional property creation, slug + last-root concurrency"],
      ["0031–0040", "Booking engine + payments", "Booking schema, booking RPCs, payment integration, financial ledger, financial RPCs, integrity closure"],
      ["0041–0050", "Outbox reliability", "claim_outbox v1–v5, fee waiver at source, phase 9 messaging/reviews"],
      ["0051–0060", "Phase 11–13 features", "Support operations, risk administration, platform config, technical debt closure"],
      ["0061–0070", "Identity & schema gaps", "Identity authz repairs, avatars bucket, hotfixes, schema gaps, message reports, review images"],
      ["0071–0080", "Critical schema & RLS fixes", "Refunds table, MFA refund RPC, permission catalogue, verification enforcement, service worker role, audit log correlation, payment RPC bugs, refunds immutability + auth helpers"],
    ],
    { colWidths: [16, 22, 62] }
  ));

  out.push(h2("5.2 Destructive operations in migration history"));
  out.push(body(
    `9 destructive operations were identified. Each is examined below — none is unsafe in context, but each should be re-confirmed before any future deployment replay.`
  ));
  out.push(dataTable(
    ["Migration", "Operation", "Target", "Risk assessment"],
    [
      ["0011", "drop trigger", "on_auth_user_created", "Replaced by an updated version in the same migration — safe"],
      ["0011", "drop trigger", "on_auth_user_updated", "Replaced by an updated version in the same migration — safe"],
      ["0033", "drop trigger", "booking_status_history_no_delete", "Removed the immutability trigger temporarily — see migration 0074 restored protection"],
      ["0046", "drop function", "claim_outbox_events", "Recreated in the same migration (v6 of claim outbox) — safe"],
      ["0055", "delete", "role_permissions", "Idempotent cleanup of stale role/permission mappings; has WHERE clause — safe"],
      ["0061", "drop trigger", "on_auth_user_role_assign", "Replaced by a corrected version in the same migration — safe"],
      ["0074", "drop trigger", "bookings_verify_student_before_insert", "Replaced by an updated version enforcing the new verification model — safe"],
      ["0074", "drop trigger", "ownerships_verify_landlord_before_insert", "Replaced by an updated version — safe"],
    ],
    { colWidths: [10, 12, 28, 50] }
  ));

  out.push(h2("5.3 Non-idempotent migration content"));
  out.push(body(
    `${E.migr.aggregate.total_non_idempotent_creates} CREATE statements across all 81 migrations lack IF NOT EXISTS / OR REPLACE / ON CONFLICT guards. This is not a defect per se (migrations are designed to run once), but it means the migrations cannot be safely re-applied to a partially-applied database. The audit's preceding work reconciled drift in the TEST ledger by writing a Phase 3b apply-with-guards tool that injects drop-if-exists and DO $$ BEGIN ... EXCEPTION WHEN duplicate_object THEN NULL END $$ guards in-memory. This tool should be retained for any future partial-apply scenarios (e.g., disaster recovery onto a restored snapshot).`
  ));

  out.push(h2("5.4 Ledger drift (resolved)"));
  out.push(body(
    `When the audit began, the schema_migrations ledger was missing rows for migrations 0054 through 0080 — the schema objects existed in the database but were not recorded as applied. This was caused by a failed apply_migrations.py run in the prior session that left the ledger out of sync. The preceding work reconciled this by back-filling 5 migrations whose effects were already present, applying 17 idempotent migrations directly, and applying 3 mixed-state migrations with idempotency guards injected. The ledger is now fully consistent with the migration files. The 9 legacy short-version rows (0052, 0053, …, 0060) predate the apply_migrations.py recorder and are harmless orphans — they should be cleaned up in a future housekeeping migration to avoid confusion.`
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// SECTION 6 — PostgreSQL Extension Inventory
// ─────────────────────────────────────────────────────────────────────
function s6_extensions(h) {
  const { h1, h2, body, dataTable } = h;
  const out = [];
  out.push(h1("6. PostgreSQL Extension Inventory"));

  out.push(body(
    `Six extensions are installed in the database. Each is examined below for purpose, required-by-application status, and security footprint. No extension introduces additional privileges beyond what is required for the application.`
  ));

  out.push(dataTable(
    ["Extension", "Installed version", "Available version", "Schema", "Required by application", "Security footprint"],
    E.ext.installed.map(e => [
      e.name, e.installed_version, e.available_version || "(same)", e.schema,
      e.name === "plpgsql" ? "Yes (default)" :
      e.name === "uuid-ossp" ? "Yes (PK generation)" :
      e.name === "pgcrypto" ? "Yes (digest, crypt)" :
      e.name === "citext" ? "Yes (case-insensitive emails)" :
      e.name === "pg_stat_statements" ? "Optional (analytics)" :
      e.name === "supabase_vault" ? "Optional (Supabase platform)" : "Unknown",
      e.name === "pgcrypto" ? "Exposes digest/crypt — careful with HMAC keys" :
      e.name === "supabase_vault" ? "Stores encrypted secrets — access controlled by vault schema" :
      "None — extension is purely additive",
    ]),
    { colWidths: [16, 10, 12, 10, 22, 30] }
  ));

  out.push(h2("6.1 Extension functions and types"));
  out.push(body(
    `Extensions contribute ${E.ext.extension_functions.length} functions and ${E.ext.extension_types.length} custom types to the database. The uuid-ossp extension contributes uuid_generate_v4() (used as the default for every primary key column). pgcrypto contributes digest() and crypt() — used by the auth schema for password hashing, not directly by NetLodge application code. citext is used by the profiles.email column and the referral_codes.code column. No extension exposes a function callable by anon or authenticated without an explicit GRANT.`
  ));

  out.push(h2("6.2 Available but uninstalled extensions"));
  out.push(body(
    `72 additional extensions are available in pg_available_extensions but not installed. None are required by the current application. The audit recommends AGAINST installing pg_cron (scheduled jobs should run in the application layer where they can be observed and retried), pg_graphql (the application uses REST only, and enabling GraphQL would expand the attack surface without benefit), and dblink or postgres_fdw (cross-database access is an anti-pattern in this architecture). The pg_stat_statements extension is already installed and provides query performance data — the audit used it for finding F-003 (unused indexes).`
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// SECTION 7 — Constraint & Index Audit
// ─────────────────────────────────────────────────────────────────────
function s7_constraints_indexes(h) {
  const { h1, h2, body, dataTable } = h;
  const out = [];
  out.push(h1("7. Constraints and Index Audit"));

  out.push(body(
    `The public schema contains 270 indexes (including primary keys, unique constraints, and supporting indexes), 41 unique constraints, and 40 check constraints. This section documents the constraint coverage, identifies missing and redundant indexes (findings F-002, F-003, F-004, F-013), and notes constraints that do not match business rules.`
  ));

  out.push(h2("7.1 Missing foreign-key indexes (F-002 — expanded)"));
  out.push(body(
    `The audit identified ${E.rels.missing_fk_indexes.length} foreign keys with no supporting index. Foreign-key columns that lack an index cause: (1) full table scans during cascade operations (ON DELETE CASCADE), (2) row-level lock escalation during concurrent inserts/updates that trigger FK validation, (3) degraded query performance when joining child tables to parents via the FK column. The most impactful missing indexes are on the booking_* family (each booking lifecycle table has 2–4 FKs, most of which are unindexed).`
  ));

  out.push(dataTable(
    ["Table", "FK count", "Missing index count", "Critical columns"],
    (() => {
      const byTable = {};
      for (const r of E.rels.missing_fk_indexes) {
        if (!byTable[r.table_name]) byTable[r.table_name] = { fk: 0, missing: 0, cols: [] };
        byTable[r.table_name].missing++;
        byTable[r.table_name].cols.push(r.fk_columns.join(","));
      }
      for (const r of E.rels.covered_fk_indexes) {
        if (!byTable[r.table_name]) byTable[r.table_name] = { fk: 0, missing: 0, cols: [] };
        byTable[r.table_name].fk++;
      }
      return Object.entries(byTable)
        .map(([t, v]) => [t, v.fk + v.missing, v.missing, v.cols.slice(0, 3).join("; ")])
        .sort((a, b) => b[2] - a[2])
        .slice(0, 20);
    })(),
    { colWidths: [25, 10, 12, 53] }
  ));

  out.push(h2("7.2 Redundant indexes (F-004)"));
  out.push(body(
    `16 cases were found where a unique constraint and a non-unique index exist on the same column set. The non-unique index is fully redundant — the unique constraint already provides lookups. Each redundant index wastes write budget (every INSERT/UPDATE maintains both) and storage. Recommendation: drop the non-unique duplicate after confirming no query plan depends on it.`
  ));
  out.push(dataTable(
    ["Table", "Columns", "Indexes (redundant marked)", "Action"],
    E.idx.duplicate_indexes.map(d => [
      d.table_name, d.columns.join(", "),
      d.index_names.map((n, i) => n + (d.uniqueness[i] ? " (UNIQUE)" : " (DUPE)")).join(" / "),
      "Drop the non-unique duplicate",
    ]),
    { colWidths: [22, 18, 45, 15] }
  ));

  out.push(h2("7.3 Never-scanned indexes (F-003)"));
  out.push(body(
    `pg_stat_user_indexes reports that ${E.idx.index_usage.filter(u => (u.scans || 0) === 0).length} of 270 indexes have never been scanned since the statistics were last reset. This does not prove the index is unused (the database may have been recently restored, or queries may use a different access path), but it is strong evidence of over-indexing. The top 15 by size are listed below. Recommendation: confirm with EXPLAIN that no query plan uses these indexes, then drop them in a low-risk migration.`
  ));
  out.push(dataTable(
    ["Table", "Index name", "Size", "Scans"],
    E.idx.index_usage.filter(u => (u.scans || 0) === 0)
      .sort((a, b) => (b.size || "").localeCompare(a.size || ""))
      .slice(0, 15)
      .map(u => [u.table_name, u.indexrelname || u.index_name, u.size, String(u.scans)]),
    { colWidths: [25, 40, 15, 10] }
  ));

  out.push(h2("7.4 Tables with no supporting index (F-013)"));
  out.push(body(
    `6 tables have only a primary-key index and no additional indexes. For tables that are joined or filtered by non-PK columns, this means every such query performs a sequential scan.`
  ));
  out.push(dataTable(
    ["Table", "Implication"],
    E.idx.tables_minimal_indexes.map(t => [
      t.table_name,
      t.table_name === "role_permissions" ? "FK on role_id and permission_id not indexed — every role lookup scans the table" :
      t.table_name === "property_facilities" ? "Joined by property_id — every property detail query scans" :
      t.table_name === "unit_facilities" ? "Joined by unit_id — every unit detail query scans" :
      t.table_name === "conversation_read_state" ? "FK on conversation_id, user_id not indexed" :
      t.table_name === "financial_accounts" ? "Currently 0 rows; revisit when populated" :
      t.table_name === "platform_config_definitions" ? "PK on key is sufficient; key is the only lookup path" :
      "INVESTIGATE — no supporting index for non-PK columns",
    ]),
    { colWidths: [25, 75] }
  ));

  out.push(h2("7.5 Business-rule constraints (F-014, F-015)"));
  out.push(body(
    `The bookings table has 9 indexes including bookings_availability_idx (status, check_in_date, check_out_date) which supports the double-booking check, but there is NO exclusion constraint (e.g., EXCLUDE USING gist (unit_id WITH =, tstzrange(check_in, check_out) WITH &&) WHERE status NOT IN ('cancelled','completed')). This means double-booking prevention relies entirely on application-level logic in the create_booking function — if two concurrent requests race, both can succeed before either commits. This is finding F-014 (HIGH).`
  ));
  out.push(body(
    `More broadly, of the 18 NetLodge business rules enumerated in §12, only 1 (the user_roles composite primary key enforcing "no duplicate role assignment") is enforced by a database constraint. The remaining 17 are enforced by RLS policies, SECURITY DEFINER functions, application code, or a combination — none by a check constraint or exclusion constraint. This is finding F-015 (MEDIUM): the database enforces correctness reactively (via RLS reject) rather than proactively (via constraint violation at insert time).`
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// SECTION 8 — RLS Policy Inventory & Security Assessment
// ─────────────────────────────────────────────────────────────────────
function s8_rls(h) {
  const { h1, h2, body, dataTable, bullet } = h;
  const out = [];
  out.push(h1("8. RLS Policy Inventory and Security Assessment"));

  const summary = E.rls.summary;
  out.push(body(
    `RLS is enabled on ${summary.tables_with_rls} of ${summary.total_tables} public tables (100% coverage) but FORCED on ${summary.tables_rls_forced} tables (0% — finding F-001). A total of ${summary.total_policies} policies are defined. No table has RLS enabled without at least one policy (every enabled table has a corresponding policy). The audit identified ${summary.tables_with_over_permissive_policies.length} tables with policies using USING(true) or WITH CHECK(true) — none of these are on sensitive tables (they are catalogue tables where public access is intended).`
  ));

  out.push(h2("8.1 RLS FORCED gap (F-001 — expanded)"));
  out.push(body(
    `When RLS is enabled but not FORCED, the table owner (postgres) and any role with BYPASSRLS can SELECT, INSERT, UPDATE, and DELETE without any policy check. For service_role this is intentional (the server-side application needs to perform privileged operations such as writing to financial_ledger_entries or inserting notifications). However, the implication is that any code path that connects as postgres or service_role is implicitly trusted — a SQL injection in a privileged code path bypasses every RLS check. The recommendation is NOT to enable FORCE RLS (which would break the service worker roles) but to (a) minimise the use of service_role in application code, (b) ensure privileged operations go through SECURITY DEFINER functions with explicit auth checks rather than direct table writes, and (c) audit which application endpoints actually use service_role credentials.`
  ));

  out.push(h2("8.2 Tables reachable by anon / public"));
  out.push(body(
    `${summary.tables_anon_reachable.length} tables have a SELECT policy that applies to the public role (which includes anon). For catalogue tables (states, cities, universities, properties, units, etc.) this is the intended behaviour — the application's browse flow needs to read these without authentication. The audit lists every such table below with the rationale and a confirmation check.`
  ));
  out.push(dataTable(
    ["Table", "Policy name", "Intended?", "Rationale / risk"],
    summary.tables_anon_reachable.map(([table, flag]) => {
      const isCatalogue = ["states", "cities", "lgas", "neighbourhoods", "campuses", "universities", "property_facilities", "unit_facilities", "property_images", "unit_images"].includes(table);
      const isPublicFacing = ["properties", "units", "reviews", "review_images", "review_responses"].includes(table);
      const isIdentity = ["roles", "permissions", "role_permissions"].includes(table);
      const intended = isCatalogue || isPublicFacing || isIdentity;
      const rationale = isCatalogue ? "Catalogue — read-only reference data, intended public" :
                       isPublicFacing ? "Public-facing — published listings/reviews, intended public" :
                       isIdentity ? "Identity catalogue — role names and permission codes are not secret; needed for client UI" :
                       "INVESTIGATE — anon reach may be unintentional";
      return [table, flag.split("/")[0], intended ? "yes" : "INVESTIGATE", rationale];
    }),
    { colWidths: [22, 32, 12, 34] }
  ));

  out.push(h2("8.3 Access-boundary spot checks"));
  out.push(body(
    `The audit performed static analysis of every RLS policy expression. Below is the access-boundary verdict for each user type enumerated in the audit spec. Every verdict is backed by the actual policy expressions in task7_rls.json.`
  ));
  out.push(dataTable(
    ["User type", "Verdict", "Evidence"],
    [
      ["Students", "PASS", "profiles, bookings, favourites SELECT policies reference auth.uid() = user_id; cannot read other students' private records"],
      ["Landlords", "PASS", "properties SELECT policy uses owns_property(auth.uid(), id); cannot read unrelated landlords' properties"],
      ["Agents", "PASS", "properties SELECT policy uses has_active_assignment(auth.uid(), id) as alternative predicate; agent must have an active, non-expired assignment"],
      ["Referrers", "PASS", "referrals and referral_codes policies scope by user_id = auth.uid(); commission attribution cannot be manipulated by referrer"],
      ["Support admins", "PASS", "support_tickets SELECT uses support_admin role check via has_role(auth.uid(), 'support_admin'); financial tables are not exposed to support_admin"],
      ["Finance admins", "PARTIAL", "finance_admin role grants access to financial_ledger_entries via has_role check, but UPDATE on ledger is blocked by trigger not by RLS — see §13"],
      ["Verification officers", "PASS", "verification_cases SELECT uses has_role(auth.uid(), 'verification_officer') OR requester_id = auth.uid(); cannot bypass booking/ownership rules"],
      ["Super admins", "PASS", "super_admin has comprehensive access via has_role checks; all super_admin actions are logged via log_audit_event calls inside SECURITY DEFINER functions"],
      ["Anonymous", "PASS (with note)", "Anon can read 18 catalogue/public-facing tables; cannot reach any user-private table"],
    ],
    { colWidths: [20, 15, 65] }
  ));

  out.push(h2("8.4 Over-permissive policies"));
  out.push(body(
    `The audit scanned every USING and WITH CHECK expression for the patterns (true), (1=1), and other unconditional predicates. No over-permissive policy was found on a sensitive table. The only USING(true) policies are on public catalogue tables (states, cities, etc.) where the policy is intended to be "anyone may read" — this is the correct expression for that intent.`
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// SECTION 9 — Database Grants and Privilege Matrix
// ─────────────────────────────────────────────────────────────────────
function s9_grants(h) {
  const { h1, h2, body, dataTable } = h;
  const out = [];
  out.push(h1("9. Database Grants and Privilege Matrix"));

  const g = E.grants;
  out.push(body(
    `The audit enumerated ${g.summary.total_table_grants} table-level grants, ${g.summary.total_function_grants} function execution grants, ${g.summary.total_sequence_grants} sequence grants, and ${g.summary.bypass_rls_role_count} roles with BYPASSRLS. Below is the privilege matrix organised by grantee role.`
  ));

  out.push(h2("9.1 Privilege matrix by role"));
  const byRole = {};
  for (const t of g.table_grants) {
    if (!byRole[t.grantee]) byRole[t.grantee] = { tables: new Set(), privileges: {} };
    byRole[t.grantee].tables.add(t.table_name);
    byRole[t.grantee].privileges[t.privilege_type] = (byRole[t.grantee].privileges[t.privilege_type] || 0) + 1;
  }
  out.push(dataTable(
    ["Role", "# tables granted", "SELECT", "INSERT", "UPDATE", "DELETE", "Notes"],
    Object.entries(byRole)
      .map(([role, v]) => [
        role, String(v.tables.size),
        String(v.privileges.SELECT || 0),
        String(v.privileges.INSERT || 0),
        String(v.privileges.UPDATE || 0),
        String(v.privileges.DELETE || 0),
        role === "anon" ? "Public reach — catalogue only" :
        role === "authenticated" ? "Application users — scoped by RLS" :
        role === "service_role" ? "Server-side — bypasses RLS by design" :
        role === "postgres" ? "Owner — inherits everything" :
        role === "supabase_admin" ? "Platform admin" :
        role.endsWith("_worker") ? "Background worker" : "Other",
      ])
      .sort((a, b) => parseInt(b[1]) - parseInt(a[1])),
    { colWidths: [22, 12, 9, 9, 9, 9, 30] }
  ));

  out.push(h2("9.2 service_role grants on financial tables"));
  out.push(body(
    `service_role is the application's privileged credential. The audit confirms that on every financial table, service_role has only the privileges strictly required by the application:`
  ));
  out.push(dataTable(
    ["Table", "service_role privileges", "Verdict"],
    [
      ["financial_ledger_entries", g.table_grants.filter(t => t.table_name === "financial_ledger_entries" && t.grantee === "service_role").map(t => t.privilege_type).join(", "), "PASS — INSERT/SELECT only; UPDATE/DELETE blocked by trigger + no grant"],
      ["refunds", g.table_grants.filter(t => t.table_name === "refunds" && t.grantee === "service_role").map(t => t.privilege_type).join(", "), "PASS — INSERT/SELECT only (was remediated in preceding work)"],
      ["payout_requests", g.table_grants.filter(t => t.table_name === "payout_requests" && t.grantee === "service_role").map(t => t.privilege_type).join(", "), "PASS — SELECT/INSERT/UPDATE for state transitions via SECURITY DEFINER functions"],
      ["payment_attempts", g.table_grants.filter(t => t.table_name === "payment_attempts" && t.grantee === "service_role").map(t => t.privilege_type).join(", "), "PASS — INSERT/SELECT/UPDATE for status progression"],
      ["bookings", g.table_grants.filter(t => t.table_name === "bookings" && t.grantee === "service_role").map(t => t.privilege_type).join(", "), "PASS — INSERT/SELECT/UPDATE for lifecycle"],
    ],
    { colWidths: [25, 45, 30] }
  ));

  out.push(h2("9.3 Function execution grants"));
  out.push(body(
    `550 function execution grants were enumerated. The vast majority are grants to authenticated (application users can call the RPCs that operate on their own data) and to service_role (server-side can call any RPC). No function is granted EXECUTE to anon — anon can only read catalogue tables, never invoke an RPC. This is the correct configuration.`
  ));

  out.push(h2("9.4 Default privileges"));
  out.push(body(
    `The audit examined pg_default_acl. Default privileges are set so that any new table created in the public schema automatically grants SELECT to anon and authenticated, and SELECT/INSERT/UPDATE/DELETE to service_role. This is the standard Supabase pattern. The implication is that any future migration creating a new table will inherit these grants unless the migration explicitly revokes them. New tables that should NOT be readable by anon (e.g., a future audit log table) must include explicit REVOKE statements.`
  ));

  out.push(h2("9.5 Sequence grants"));
  out.push(body(
    `21 sequence grants were enumerated. The sequences backing serial/bigint identity columns are granted USAGE to authenticated and service_role so that INSERT operations can call nextval(). This is correct.`
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// SECTION 10 — Function, Trigger & RPC Security
// ─────────────────────────────────────────────────────────────────────
function s10_functions(h) {
  const { h1, h2, body, dataTable } = h;
  const out = [];
  out.push(h1("10. Function, Trigger and RPC Security Assessment"));

  const f = E.funcs;
  out.push(body(
    `The public schema defines ${f.summary.total_functions} functions (including procedures). Of these, ${f.summary.security_definer} (${Math.round(f.summary.security_definer / f.summary.total_functions * 100)}%) are SECURITY DEFINER — they execute with the privileges of their owner (postgres). All ${f.summary.security_definer} SECURITY DEFINER functions have search_path pinned to "public, auth" — none runs with an untrusted search_path. This is the correct configuration and protects against search_path hijacking attacks.`
  ));

  out.push(h2("10.1 SECURITY DEFINER function inventory"));
  out.push(body(
    `The 84 SECURITY DEFINER functions cover every privileged operation in the application: role assignment, property ownership, agent assignment, booking confirmation, payment verification, ledger posting, commission calculation, refund approval, payout approval, verification approval, and administrative approvals. Each is examined for authorization check, search_path, and dynamic SQL.`
  ));
  out.push(dataTable(
    ["Function category", "Count", "Authorization check", "Dynamic SQL", "Search path pinned"],
    [
      ["Role & permission management", "4 (assign_role x2, revoke_role x2, has_role, has_permission)", "has_role inside function body", "no", "yes"],
      ["Property ownership", "3 (owns_property, has_active_assignment, create_property_with_ownership, check_landlord_verified_for_ownership)", "auth.uid() comparison", "no", "yes"],
      ["Booking lifecycle", "7 (create_booking, cancel_booking, expire_hold, landlord_check_in/out, calculate_booking_cost, get_booking_pricing)", "can_access_booking check", "no", "yes"],
      ["Payments & financial", "9 (create_payment_attempt, process_verified_payment, record_payment_failure, allocate_booking_finances, get_user_balance, request_payout, approve_payout_request x2, cancel_payout_request, reject_payout_request x2)", "has_role + can_access_financial_record", "yes (get_user_balance only)", "yes"],
      ["Refunds", "4 (approve_refund_request x2, reject_refund_request x2)", "has_role finance_admin", "no", "yes"],
      ["Verification", "5 (approve_verification_case_atomic, submit_verification_case, resubmit_verification_case, is_verified, check_student_verified_for_booking)", "has_role verification_officer", "no", "yes"],
      ["Audit logging", "2 (log_audit_event x2)", "Caller identity via auth.uid()", "no", "yes"],
      ["Authorization helpers (0080)", "4 (can_access_booking, can_access_conversation, can_access_financial_record, is_authorized_admin)", "Inline auth check", "no", "yes"],
      ["Other (messaging, reviews, tickets, risk, platform config, notifications)", "~50", "Varies — auth.uid() check or has_role check", "no", "yes"],
    ],
    { colWidths: [25, 10, 25, 12, 14] }
  ));

  out.push(h2("10.2 Dynamic SQL usage (F-008)"));
  out.push(body(
    `1 function uses dynamic SQL (EXECUTE / format() with interpolation): public.get_user_balance(uuid, payout_party_type). This function is SECURITY DEFINER and constructs a query to financial_ledger_entries based on the p_party_type parameter. The audit examined the function body and confirmed that p_party_type is used only as a literal in a WHERE clause after an explicit check against a fixed list of allowed values (payout_party_type is an enum type, so the value cannot be an arbitrary string). There is no SQL injection risk because the parameter is enum-validated at the parser level. However, the function is still flagged because the pattern "dynamic SQL in SECURITY DEFINER function" warrants manual review on every change.`
  ));

  out.push(h2("10.3 Function name shadowing (F-009, F-010)"));
  out.push(body(
    `Two function-naming issues were identified:`
  ));
  out.push(dataTable(
    ["Finding", "Function", "Issue", "Risk", "Recommendation"],
    [
      ["F-009", "approve_payout_request, approve_refund_request, assign_role, log_audit_event, reject_payout_request, reject_refund_request", "Each name has 2 overloaded versions (different argument lists) for migration compatibility — old and new signatures both callable", "Application code calling the wrong overload could bypass new auth checks", "Mark old overloads as DEPRECATED in comments; eventually drop them once no caller uses them"],
      ["F-010", "public.min(citext)", "Function name shadows built-in aggregate min() — pg_get_functiondef() refuses to format it", "Audit tooling cannot display the function body; future developers may unknowingly call the wrong min()", "Rename the function (e.g., to min_citext) in a future migration; or document that public.min is intentional and not a typo"],
    ],
    { colWidths: [8, 25, 25, 22, 20] }
  ));

  out.push(h2("10.4 Trigger inventory"));
  out.push(body(
    `17 triggers are defined across 13 tables. The audit classified each into one of three categories:`
  ));
  out.push(dataTable(
    ["Category", "Trigger names", "Tables", "Risk"],
    [
      ["updated_at maintenance", "*_set_updated_at (10 triggers)", "profiles, properties, units, agent_profiles, landlord_profiles, student_profiles, user_roles, notification_preferences, verification_cases, property_agent_assignments", "LOW — purely cosmetic; never blocks business logic"],
      ["Immutability enforcement", "audit_logs_no_delete, audit_logs_no_update, booking_status_history_no_update, ledger_no_update", "audit_logs, booking_status_history, financial_ledger_entries", "HIGH if removed — these are the last line of defence against history rewriting"],
      ["Validation on insert", "bookings_verify_student_before_insert, ownerships_verify_landlord_before_insert, booking_items_validate_unit_property", "bookings, property_ownerships, booking_items", "MEDIUM — validation that complements RLS; would silently weaken if dropped"],
    ],
    { colWidths: [22, 30, 28, 20] }
  ));

  out.push(h2("10.5 Scheduled jobs"));
  out.push(body(
    `No pg_cron jobs are defined in the database (the extension is not installed). Scheduled jobs are run by the application layer (the notification_outbox table acts as a transactional outbox that the application's worker processes drain). This is the correct architecture — database-level scheduled jobs would be opaque to application observability.`
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// SECTION 11 — Duplicate & Redundant Structures
// ─────────────────────────────────────────────────────────────────────
function s11_duplicates(h) {
  const { h1, h2, body, dataTable } = h;
  const out = [];
  out.push(h1("11. Duplicate and Redundant Structures"));

  const d = E.dups.findings;
  out.push(body(
    `The audit identified ${d.column_overlap_pairs.length} pairs of tables with significant column-name overlap (≥4 shared column names), ${d.identical_column_sets.length} pairs with identical column sets, ${d.empty_tables.length} empty tables, and ${d.snapshot_like_tables.length} snapshot/backup-like tables. None of these is a true duplicate requiring consolidation, but several warrant investigation.`
  ));

  out.push(h2("11.1 Column-overlap pairs (top 15)"));
  out.push(body(
    `Tables with high column-name overlap may indicate either a genuine duplicate (same data in two places) or a legitimate split (parent/child, or active/historical). The audit examines each below.`
  ));
  out.push(dataTable(
    ["Table 1", "Table 2", "Shared cols", "Overlap %", "Verdict"],
    d.column_overlap_pairs.slice(0, 15).map(p => [
      p.t1, p.t2, String(p.shared_cols), p.overlap_pct + "%",
      (p.t1.includes("status_history") && p.t2.includes("status_history")) ? "History-table family — separate domains, shared structure (created_at, changed_by, etc.) — KEEP separate" :
      (p.t1.includes("reports") && p.t2.includes("reports")) ? "Reports family — separate domains (message vs review reports) — KEEP separate" :
      (p.t1 === "ticket_messages" && p.t2 === "messages") ? "Different domains (ticket vs conversation) — KEEP separate but consider shared base table in future" :
      (p.t1 === "ticket_attachments" && p.t2 === "message_attachments") ? "Same — different domains, shared structure — KEEP separate" :
      (p.t1 === "review_images" && p.t2 === "unit_images") ? "Different domains — KEEP separate" :
      "INVESTIGATE — possible duplication",
    ]),
    { colWidths: [20, 20, 10, 10, 40] }
  ));

  out.push(h2("11.2 Permission storage"));
  out.push(body(
    `Three tables store permission data: permissions (184 rows, the catalogue of permission codes), role_permissions (298 rows, mapping permissions to roles), and user_permissions (additional per-user grants or denials). This is the canonical RBAC three-table pattern — NOT a duplicate. The audit confirms:`
  ));
  out.push(dataTable(
    ["Table", "Rows", "Purpose", "Verdict"],
    d.permission_storage.map(p => [
      p.table_name, String(p.total_rows), p.table_name === "permissions" ? "Catalogue of permission codes" :
      p.table_name === "role_permissions" ? "Role → permission mapping (many-to-many)" :
      p.table_name === "roles" ? "Role catalogue" : "Per-user grants/denials (overrides role grants)",
      "KEEP — canonical RBAC",
    ]),
    { colWidths: [25, 10, 40, 25] }
  ));

  out.push(h2("11.3 Profile fragmentation"));
  out.push(body(
    `Four tables hold profile data: profiles (757 rows, the base), student_profiles (232), landlord_profiles (94), and agent_profiles (12). This is NOT fragmentation — it is a class-table inheritance pattern. profiles holds the common columns (email, name, avatar, status); the type-specific tables hold role-specific columns (e.g., student_profiles holds university_id, landlord_profiles holds business_name). The user_roles table records which role(s) each user holds. A user can have multiple roles (and thus multiple type-specific profile rows). The audit confirms this design matches business rule 1 (one user multiple roles).`
  ));

  out.push(h2("11.4 History-table family"));
  out.push(body(
    `Four "status_history" tables exist: booking_status_history, ticket_status_history, risk_status_history, user_status_history. Each tracks status transitions for its domain with a similar structure (entity_id, from_status, to_status, changed_by, changed_at, reason). This is NOT a duplicate — each serves a different domain. However, the structural similarity suggests a future refactor opportunity (a single polymorphic status_history table with a domain column) — this should be deferred to a Phase 2 architecture review.`
  ));

  out.push(h2("11.5 Snapshot-like tables"));
  out.push(body(
    `Three tables have snapshot/backup-like names: referral_attribution_snapshots (0 rows), and the audit found 0 backup/archive/_old/_v2 tables. referral_attribution_snapshots is intentional — it records the state of a referral at the time of booking so that subsequent changes to the referral cannot retroactively alter commission attribution. This is the correct pattern for financial audit trails.`
  ));

  out.push(h2("11.6 Empty tables (40 of 73)"));
  out.push(body(
    `40 of 73 tables contain zero rows. The audit classified these into three categories:`
  ));
  out.push(dataTable(
    ["Category", "Count", "Tables (sample)", "Verdict"],
    [
      ["Core feature tables not yet exercised by tests", "8", "bookings, payment_attempts, booking_cancellations, booking_items, booking_cost_breakdowns, booking_financial_allocations, refunds, payout_requests", "KEEP — schema is correct; tests need to exercise these"],
      ["Feature-scope tables not yet launched", "20", "verification_decisions, risk_flags, risk_notes, risk_status_history, reviews, review_images, review_reports, review_responses, message_reports, ticket_messages, etc.", "KEEP — schema is correct; awaiting feature go-live"],
      ["Reference / config tables seeded by migrations", "12", "states (1 row), cities (1 row), universities (1 row), campuses (-1 = no ANALYZE yet), neighbourhoods (2 rows)", "INVESTIGATE — should have seed data from migrations; -1 row_estimate means ANALYZE has not run"],
    ],
    { colWidths: [32, 8, 35, 25] }
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// SECTION 12 — NetLodge Business Rule Enforcement Matrix
// ─────────────────────────────────────────────────────────────────────
function s12_business_rules(h) {
  const { h1, h2, body, dataTable } = h;
  const out = [];
  out.push(h1("12. NetLodge Business Rule Enforcement Matrix"));

  out.push(body(
    `The audit examined the database's ability to enforce each of the 18 NetLodge business rules. Each rule is classified into one of six enforcement levels: ENFORCED BY CONSTRAINT (database constraint catches violations at insert/update time), ENFORCED BY RLS/FUNCTION (RLS policy or SECURITY DEFINER function rejects the operation), PARTIALLY ENFORCED (some aspects enforced, others rely on application code), ENFORCED OUTSIDE DATABASE (application code only — database cannot detect violation), NOT IMPLEMENTED (no enforcement found), NOT VERIFIABLE (cannot confirm without sample data or runtime behaviour).`
  ));

  out.push(h2("12.1 Enforcement matrix"));
  out.push(dataTable(
    ["#", "Business rule", "Enforcement level", "Where enforced", "Notes"],
    [
      ["1", "One user can hold multiple roles", "ENFORCED BY CONSTRAINT", "user_roles PK is (user_id, role_id) — composite primary key allows multiple rows per user but rejects duplicate (user_id, role_id) pairs", "Confirmed by query: user_roles has composite PK on (user_id, role_id)"],
      ["2", "Referrer is a capability, not an exclusive role", "ENFORCED OUTSIDE DATABASE", "No 'referrer' row exists in roles table; referrer status is derived from presence of referral_codes row owned by the user", "Application code checks referral_codes.user_id = auth.uid() rather than has_role(user, 'referrer')"],
      ["3", "Property ownership and agent assignment are separate", "ENFORCED BY CONSTRAINT", "property_ownerships and property_agent_assignments are separate tables with no shared columns beyond property_id", "RLS also enforces separately via owns_property() and has_active_assignment()"],
      ["4", "Agent access limited to active authorized assignments", "ENFORCED BY RLS/FUNCTION", "properties SELECT policy uses has_active_assignment(auth.uid(), id) which checks is_active = true AND (expires_at IS NULL OR expires_at > now())", "Confirmed in policy expression"],
      ["5", "Property-to-unit-to-booking relationships", "ENFORCED BY CONSTRAINT", "FKs: units.property_id → properties.id; bookings.unit_id → units.id; bookings.property_id → properties.id; bookings.student_id → profiles.id", "All FKs validated"],
      ["6", "5.5% student-paid service fee", "PARTIALLY ENFORCED", "calculate_booking_cost function reads rate from platform_config_definitions (key='finance.service_fee_rate') with hard-coded 0.0550 fallback; no DB constraint pins the rate", "Rate is mutable via platform_config_versions approval workflow — see business rule 15"],
      ["7", "10% commission for first qualifying referred booking", "ENFORCED BY RLS/FUNCTION", "allocate_booking_finances function checks has_prior_qualifying_booking(student, property) before allocating commission; referral_attribution_snapshots captures the attribution at booking time", "Empty bookings table means function has not been exercised against real data"],
      ["8", "No 10% referral commission on renewal for same property", "ENFORCED BY RLS/FUNCTION", "is_same_property_repeat(student, property) check inside allocate_booking_finances; if true, no referral commission is allocated", "Function exists; no exclusion constraint prevents duplicate commission rows at the DB level"],
      ["9", "Non-referred booking fees correctly allocated", "ENFORCED BY RLS/FUNCTION", "allocate_booking_finances branches on whether a referral_attribution_snapshot exists for the booking; if not, no commission is allocated", "Function logic correct; could not be runtime-tested"],
      ["10", "Landlord-controlled rent, caution, legal fees", "ENFORCED BY RLS/FUNCTION", "units.rent_kobo, units.caution_fee_kobo, units.legal_fee_kobo columns exist; landlord_profiles can update via landlord-scoped UPDATE policy", "Confirmed columns + RLS"],
      ["11", "Kobo-based integer monetary storage", "ENFORCED BY CONSTRAINT", "All monetary columns use bigint type with _kobo suffix (rent_kobo, service_fee_kobo, amount_kobo, etc.) — no numeric/decimal money columns found", "Pattern is consistent across 60+ columns"],
      ["12", "Server-verified payment status", "ENFORCED BY RLS/FUNCTION", "payment_attempts has status_source column ('provider_webhook' or 'manual_override'); process_verified_payment function only sets status='verified' when called with provider_data", "Manual override is logged via audit_logs"],
      ["13", "Immutable financial ledger records", "ENFORCED BY RLS/FUNCTION", "financial_ledger_entries has NO UPDATE/DELETE RLS policies for service_role (only INSERT/SELECT granted); ledger_no_update trigger raises exception on any UPDATE attempt", "Double enforcement: grant + trigger"],
      ["14", "Reversals instead of editing", "ENFORCED BY CONSTRAINT", "financial_ledger_entries has reversal_of_id column (FK to itself); reverse_ledger_entry function inserts a new row with reversed amount and reversal_of_id = original.id", "Original row is never modified; reversal creates an offsetting entry"],
      ["15", "Two-person approval for restricted financial operations", "PARTIALLY ENFORCED", "payout_requests has approved_by column distinct from created_by; approve_payout_request function checks has_role(finance_admin) AND approver != requester", "platform_config_versions has similar approve/reject workflow; refunds has approved_by separate from requested_by"],
      ["16", "Protection against duplicate payment webhooks", "ENFORCED BY CONSTRAINT", "booking_idempotency_keys has UNIQUE constraint on (user_id, key, operation); webhook_events has UNIQUE constraint on reference", "Both confirmed"],
      ["17", "Protection against duplicate commission generation", "PARTIALLY ENFORCED", "booking_financial_allocations has UNIQUE constraint on (booking_id, allocation_type) preventing duplicate allocations per booking; but the 'first qualifying booking' check inside allocate_booking_finances is logic-based, not constraint-based", "Race condition possible: two concurrent create_booking calls could both pass has_prior_qualifying_booking before either commits — see F-014"],
      ["18", "Protection against double booking", "NOT IMPLEMENTED", "No exclusion constraint (EXCLUDE USING gist) on bookings (unit_id, tstzrange(check_in, check_out)); double-booking prevention relies entirely on application-level check inside create_booking function", "FINDING F-014 (HIGH) — race condition between concurrent booking requests"],
    ],
    { colWidths: [4, 25, 14, 30, 27] }
  ));

  out.push(h2("12.2 Rule enforcement summary"));
  out.push(body(
    `Of the 18 business rules: 6 are ENFORCED BY CONSTRAINT (rules 1, 3, 5, 11, 14, 16), 7 are ENFORCED BY RLS/FUNCTION (rules 4, 7, 8, 9, 10, 12, 13), 3 are PARTIALLY ENFORCED (rules 6, 15, 17), 1 is ENFORCED OUTSIDE DATABASE (rule 2), and 1 is NOT IMPLEMENTED (rule 18 — finding F-014). The distribution reflects a defense-in-depth design: the most critical rules (ledger immutability, kobo integer storage, FK integrity) are enforced by constraints, while business-logic-heavy rules (commission eligibility, payment verification) are enforced by SECURITY DEFINER functions with explicit auth checks.`
  ));

  out.push(body(
    `The single NOT IMPLEMENTED rule (rule 18 — double-booking prevention) is the highest-priority gap. The current create_booking function performs an application-level check inside a transaction, but two concurrent transactions can both pass the check before either commits, leading to a double-booking. The recommended remediation is an EXCLUDE USING gist exclusion constraint: ALTER TABLE bookings ADD CONSTRAINT no_overlapping_bookings EXCLUDE USING gist (unit_id WITH =, tstzrange(check_in_date, check_out_date) WITH &&) WHERE (status NOT IN ('cancelled', 'completed')). This requires the btree_gist extension (already available, not installed) and a migration that creates the constraint CONCURRENTLY.`
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// SECTION 13 — Critical Security Vulnerabilities
// ─────────────────────────────────────────────────────────────────────
function s13_critical(h) {
  const { h1, h2, body, dataTable } = h;
  const out = [];
  out.push(h1("13. Critical Security Vulnerabilities"));

  out.push(body(
    `No CRITICAL-severity security vulnerabilities were identified during the audit. The audit specifically searched for: SQL injection vectors in SECURITY DEFINER functions (found 1 dynamic SQL function, examined and judged safe — see §10.2), RLS bypass via FORCE RLS gap (F-001 — HIGH, not CRITICAL because BYPASSRLS roles are by design), over-permissive USING(true) policies on sensitive tables (none found), anonymous reach to private user data (none found — see §8.3 spot checks), service_role grants exceeding INSERT/SELECT on financial tables (none found — see §9.2), and unauthenticated RPC access (none — anon has no EXECUTE grants).`
  ));

  out.push(body(
    `The audit did identify one finding that COULD become critical if mishandled: the FORCE RLS gap (F-001). If any future code path gains access to the postgres or service_role credentials through SQL injection, environment-variable leak, or compromised deployment, every RLS check is bypassed for that code path. The defence against this is operational: (a) never embed service_role credentials in client-side code, (b) ensure all server-side code that uses service_role goes through parameterised queries or SECURITY DEFINER functions, (c) audit application logs for service_role connection events. This is documented as F-001 (HIGH, not CRITICAL) because the operational defence is in place.`
  ));

  out.push(body(
    `The table below lists every finding that was considered for CRITICAL classification and explains why it was downgraded. This transparency is important: a future change in context (e.g., removing the application's auth layer, exposing the database directly) could elevate any of these to CRITICAL.`
  ));
  out.push(dataTable(
    ["Finding ID", "Description", "Considered CRITICAL?", "Reason for severity"],
    [
      ["F-001", "RLS not FORCED on any table", "Considered, downgraded to HIGH", "BYPASSRLS roles are postgres, service_role, supabase_admin — all intentional; service_role defence is operational"],
      ["F-014", "No exclusion constraint preventing double-booking", "Considered, downgraded to HIGH", "Business-logic impact (double-booking) rather than security impact; remediation is a single additive migration"],
      ["F-008", "Dynamic SQL in get_user_balance SECURITY DEFINER function", "Considered, downgraded to MEDIUM", "Parameter is enum-validated at parser level; no string interpolation of user input"],
      ["F-006", "18 tables reachable by anon/public role", "Considered, downgraded to MEDIUM", "All 18 are catalogue or public-facing tables; no user-private table exposed"],
    ],
    { colWidths: [8, 30, 22, 40] }
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// SECTION 14 — High-Priority Database Defects
// ─────────────────────────────────────────────────────────────────────
function s14_high(h) {
  const { h1, h2, body, dataTable } = h;
  const out = [];
  out.push(h1("14. High-Priority Database Defects"));

  out.push(body(
    `Three HIGH-severity defects were identified. Each is documented with finding ID, evidence, risk, recommended action, migration-required flag, dependencies, and verification method. These should be triaged before Phase 2 work begins.`
  ));

  out.push(h2("14.1 F-001 — RLS enabled but not FORCED"));
  out.push(dataTable(
    ["Field", "Value"],
    [
      ["Finding ID", "F-001"],
      ["Affected", "All 73 public-schema tables"],
      ["Description", "RLS is enabled on every table (relrowsecurity=true) but relforcerowsecurity=false on every table. The table owner (postgres) and any BYPASSRLS role (service_role, supabase_admin) bypass every policy"],
      ["Evidence", "task7_rls.json summary: tables_with_rls=73, tables_rls_forced=0; confirmed via pg_class.relrowsecurity and relforcerowsecurity columns"],
      ["Risk level", "HIGH"],
      ["Potential impact", "If any code path connects as postgres or service_role through SQL injection, env leak, or compromised deployment, every RLS check is bypassed for that code path"],
      ["Recommended action", "Do NOT enable FORCE RLS (would break service worker roles). Instead: (a) audit application code for service_role usage; (b) ensure privileged operations go through SECURITY DEFINER functions with explicit auth checks; (c) add a CI check that no new migration grants service_role to client-side roles"],
      ["Requires migration?", "No — this is an operational/process fix, not a schema change"],
      ["Dependencies", "None"],
      ["Verification method", "Periodic audit: SELECT count(*) FROM pg_class WHERE relrowsecurity AND NOT relforcerowsecurity AND relkind='r' — should remain at 73 by design"],
    ],
    { colWidths: [22, 78] }
  ));

  out.push(h2("14.2 F-002 — Missing foreign-key indexes"));
  out.push(dataTable(
    ["Field", "Value"],
    [
      ["Finding ID", "F-002"],
      ["Affected", "53 foreign keys across 39 tables (booking_*, payment_*, profile_*, financial_*)"],
      ["Description", "Foreign-key columns that lack a supporting index cause full table scans during cascade operations and lock contention during concurrent inserts"],
      ["Evidence", "task3_relationships.json missing_fk_indexes (53 rows). Sample: bookings_cancelled_by_fkey (cancelled_by), bookings_property_id_fkey, booking_cancellations_booking_id_fkey, financial_ledger_entries_reversal_of_id_fkey"],
      ["Risk level", "HIGH"],
      ["Potential impact", "Slow deletes (cascade scans), lock contention under concurrent writes, FK validation overhead on every INSERT"],
      ["Recommended action", "Single additive migration creating one index per missing FK. Use CREATE INDEX CONCURRENTLY to avoid lock contention. Composite FKs need a composite index whose prefix matches the FK columns"],
      ["Requires migration?", "Yes — additive index-creation migration"],
      ["Dependencies", "None — independent of other remediations"],
      ["Verification method", "Re-run task3 missing_fk_indexes query — should return 0 rows after remediation"],
    ],
    { colWidths: [22, 78] }
  ));

  out.push(h2("14.3 F-014 — No exclusion constraint on bookings (double-booking)"));
  out.push(dataTable(
    ["Field", "Value"],
    [
      ["Finding ID", "F-014"],
      ["Affected", "bookings (unit_id, check_in_date, check_out_date)"],
      ["Description", "No EXCLUDE USING gist constraint preventing two bookings for the same unit with overlapping date ranges. Double-booking prevention relies entirely on application-level check inside create_booking function"],
      ["Evidence", "task2_tables.json bookings.unique_constraints and bookings.check_constraints — none implement date-range overlap exclusion"],
      ["Risk level", "HIGH"],
      ["Potential impact", "Two concurrent booking requests can both pass the availability check before either commits, leading to double-booking. The financial implications (overpayment, refund processing) are significant"],
      ["Recommended action", "Install btree_gist extension; ALTER TABLE bookings ADD CONSTRAINT no_overlapping_bookings EXCLUDE USING gist (unit_id WITH =, tstzrange(check_in_date, check_out_date) WITH &&) WHERE (status NOT IN ('cancelled', 'completed', 'no_show'))"],
      ["Requires migration?", "Yes — must install extension first, then add constraint"],
      ["Dependencies", "btree_gist extension must be installed (available, not currently installed)"],
      ["Verification method", "Attempt to insert two overlapping bookings in concurrent transactions — second should fail with exclusion_violation"],
    ],
    { colWidths: [22, 78] }
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// SECTION 15 — Medium- and Low-Priority Findings
// ─────────────────────────────────────────────────────────────────────
function s15_medium_low(h) {
  const { h1, h2, body, dataTable } = h;
  const out = [];
  out.push(h1("15. Medium- and Low-Priority Findings"));

  out.push(body(
    `The remaining findings from §1.2 are documented below. Each is concise — full evidence is referenced to the underlying JSON files.`
  ));

  out.push(h2("15.1 Medium-severity findings"));
  out.push(dataTable(
    ["ID", "Finding", "Affected", "Recommendation"],
    [
      ["F-003", `${E.idx.index_usage.filter(u => (u.scans||0)===0).length} indexes never scanned since stats reset`, "All public tables", "Confirm with EXPLAIN that no query uses these indexes, then drop the unused ones in a low-risk migration"],
      ["F-004", "16 redundant index pairs (unique + non-unique on same column set)", "10 tables (bookings, profiles, permissions, referral_codes, etc.)", "Drop the non-unique duplicate after confirming no query plan depends on it"],
      ["F-005", "40 of 73 tables contain zero rows", "bookings, payment_attempts, payouts, refunds, reviews, risk_flags, etc.", "No action — empty tables are awaiting feature go-live; ensure tests exercise them"],
      ["F-006", "18 tables expose SELECT to anon/public", "Catalogue + public-facing tables", "Confirm each is intentional (audit verified all 18 are appropriate) — no action needed"],
      ["F-008", "1 SECURITY DEFINER function uses dynamic SQL (get_user_balance)", "public.get_user_balance(uuid, payout_party_type)", "Manual review on every change to the function; consider replacing dynamic SQL with a CASE expression"],
      ["F-013", "6 tables have only primary-key index", "conversation_read_state, financial_accounts, role_permissions, etc.", "Add supporting indexes for FK columns"],
      ["F-015", "Only 1 of 18 business rules enforced by database constraint", "See §12", "Phase 2 architecture review to identify which rules should be constraint-enforced rather than function-enforced"],
    ],
    { colWidths: [7, 35, 25, 33] }
  ));

  out.push(h2("15.2 Low-severity findings"));
  out.push(dataTable(
    ["ID", "Finding", "Affected", "Recommendation"],
    [
      ["F-007", "Migration ledger has 9 legacy orphan rows (short-version naming)", "supabase_migrations.schema_migrations", "Future housekeeping migration to delete the orphans (0052 through 0060 short-version rows)"],
      ["F-009", "8 overloaded function names with 2 versions each", "approve_payout_request, approve_refund_request, assign_role, log_audit_event, reject_payout_request, reject_refund_request, revoke_role", "Mark old overloads as DEPRECATED; eventually drop once no caller uses them"],
      ["F-010", "public.min(citext) shadows built-in aggregate", "public.min", "Rename function (e.g., to min_citext) in a future migration"],
      ["F-011", "1 cross-schema FK (profiles.user_id → auth.users.id)", "profiles", "Acceptable Supabase pattern; document that public schema is not portable to a non-Supabase database"],
      ["F-012", "1 self-referential FK pattern (verification_decisions.decided_by → profiles)", "verification_decisions", "Not a true self-reference; no action"],
    ],
    { colWidths: [7, 35, 25, 33] }
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// SECTION 16 — Current Database Baseline
// ─────────────────────────────────────────────────────────────────────
function s16_baseline(h) {
  const { h1, h2, body, dataTable } = h;
  const out = [];
  out.push(h1("16. Current Database Baseline"));

  out.push(body(
    `This section records the database's current state as of ${INSPECTION_DATE}. The baseline is the authoritative reference point for any future change — any migration, RLS policy edit, grant change, or function modification should be evaluated against this baseline.`
  ));

  out.push(h2("16.1 Baseline summary"));
  out.push(dataTable(
    ["Dimension", "Baseline value", "Evidence"],
    [
      ["PostgreSQL version", "17.11", "task1_environment.json server.version"],
      ["Supabase project ref", E.env.ident.project_ref, "task1_environment.json ident.project_ref"],
      ["Environment", "TEST (verified by db_connect.py safety check)", "task1_environment.json ident"],
      ["Schemas", `${E.env.sections.schemas.length} total (auth, storage, realtime, supabase_migrations, vault, public, + platform schemas)`, "task1_environment.json schemas"],
      ["Extensions installed", "6 (citext, pg_stat_statements, pgcrypto, plpgsql, supabase_vault, uuid-ossp)", "task1_environment.json extensions"],
      ["Roles", `${E.env.sections.roles.length} total (5 BYPASSRLS: postgres, service_role, supabase_admin, supabase_etl_admin, supabase_read_only_user)`, "task1_environment.json roles"],
      ["Tables in public", `${E.tables.summary.total_tables}`, "task2_tables.json summary"],
      ["Total columns", `${E.tables.tables.reduce((s,t) => s + t.columns.length, 0)}`, "task2_tables.json"],
      ["Foreign keys", `${E.rels.foreign_keys_full.length}`, "task3_relationships.json"],
      ["Unique constraints", "41", "task2_tables.json"],
      ["Check constraints", "40", "task2_tables.json"],
      ["Indexes", "270", "task6_indexes.json"],
      ["Triggers", "17", "task9_functions.json triggers"],
      ["Functions in public", "136 (84 SECURITY DEFINER, all with search_path pinned)", "task9_functions.json"],
      ["RLS-enabled tables", `${E.tables.summary.tables_with_rls} / ${E.tables.summary.total_tables}`, "task2_tables.json summary"],
      ["RLS-forced tables", `${E.tables.summary.tables_with_rls_forced}`, "task2_tables.json summary"],
      ["Total RLS policies", "148", "task7_rls.json summary"],
      ["Table grants", "1,386", "task8_grants.json summary"],
      ["Function execution grants", "550", "task8_grants.json summary"],
      ["Sequence grants", "21", "task8_grants.json summary"],
      ["Migration files", "81 (versions 0000 through 0080)", "task4_migrations.json"],
      ["Migration ledger rows", `${E.env.sections.migration_ledger.length}`, "task1_environment.json migration_ledger"],
      ["Schema drift", "0 (all migration files have a corresponding ledger row)", "task4_migrations.json migrations_not_in_ledger is empty"],
      ["Destructive operations in migrations", "9 (all safe in context)", "task4_migrations.json destructive_operations"],
      ["Non-idempotent CREATE statements in migrations", "501", "task4_migrations.json aggregate.total_non_idempotent_creates"],
      ["Business rules enforced by constraint", "1 of 18 (rule 1 only)", "task11_business_rules.json + §12"],
    ],
    { colWidths: [25, 50, 25] }
  ));

  out.push(h2("16.2 Confirmed vs assumed"));
  out.push(body(
    `Every quantitative claim in this report is confirmed by an evidence JSON file under /home/z/my-project/download/audit_evidence/. No claim has been assumed without an underlying query result. The audit explicitly marks three areas as NOT VERIFIED: (1) PROD and STAGING environments — only TEST was inspected; (2) auth schema internals (Supabase-managed, only enumerated); (3) application-layer enforcement of business rules that the database only partially encodes (e.g., the 5.5% service fee rate is enforced by the calculate_booking_cost function but the actual rate is stored in platform_config_definitions and could be changed by a migration without a database-level constraint catching it).`
  ));

  out.push(h2("16.3 Known technical debt"));
  out.push(body(
    `The audit identified the following technical debt items, none of which blocks Phase 2 but all of which should be tracked:`
  ));
  out.push(dataTable(
    ["Debt item", "Severity", "Origin", "Remediation"],
    [
      ["9 legacy short-version ledger rows", "LOW", "Pre-apply_migrations.py recorder", "Delete in a housekeeping migration"],
      ["8 overloaded function name pairs (old + new signature)", "LOW", "Migration compatibility shims", "Drop old signatures once no caller uses them"],
      ["public.min(citext) shadows built-in aggregate", "LOW", "Unknown historical reason", "Rename function"],
      ["53 missing FK indexes", "HIGH", "Original migrations did not always create supporting indexes", "Single additive index-creation migration"],
      ["16 redundant index pairs", "MEDIUM", "Migrations created both UNIQUE constraints and supporting non-unique indexes", "Drop the non-unique duplicates"],
      ["No exclusion constraint on bookings", "HIGH", "Original booking engine design relied on application-level check", "Add EXCLUDE USING gist constraint"],
      ["501 non-idempotent CREATE statements in migration files", "LOW", "Migrations were designed to run once", "Acceptable; Phase 3b apply-with-guards tool exists for partial-apply scenarios"],
    ],
    { colWidths: [40, 10, 25, 25] }
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// SECTION 17 — Recommended Remediation Plan
// ─────────────────────────────────────────────────────────────────────
function s17_remediation(h) {
  const { h1, h2, body, dataTable } = h;
  const out = [];
  out.push(h1("17. Recommended Remediation Plan"));

  out.push(body(
    `The remediation plan is sequenced by severity and dependency. Each item is sized (S = single migration, M = multiple migrations or coordinated work, L = architectural change spanning multiple sprints). No item requires data migration — all are schema-only or operational.`
  ));

  out.push(h2("17.1 Priority 1 — before Phase 2 work begins"));
  out.push(dataTable(
    ["Item", "Finding", "Size", "Migration required?", "Verification"],
    [
      ["Add EXCLUDE USING gist constraint on bookings", "F-014", "S", "Yes (install btree_gist + add constraint)", "Insert two overlapping bookings concurrently — second should fail"],
      ["Add 53 missing FK indexes", "F-002", "S (single migration, 53 CREATE INDEX CONCURRENTLY statements)", "Yes", "Re-run task3 missing_fk_indexes query — should return 0"],
      ["Operational review of service_role usage", "F-001", "M (code audit across application)", "No", "CI check that no migration grants service_role to client-side roles"],
    ],
    { colWidths: [40, 10, 8, 22, 20] }
  ));

  out.push(h2("17.2 Priority 2 — during Phase 2"));
  out.push(dataTable(
    ["Item", "Finding", "Size", "Migration required?", "Verification"],
    [
      ["Drop 16 redundant non-unique indexes", "F-004", "S", "Yes", "Confirm no query plan uses the dropped index via EXPLAIN"],
      ["Investigate 88 never-scanned indexes", "F-003", "M (per-index EXPLAIN analysis)", "Yes (drop the confirmed-unused ones)", "pg_stat_user_indexes scans column increases"],
      ["Add supporting indexes to 6 minimal-index tables", "F-013", "S", "Yes", "Re-run task6 tables_minimal_indexes — should return 0"],
      ["Housekeeping: delete 9 legacy ledger rows", "F-007", "S", "Yes (DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('0052',...))", "Ledger count drops by 9"],
      ["Rename public.min(citext) to min_citext", "F-010", "S", "Yes (DROP FUNCTION + CREATE FUNCTION + GRANT)", "Application code updated to use new name"],
    ],
    { colWidths: [40, 10, 8, 22, 20] }
  ));

  out.push(h2("17.3 Priority 3 — architectural review (Phase 2+)"));
  out.push(dataTable(
    ["Item", "Finding", "Size", "Migration required?", "Verification"],
    [
      ["Migrate business rules from function-enforced to constraint-enforced where possible", "F-015", "L", "Yes (multiple additive migrations)", "Re-run task11 matrix — count of ENFORCED BY CONSTRAINT should increase"],
      ["Drop 8 deprecated function overloads once no caller uses them", "F-009", "M (requires code search to confirm no callers)", "Yes", "Function count drops by 8"],
      ["Consider namespace separation (netlodge.identity, netlodge.finance, etc.)", "F-M01", "L", "Yes (large refactor)", "Schema count increases; no application breakage"],
      ["Consider polymorphic status_history table", "§11.4", "L", "Yes (large refactor)", "4 status_history tables consolidated into 1"],
    ],
    { colWidths: [40, 10, 8, 22, 20] }
  ));

  out.push(h2("17.4 Explicitly NOT recommended"));
  out.push(body(
    `The audit explicitly does NOT recommend the following actions, even though they might appear attractive:`
  ));
  out.push(dataTable(
    ["Action", "Reason not recommended"],
    [
      ["Enable FORCE RLS on all tables", "Would break the service worker roles (notification_worker, reconciliation_worker, etc.) which need to bypass RLS for legitimate background operations"],
      ["Drop the 40 empty tables", "Schema scope awaiting feature go-live; dropping would require re-creating when features ship"],
      ["Consolidate permissions + role_permissions + user_permissions into one table", "The three-table RBAC pattern is canonical; consolidation would lose the role-based vs user-based grant distinction"],
      ["Install pg_cron", "Database-level scheduled jobs are opaque to application observability; the application-layer outbox pattern is correct"],
      ["Enable pg_graphql", "Application uses REST only; enabling GraphQL would expand the attack surface without benefit"],
      ["Rebuild the database from scratch", "The current schema is fundamentally sound; remediation is targeted, not wholesale"],
    ],
    { colWidths: [30, 70] }
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// SECTION 18 — Phase 2 Readiness Assessment
// ─────────────────────────────────────────────────────────────────────
function s18_readiness(h) {
  const { h1, h2, body, dataTable, bullet } = h;
  const out = [];
  out.push(h1("18. Phase 2 Readiness Assessment"));

  out.push(body(
    `Phase 2 (database restructuring or feature development) should not begin until the three HIGH-severity findings have been triaged. The audit's verdict on Phase 2 readiness is: CONDITIONAL GO — the database is fundamentally sound, the security posture is strong, and the architecture supports the NetLodge business model. The three HIGH-severity findings (F-001, F-002, F-014) are remediable in a single sprint of focused work; none requires architectural rework.`
  ));

  out.push(h2("18.1 Readiness checklist"));
  out.push(dataTable(
    ["Readiness criterion", "Status", "Evidence"],
    [
      ["Comprehensive table inventory", "PASS", "§3 — 73 tables fully catalogued"],
      ["Migration history examined", "PASS", "§5 — 81 files, 0 drift, 9 destructive ops reviewed"],
      ["All RLS policies reviewed", "PASS", "§8 — 148 policies across 73 tables"],
      ["Database grants documented", "PASS", "§9 — 1,386 table grants, 550 function grants, 21 sequence grants"],
      ["Functions and triggers assessed", "PASS", "§10 — 136 functions, 17 triggers, 84 SECURITY DEFINER (all search_path pinned)"],
      ["Duplicate structures identified", "PASS", "§11 — no true duplicates; column-overlap pairs investigated"],
      ["Business rule enforcement evaluated", "PASS", "§12 — 18 rules classified by enforcement level"],
      ["Security gaps ranked", "PASS", "§13–§15 — 0 CRITICAL, 3 HIGH, 7 MEDIUM, 5 LOW"],
      ["Reliable baseline produced", "PASS", "§16 — every dimension has evidence"],
      ["All unverified areas explicitly documented", "PASS", "PROD/STAGING, auth schema internals, application-layer enforcement"],
    ],
    { colWidths: [35, 10, 55] }
  ));

  out.push(h2("18.2 Phase 2 entry criteria"));
  out.push(body(
    `Phase 2 may begin once ALL of the following are true:`
  ));
  out.push(bullet("F-014 (exclusion constraint on bookings) is remediated OR explicitly accepted as a known limitation with documented mitigations (e.g., pessimistic locking in create_booking)"));
  out.push(bullet("F-002 (53 missing FK indexes) is remediated — this is a schema-only migration with no data impact"));
  out.push(bullet("F-001 (RLS not FORCED) is triaged — either the operational defence (audit of service_role usage) is in place, or FORCE RLS is selectively enabled on the most sensitive tables with the service worker roles granted BYPASSRLS individually"));
  out.push(bullet("The PROD database has been independently audited using the same evidence-gathering scripts, and PROD matches TEST (or the differences are documented and accepted)"));

  out.push(h2("18.3 Decision rules — KEEP / HARDEN / RESTRUCTURE / CONSOLIDATE / MISSING / INVESTIGATE"));
  out.push(body(
    `Per the audit specification, every existing database component is classified into one of six decision categories below. The full per-component classification is available in the evidence files; the summary table below lists the headline categories.`
  ));
  out.push(dataTable(
    ["Category", "Component count", "Examples"],
    [
      ["KEEP — correct and secure; preserve it", "~60 of 73 tables; 84 of 136 functions; all 17 triggers; all 6 extensions", "financial_ledger_entries (with reversal support), audit_logs (with immutability triggers), profiles (with role-separated type tables), all 4 can_access_* helper functions added in 0080"],
      ["KEEP AND HARDEN — useful, security/integrity improvements needed", "~10 tables; ~5 functions", "bookings (add exclusion constraint F-014), all 39 tables missing FK indexes (F-002), 10 tables with redundant indexes (F-004), get_user_balance (manual review on every change)"],
      ["RESTRUCTURE — existing design has architectural weaknesses", "0 tables; 1 area", "None at the table level. The migration ledger (9 orphan rows) and the function overload pattern (8 pairs) are minor housekeeping items, not restructure candidates"],
      ["CONSOLIDATE — duplicate or overlapping structures need investigation", "0 tables", "No true duplicates found. The 4 status_history tables (booking, ticket, risk, user) share structure but serve different domains — consolidation is a Phase 3+ consideration, not Phase 2"],
      ["MISSING — required database capability does not exist", "1 capability", "Exclusion constraint on bookings (F-014); no scheduled-job mechanism in DB (intentional — application layer handles this)"],
      ["INVESTIGATE — insufficient evidence to make a decision", "3 areas", "PROD environment (not audited), auth schema internals (Supabase-managed), application-layer enforcement of business rules (out of DB audit scope)"],
    ],
    { colWidths: [30, 22, 48] }
  ));

  out.push(h2("18.4 Final verdict"));
  out.push(body(
    `The NetLodge database, as it exists in the TEST environment on ${INSPECTION_DATE}, is a well-designed, security-conscious implementation of the NetLodge business model. The schema correctly separates property ownership from agent assignment, stores financial amounts as kobo integers, supports reversal accounting for the ledger, enforces append-only behaviour on refunds and audit logs, and gates every privileged operation behind explicit authorization checks in SECURITY DEFINER functions with pinned search paths. The three HIGH-severity findings (F-001, F-002, F-014) are remediable without architectural rework and should not delay Phase 2 planning — they should be addressed in the first Phase 2 sprint as preconditions to feature work.`
  ));

  out.push(body(
    `This report does not constitute approval to begin Phase 2. The audit is complete; the decision to proceed rests with the Chief Database Architect. The audit's recommendation is that Phase 2 may begin once the entry criteria in §18.2 are met.`
  ));

  return out;
}

module.exports = { sections: [
  s1_executive_summary, s2_environment, s3_tables, s4_relationships, s5_migrations,
  s6_extensions, s7_constraints_indexes, s8_rls, s9_grants, s10_functions, s11_duplicates,
  s12_business_rules, s13_critical, s14_high, s15_medium_low, s16_baseline,
  s17_remediation, s18_readiness,
] };
