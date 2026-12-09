# NetLodge Database Rebuild — Execution Plan

**Status:** In progress — discovery and recovery gate  
**Target:** Supabase TEST project `mmepornkpjfuvsmbzrlg` (PostgreSQL 17.11)  
**Working branch:** `rebuild/fresh-supabase-foundation`  
**Default branch:** `main`

## 1. Non-negotiable safety rules

- Do not drop schemas, tables, auth users, storage objects, or migration history until a complete recovery point has been created and independently restored.
- Do not apply a new baseline to the live TEST project while its existing application schema is present.
- Keep the existing migration chain immutable in Git history. A clean baseline is a new, reviewed artifact; historical migrations are archived, not silently erased.
- Never copy production secrets, service-role keys, payment credentials, or personal data into Git.
- Rebuild and verify on an isolated database first. Only then schedule the controlled TEST reset and deployment.

## 2. Discovery snapshot (2026-12-09)

| Item | Observed |
|---|---:|
| PostgreSQL | 17.11 |
| Applied migration ledger entries | 126 |
| Migration files in repository main | 116 |
| Live-only migration versions | 0114–0123 (10 entries) |
| Public base tables | 79 |
| Public views | 4 |
| Public routines | 350 |
| Public tables with RLS enabled | 79 |
| Auth users | 992 |

The 10 live-only versions must be recovered from the live migration ledger (or original commit history) and checked into source control before a fresh-install chain can be called complete.

## 3. Backup and recovery gate

The repository's `docs/rebuild/backup-validation-report.md` describes a PostgreSQL 17.11 **schema-only** dump and a separate seed-data artifact. However, the report's referenced dump and seed files are not currently present at the referenced Git paths. The report explicitly says application data is excluded. Therefore it is not evidence of a current, complete data backup.

Before any reset, create and verify:
1. A full logical backup of application data and schema (including required auth/storage data where supported and appropriate).
2. A separate backup/export of Supabase-managed configuration that is not included in a database dump (Auth settings, Storage buckets/policies, Edge Functions, secrets/configuration inventory, extensions, Realtime/publication configuration).
3. Checksums, object counts, row counts for critical business tables, and a documented restore test into a separate Supabase project or compatible isolated environment.
4. A written decision about whether the 992 existing Auth users and associated application records are to be retained, migrated, or intentionally discarded.

No reset is authorized by this plan until this gate passes.

## 4. Rebuild workstreams

### A. Migration provenance
- Export exact SQL for versions 0114–0123 from `supabase_migrations.schema_migrations` in bounded chunks.
- Verify every recovered statement against the live schema and function definitions.
- Reconcile the repository's 116 migration files with the 126-entry live ledger.
- Record hashes and source provenance for every migration.

### B. Canonical schema design
- Inventory all tables, columns, constraints, indexes, enums, triggers, views, functions, grants, RLS policies, storage objects, and extensions.
- Group the schema by bounded domains: identity/access, geography/catalogue, properties/inventory, verification, booking, payments/ledger, messaging/reviews, support/risk, audit/retention, platform configuration.
- Design a compact baseline with explicit dependency order and minimal public surface.
- Prefer SECURITY INVOKER. Where SECURITY DEFINER is essential, use a non-exposed owner-controlled schema, fixed search_path, explicit authorization checks, and least-privilege EXECUTE grants.
- Use security-invoker views where compatible; explicitly grant only required Data API privileges and pair public-schema access with RLS.
- Keep authorization claims in trusted app metadata/database relations, never user-editable user metadata.

### C. Reproducibility and automated checks
- Fresh-install replay on an isolated PostgreSQL 17.11/Supabase environment.
- Run schema diff against the intended canonical schema.
- Validate foreign keys, uniqueness, exclusion constraints, transaction invariants, and idempotent RPC behavior.
- Run RLS tests as anon, authenticated users across roles, and service_role.
- Run Supabase security/performance advisors and fix or document every finding.
- Add CI checks for migration ordering, SQL lint, fresh replay, schema drift, and forbidden secrets.

### D. Application compatibility
- Map existing Next.js routes and database calls to the canonical schema/RPC contracts.
- Remove the unused `z-ai-web-dev-sdk` dependency only after searching imports, runtime configuration, and build paths; replace any real functionality before removal.
- Keep API contracts backwards compatible during the rebuild where practical, with explicit adapters for breaking changes.

### E. Controlled cutover
- Freeze writes and take a final full backup.
- Verify restore and row-count checks.
- Apply the reviewed baseline and seed migrations to the TEST project only after explicit cutover approval.
- Run smoke tests and critical booking/payment/ledger invariants.
- Retain the backup and rollback procedure until acceptance.

## 5. Current security findings to address

Latest Supabase checks reported:
- 4 security-definer views.
- 2 SECURITY DEFINER functions executable by anon.
- 73 SECURITY DEFINER functions executable by authenticated (requires function-by-function intent and authorization review; not automatically all vulnerabilities).
- 6 functions with mutable search_path.
- 8 RLS auth-initplan/performance findings.
- 12 tables with multiple permissive policies.
- 1 duplicate index pair.
- `btree_gist` and `citext` installed in public.
- Leaked-password protection disabled.

These are remediation work items, not blanket instructions to revoke all function access. Each RPC and policy must be checked against the application authorization model.

## 6. Current execution boundary

Completed: GitHub rebuild branch created; repository and live Supabase inventory inspected; recovery gaps documented.

Not done: no migration files deleted; no live schema modified; no data deleted; no Auth users removed; no migration ledger reset; no production or TEST reset performed.

**Next action:** recover and verify migrations 0114–0123, inspect all backup/recovery artifacts, and build the canonical schema on an isolated disposable database.