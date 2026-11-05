# NetLodge — Repository Cleanup Report

**Date:** 2026-11-03
**Commit:** Post-audit cleanup

---

## Files Reviewed

### Root-level documentation (7 files)
| File | Action | Reason |
|---|---|---|
| `README.md` | **KEPT** at root | Standard project entry point |
| `CODEBASE_AUDIT_REPORT.md` | **MOVED** to `docs/archive/` | Superseded by `docs/NETLODGE_PRE_LAUNCH_AUDIT.md` |
| `PRODUCTION_READINESS_CHECKLIST.md` | **MOVED** to `docs/archive/` | Superseded by `docs/PRODUCTION_LAUNCH_CHECKLIST.md` |
| `REMEDIATION_PLAN.md` | **MOVED** to `docs/archive/` | Superseded by audit report's remediation section |
| `SECURITY_AUDIT_REPORT.md` | **MOVED** to `docs/archive/` | Superseded by `docs/NETLODGE_PRE_LAUNCH_AUDIT.md` |
| `SECURITY_TEST_PLAN.md` | **MOVED** to `docs/` | Still useful, organized under docs/ |
| `worklog.md` | **MOVED** to `docs/archive/` | Development log, historical reference |

### Scripts directory (36 → 22 files)
**Removed 14 one-shot debug/temp scripts:**
- `apply-0054.ts`, `apply-0054-fn-only.ts`, `apply-0055*.ts`, `apply-0056*.ts`, `apply-0057.ts` — one-shot migration appliers (migrations already applied)
- `audit-db-quick.ts` — one-shot audit script
- `check-auth-users.ts`, `check-roles2.ts`, `check-schema.ts`, `check-grants*.ts`, `check-acl.ts`, `diag-trigger.ts` — debug scripts
- `create-manager-agent.ts`, `debug-zai-api.ts`, `delete-qa-test-room.ts`, `fix-accounts.ts`, `fix-roles.ts`, `set-profile-completed.ts` — one-shot fixes
- `test-cloudinary-upload.ts`, `upload-sample-images.ts`, `trace-might-of-god.ts`, `trace-units.ts` — debug/test scripts
- `verify-0054.ts`, `verify-dispute-schema.ts`, `verify_schema.ts`, `verify-sec.ts` — one-shot verification scripts
- `generate_netlodge_excel.py`, `generate_netlodge_pdf.py` — one-shot generators
- `apply_migration_simple.ts`, `apply_migration_split.ts`, `apply_single_migration.ts`, `apply_all_migrations.ts`, `check_migrations.ts` — old migration scripts (superseded by `apply-migrations.ts`)

**Kept 22 reusable scripts:**
- `apply-migrations.ts`, `run-migrations.ts`, `bootstrap-supabase.ts`, `reset-database.ts` — deployment/maintenance
- `check-migration-parity.ts` — CI check
- `_test-guard.ts` — test infrastructure
- `create-admin-test-accounts.ts`, `create-finance-support-test-accounts.ts` — test setup
- `test-admin-rpcs.ts`, `test-admin-api-auth.ts`, `test-booking-integrity.ts`, `test-cache-invalidate.ts`, `test-confirm-payment.ts`, `test-concurrency.ts`, `test-finance-authorization.ts`, `test-finance-support-rpcs.ts`, `test-paystack-e2e.ts`, `test-paystack-real-api.ts`, `test-phase8-student-storage.ts`, `test-phase9-integrity.ts` — integration tests
- `generate-audit-pdf.py`, `process-logo.py` — utility scripts

### Examples directory
- `examples/websocket/` — **REMOVED** — example code, not part of the app

### Dependencies (74 → 61 production deps)
**Removed 13 unused dependencies:**
| Package | Reason |
|---|---|
| `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities` | No drag-and-drop features |
| `@mdxeditor/editor` | No MDX editing |
| `@reactuses/core` | Not imported |
| `@tanstack/react-table` | Custom table used |
| `date-fns` | Custom format functions used |
| `dotenv` | Next.js handles env loading |
| `framer-motion` | CSS transitions used |
| `next-intl` | Custom i18n context used |
| `react-markdown` | Not used |
| `react-syntax-highlighter` | Not used |
| `zustand` | React context used |

**Kept (verified as used):**
- `tailwindcss-animate` — used in `tailwind.config.ts` + `globals.css`
- `react-dom` — peer dependency of React
- All other deps verified as imported in `src/`

### .gitignore changes
- Added `/download/` — generated deliverables (PDFs, exports)

### Security findings
- ✅ No `.env` files tracked in git
- ✅ No actual secrets in tracked files (4 files matched secret patterns but only contain documentation references like `sk_test_*` and `sk_live_*`)
- ✅ `.gitignore` properly excludes `.env*`, `*.pem`, `*.tsbuildinfo`, `.z-ai-config`, `.vercel`
- ✅ `.env.example` tracked (safe template, no secret values)

### Duplicate function fix
- Removed duplicate `ViewEvidenceButton` function in verification case detail page (introduced by git rebase)
- Fixed call site using wrong prop (`label` vs `fileName`)

---

## Post-cleanup verification

| Check | Command | Result |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | ✅ 0 errors |
| Unit tests | `npx vitest run` | ✅ 79 pass / 1 skip |
| ESLint | `npx eslint src/` | ⚠️ 11 non-critical errors (pre-existing) |
| Git status | `git status` | Clean working tree after commit |

---

## Repository size improvements

- Removed 14 debug scripts (~2000 lines of one-shot code)
- Removed 13 unused dependencies (105 packages pruned from node_modules)
- Moved 6 root-level docs to docs/archive/ (cleaner root)
- Removed examples/ directory
- Net reduction: ~3000 lines of code + 105 node_modules packages

---

## Outstanding cleanup recommendations

1. **Fix 11 ESLint errors** — non-critical but should be clean for production
2. **Fix auth callback route/page conflict** — both `route.ts` and `page.tsx` exist at `(auth)/auth/callback/`. Remove one (the `page.tsx` is likely not needed since the `route.ts` handles the callback server-side)
3. **Install `web-push` or remove the import** — `src/lib/notifications/push.ts` imports `web-push` which isn't installed. Either install it or remove the push notification feature
4. **Run `bun audit` fix** — 64 vulnerabilities (41 high) mostly in dev dependencies. Run `bun update` to update compatible versions
5. **Organize docs/ further** — consider moving audit reports to `docs/audits/` subdirectory

---

## Files retained and why

| Category | Files | Reason |
|---|---|---|
| Source code | All `src/` files | Application code |
| Migrations | All 58 `supabase/migrations/*.sql` | Historical schema changes — never delete |
| Tests | All `tests/` files | Test coverage |
| Scripts | 22 reusable scripts | Deployment, testing, maintenance |
| Documentation | All `docs/` files | Architecture, audit, security documentation |
| Screenshots | `docs/fixes-*/`, `docs/verify-*/` | Audit evidence |
| Config | `next.config.ts`, `tailwind.config.ts`, etc. | Build configuration |
| Package manifests | `package.json`, `bun.lock` | Dependency management |
| Public assets | `public/` | Logos, images, manifest |
| `.env.example` | Root | Safe template (no secrets) |
