# 01 — Codebase & Database Audit

**Project:** NetLodge
**Audit date:** 2026-11-09 (UTC)
**Auditor:** Principal Software Architect / Database Security Engineer
**Scope:** Full repository + TEST Supabase database, in preparation for the controlled rebuild.

---

## 0. Environment & safety baseline

| Item | Value |
|---|---|
| Git repo | `github.com/haycee-sama/netlodge` |
| Branch at audit | `main` |
| Commit at audit | `79d68758` ("Initial commit: Netlodge public frontend") |
| Working tree | clean (untracked: `docs/`, `scripts/` produced by rebuild prep) |
| TEST Supabase project ref | `mmepornkpjfuvsmbzrlg` |
| TEST database endpoint | `aws-0-eu-west-2.pooler.supabase.com` (pooler) |
| PROD project ref | **Not provided / not accessible.** No PROD credentials held. |
| PostgreSQL version | 17.11 |

### Safety conclusion

The only database reachable from this environment is the TEST project
(`mmepornkpjfuvsmbzrlg`). There are **no PROD credentials** in the environment,
so no operation can be redirected to PROD — it is protected by physical
unreachability, not merely by policy. The connection helper
(`scripts/db/db_connect.py`) additionally:

1. Verifies the TEST project ref is encoded in the DSN **before** opening any
   connection (catches a misconfigured PROD DSN up front).
2. Refuses any DSN containing `prod` / `production` markers.
3. Re-checks identity on the live connection (`assert_test_db`).

A live re-confirmation on 2026-11-09 returned
`database=postgres, user=postgres, project_ref=mmepornkpjfuvsmbzrlg`.

---

## 1. Repository state

After the prior cleanup pass that removed old role dashboards, API routes, docs,
migrations and scripts, the repository contains the public frontend plus shared
infrastructure:

### Present

| Path | Purpose |
|---|---|
| `src/app/(public)/` | Public marketing site (home, properties, universities, search, rooms, contact, terms, privacy, safety, how-it-works, help, cookies) |
| `src/app/{layout,error,global-error,loading,not-found,globals.css,robots,sitemap}` | Root app infrastructure |
| `src/components/{ui,shared,public}` | shadcn UI, shared components, public-site components |
| `src/components/admin/` | **Dead code** (admin dashboard removed; no consumers) |
| `src/hooks/` | `use-mobile`, `use-toast` |
| `src/lib/{analytics,auth,cache,cloudinary,config,hooks,i18n,notifications,paystack,security,supabase,types,utils,validators}` | Shared services |
| `src/lib/supabase/` | 18 service modules + `database.types.ts` referencing the **old** schema |
| `src/lib/auth/` | `auth-context.tsx` (root layout), `permissions.ts` (old permission map) |
| `public/` | Static assets |
| Build/config | `package.json`, `next.config.ts`, `tsconfig.json`, `postcss.config.mjs`, `eslint.config.mjs`, `components.json`, `Dockerfile`, `vercel.json`, `bun.lock`, `package-lock.json`, `.env.example`, `.gitignore`, `.dockerignore` |

### Already removed (prior pass)

`docs/`, `download/`, `supabase/` (108 migrations), `scripts/`, `tests/`,
`src/app/api/`, `src/app/dev/`, `src/app/{(admin),(agent),(auth),(landlord),(manager),(student)}`,
test configs, `.github/`.

### Dependencies

Next.js, React, `@supabase/ssr`, `@supabase/supabase-js`, `@tanstack/react-query`,
`react-hook-form`, `@hookform/resolvers`, `zod`, `cloudinary`, `resend`,
`next-themes`, `sonner`, `lucide-react`, `recharts`, `leaflet`, full
`@radix-ui/*` + shadcn set. No new dependencies required for the rebuild.

---

## 2. TEST database inventory (authoritative)

A proper `pg_dump` (PostgreSQL 17.11) schema backup is stored at
`docs/rebuild/backups/test_schema_pgdump.sql` (496 KB / 14,373 lines, executable,
**restore-validated** — see `backup-validation-report.md`). A catalog-based
snapshot (`test_schema_backup.sql`, 519 KB) and seed-data backup
(`test_seed_backup.sql`) are also retained. The authoritative machine-readable
inventory is `docs/rebuild/backups/test_inventory.json`.

### Legacy object counts (public schema only)

| Object type | Count |
|---|---|
| Base tables | **76** |
| Views | **2** (`audit_logs_safe`, `public_properties`) |
| Enums | 54 |
| Real custom types (non-enum, non-array) | 0 (132 implicit array types auto-generated) |
| Functions / procedures | 99 |
| Triggers | 36 |
| RLS-enabled tables | 76 of 76 |
| RLS policies | 195 |
| Indexes | 273 |
| Grants | 1,554 |
| Sequences | 0 (UUID PKs throughout) |
| PK constraints | 76 |
| FK constraints | 155 |
| Unique constraints | 33 |
| Check constraints | 43 |
| Exclusion constraints | 0 |
| Storage buckets | 4 |
| Storage policies | 10 |
| Extensions | 5 (`pg_stat_statements`, `pgcrypto`, `plpgsql`, `supabase_vault`, `uuid-ossp`) |
| Migration tracking | **None** — no `supabase_migrations.schema_migrations`. A custom `netlodge_internal._migrations` table exists (ad-hoc tracking from deleted `scripts/apply-migrations.ts`). |

