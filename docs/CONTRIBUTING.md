# NetLodge — Contributing

**Last updated:** 2026-10-28

Thanks for contributing to NetLodge. This document covers code style, commit conventions, branch strategy, testing requirements and the PR process.

---

## 1. Code style

- **Language**: TypeScript 5 in strict mode across the entire codebase. No `any` types without an inline justification comment.
- **Framework**: Next.js 16 App Router. Default to React Server Components; mark client components explicitly with `'use client'` at the top of the file.
- **Styling**: Tailwind CSS 4 with shadcn/ui (New York style). Prefer existing components in `src/components/ui/` over building from scratch.
- **Icons**: `lucide-react`.
- **Forms**: React Hook Form + Zod. Schemas live in `src/lib/validators/index.ts` and mirror the domain types in `src/lib/types/index.ts`.
- **Server-only modules**: import `server-only` at the top of any module that touches secrets or the database.
- **Database access**: encapsulate in service modules under `src/lib/supabase/*`. Route Handlers should stay thin — call a service, return a response.
- **Money**: integer kobo (1 NGN = 100 kobo) everywhere backend-facing. Use `formatNGN()` from `src/lib/utils/format.ts` for display.
- **Colors**: use Tailwind's theme tokens (`bg-primary`, `text-primary-foreground`, etc.) — no raw hex values. Do not use indigo or blue.
- **Error responses**: sanitise via `src/lib/utils/error-sanitize.ts` before reaching the client.
- **Lint**: `bun run lint` must pass with 0 errors before a PR can be merged. Warnings are acceptable only from React Compiler's React Hook Form `watch()` notice.

---

## 2. Commit message convention

Use [Conventional Commits](https://www.conventionalcommits.org/):

```
<type>(<scope>): <subject>

<body>

<footer>
```

- **type**: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `chore`, `ci`, `build`
- **scope**: optional, e.g. `booking`, `payment`, `verification`, `finance`, `admin`, `ui`
- **subject**: imperative mood, lowercase, no trailing period, max 72 chars
- **body**: explain *why*, not *what*; wrap at 72 chars
- **footer**: reference issues, breaking changes with `BREAKING CHANGE:` or `!` after scope

Examples:
```
feat(booking): enforce one-active-booking-per-unit invariant
fix(payout): refuse Paystack live keys in refund function
docs(readme): correct backend status — fully connected to Supabase
chore(deps): bump @supabase/ssr to 0.12.7
```

---

## 3. Branch strategy

- **`main`** — production-ready. Every commit on `main` is deployable. Protected: requires green CI + 1 review.
- **`develop`** — integration branch for the next release. PRs target `develop` first; `develop` is merged to `main` on release.
- **Feature branches**: `feat/<short-description>` (e.g. `feat/referral-all-users`)
- **Bugfix branches**: `fix/<short-description>`
- **Chore branches**: `chore/<short-description>`

Branch off `develop`, rebase before opening a PR, and squash-merge to keep history linear.

---

## 4. Testing requirements

Every PR must include tests for new or changed behaviour:

- **Unit tests** (Vitest, `tests/unit/`):
  - New service functions → at least one happy-path and one edge-case test.
  - New Zod validators → schema acceptance/rejection tests.
  - New permission rules → tests in `tests/unit/permissions.test.ts`.
  - Run with `bun run test:unit`.

- **Browser tests** (Playwright, `tests/e2e/`):
  - New user-facing flows → end-to-end test covering the critical path.
  - Run with `bun run test:e2e`. The runner boots its own dev server — do not run alongside `bun run dev`.

- **Migration tests**:
  - New SQL migration → run `bun run test:unit -- schema-integrity` to confirm types still match.
  - Migration must be idempotent where possible and forward-only.

A PR is blocked from merge if any test is failing. Coverage thresholds are not enforced, but reviewers expect meaningful test coverage for non-trivial changes.

---

## 5. Pull request process

1. **Open the PR against `develop`** (or `main` for hotfixes).
2. **PR template** — fill in:
   - Summary of changes
   - Related issue(s)
   - Test plan (what was tested, how)
   - Screenshots for UI changes
   - Migration notes (if DB changes are included)
   - Breaking changes (if any)
3. **CI must be green** — lint, typecheck, unit tests, e2e tests.
4. **At least one approval** from a codeowner. High-risk changes (payments, RLS, permissions, migrations) require two approvals.
5. **Squash-merge** with a clean commit message following the convention above.
6. **Delete the feature branch** after merge.

### 5.1 High-risk changes

The following changes require **two approvals** and an explicit note in the PR description:

- Anything in `supabase/migrations/` that touches RLS policies, SECURITY DEFINER RPCs, or financial tables
- Anything in `src/lib/security/` (rate limiting, CSRF, fraud rules)
- Anything in `src/lib/auth/permissions.ts`
- Anything in `src/lib/paystack/` or `src/lib/supabase/payment-service.ts`
- Changes to fee structure or payout logic

### 5.2 Security disclosures

Do **not** open a public PR for security vulnerabilities. Email `security@netlodge.com` with details. See `docs/archive/misc/SECURITY_TEST_PLAN.md` for the internal security review process.

---

## 6. Local checks before pushing

```bash
bun run lint         # 0 errors
bun run typecheck    # 0 errors
bun run test:unit    # all green
```

Optionally run `bun run test:e2e` if your change touches user-facing flows.

---

## 7. License

By contributing, you agree that your contributions are licensed under the same terms as the rest of the project: © NetLodge Technologies Ltd. All rights reserved.