### Discrepancy reconciliation (76 vs 78)

The two figures previously reported measured different things: **76 BASE TABLES**
vs **78 total relations** (76 base tables + 2 views). Both were correct; the
authoritative inventory now separates them.

### Supabase-managed schemas (preserved, NOT application)

`auth`, `storage`, `realtime`, `graphql`, `graphql_public`, `extensions`,
`vault`, `pgbouncer`, `pg_catalog`, `information_schema`. Plus the custom
`netlodge_internal` schema (1 table: `_migrations`).

### Storage buckets (legacy)

| Bucket | Public | Purpose |
|---|---|---|
| `property-images` | yes | Property photographs |
| `room-photos` | yes | Unit photographs |
| `ticket-attachments` | no | Support ticket attachments |
| `verification-evidence` | no | KYC / verification documents |

---

## 3. Categorisation (per Phase 1 spec)

### CATEGORY A — REMOVE AND REBUILD

All role dashboards/APIs/services already removed from the repo in the prior
cleanup pass. The **database objects** (76 tables, 54 enums, 99 functions, 36
triggers, 195 policies, the 2 views, indexes, grants, the legacy `user_role`
enum and `user_roles`/`profiles` role model) are retired in **Phase 2** (the
controlled reset). The dead `src/components/admin/*` code is removed in a later
repo-cleanup phase (not Phase 2).

### CATEGORY B — INSPECT AND PRESERVE

Public marketing site, design tokens, shadcn UI, shared/public components, SEO,
Cloudinary, Paystack (future), i18n, error handling, deployment config — all
independent of the role architecture. **Preserved.**

### CATEGORY C — REBUILD OR RECONNECT

Authentication (reconnect to new `profiles`/`user_roles`), property ownership
(new `property_ownerships`), units (`units`), booking engine (future), payments
(future), messaging (future), notifications (reconnect minimal read-own),
verification (rebuild minimal student submission). Public pages' data layer
(`src/lib/supabase/property-server.ts`) is **reconnected** to the new schema in
Milestone 1C.

### CATEGORY D — INVESTIGATE BEFORE REMOVAL

`src/lib/supabase/{client,server,admin-service}.ts`, `src/lib/auth/auth-context.tsx`,
storage buckets, Supabase Auth identities (`auth.users`), `netlodge_internal`
schema — all preserved across the reset. Only `public` application objects are
dropped.

---

## 4. Dependencies & risks

- **Public pages depend on `property-server.ts`**, which queries the legacy
  tables. After the Phase 2 reset these tables will not exist, so the public
  site's data layer will break until Milestone 1C reconnects it. Expected and
  sequenced.
- **`database.types.ts`** is stale; regenerated in Milestone 1B.
- **No PROD credentials exist** — PROD impact risk is zero by construction.
- **Auth identities** in `auth.users` are preserved by the reset; only
  application tables in `public` are dropped.

---

## 5. Destructive operations planned (Phase 2)

All target the **TEST database only**. See `02-test-database-reset-plan.md` for
the precise, dependency-aware sequence.

1. Drop all 76 application base tables in `public` (CASCADE to remove dependent
   constraints, indexes, policies, triggers).
2. Drop the 2 application views (`audit_logs_safe`, `public_properties`).
3. Drop the 54 application enums.
4. Drop the 99 application functions/procedures.
5. Drop remaining application triggers (cascade-handled with tables).
6. Revoke application-specific grants on public objects (tables gone → grants
   auto-removed).
7. Establish a fresh `supabase/migrations/` baseline + migration tracking table.

### Explicitly NOT touched

- `auth.*` (Supabase Auth identities, sessions).
- `storage.buckets` definitions + objects (policies rebuilt later).
- `realtime`, `graphql`, `graphql_public`, `extensions`, `vault`, `pgbouncer` schemas.
- `netlodge_internal` schema (left intact; not application).
- PostgreSQL system schemas, extensions, roles (`anon`, `authenticated`,
  `service_role`, `postgres`, `supabase_admin` etc.).
- **PROD** — unreachable.

### Recovery

A complete, restore-validated `pg_dump` backup exists at
`docs/rebuild/backups/test_schema_pgdump.sql`. Restoration into a disposable
local PG 17 instance reproduced all 76 tables, 2 views, 54 enums, 99 application
functions, 36 triggers, 195 policies, 273 indexes, all constraints and RLS —
confirming the backup is recoverable. See `backup-validation-report.md`.
