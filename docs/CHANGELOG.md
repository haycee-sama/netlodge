# NetLodge — Changelog

All notable changes to NetLodge are documented here. This file groups recent commits by type (feat, fix, security, test, docs). The full git log is available via `git log --oneline`.

Format: `<short_hash>` — `<message>` (`<date>`)

---

## feat (Features)

- **`5a2aadb`** — Align fee structure to official policy (migration 0085); consolidate to 6 official fees (2026-11-05)
- **`058654d`** — Implement file retention policy — delete files, keep metadata (2026-11-05)
- **`7d4e14f`** — Student bank details for referral payouts + universal bank API (`user_bank_accounts` migration 0083) (2026-11-05)
- **`545d49a`** — Expand referral system from agent-only to ALL users (migration 0081; `handle_new_user` auto-generates `NL-XXXXXXXX` codes) (2026-11-05)
- **`402fe17`** — E2E user story test + error sanitization + UX improvements (2026-11-05)
- **`0c7f0e1`** — Payout approval history + manager/VO deep testing + investigation (2026-11-05)
- **`9ebe164`** — Fix student saved page + finance dashboard + settings API (2026-11-05)
- **`1c5da24`** — Agent: bank details + commissions pages, profile enhancement, 3 bug fixes (2026-11-05)
- **`c1f3e13`** — Loader: Option C — Orbit animation as default loading state (2026-11-05)
- **`03670ab`** — Admin frontend for all missing tables + payout approval bug fix (2026-11-04)
- **`1d2ad7b`** — Ticket attachments, system announcements, drop `system_users` table (2026-11-04)
- **`003e094`** — Complete date-range + sort on ALL finance APIs (2026-11-04)
- **`1cae053`** — Complete ALL remaining items — orphaned RPCs, UUIDs, stats, filters (2026-11-04)
- **`078deab`** — Complete remaining finance pages + landlord property filters (2026-11-04)
- **`de5db07`** — Remaining finance pages + student filters (2026-11-04)
- **`024ead8`** — Landlord transactions filter, finance settings, bank accounts page (2026-11-04)
- **`b4d15ca`** — Search/filter/sort/pagination across student, landlord, finance pages (2026-11-04)
- **`c1f89f5`** — Landlord: room cards, image upload, view→rooms flow (2026-11-04)
- **`78e0671`** — Landlord: property cards, structure lock (migration 0076), pricing nav removal (2026-11-04)
- **`895d661`** — Pricing: agent fee renewal rules + landlord 5.5% payout fee (2026-11-04)
- **`8534dce`** — Student: full pricing transparency, fix broken buttons, cleanup (2026-11-04)
- **`19c10ef`** — Finance: agent bank accounts, payout hardening, admin UI APIs (2026-11-04)
- **`c2a2ab4`** — Finance: implement double-entry journal posting engine (migration 0070) (2026-11-04)
- **`338d04e`** — Finance: implement two-person payout approval (migration 0069) (2026-11-04)
- **`5a31812`** — Bookings: implement secure booking modification engine (migration 0068) (2026-11-04)
- **`e5a8838`** — Finance: Phase 2B milestone 3 commission engine (migration 0066) (2026-11-04)
- **`74da12b`** — Finance: Phase 2B milestone 2 pricing engine (migration 0065) (2026-11-04)
- **`e99df06`** — Finance: Phase 2B milestone 1 schema foundation (migration 0063) (2026-11-04)
- **`0dd0fde`** — Phase 2A: financial safety remediation (migration 0062) (2026-11-04)
- **`1ca02ef`** — Realtime notification bell + branded loader + 3 more trigger points (2026-11-03)
- **`db8f1f8`** — Notifications: wire 7 more trigger points — refund, dispute, ticket, review, payout, payment fail, delegation (2026-11-03)
- **`39b3f13`** — Notifications: wire `notify()` into 4 key business events + DB migration (2026-11-03)
- **`c5be12b`** — Notifications: centralized `notify()` service + full audit + matrix (2026-11-03)
- **`351bd70`** — Super-admin: professional sidebar with hierarchy + analytics + fraud (2026-11-03)
- **`214740c`** — Super-admin: redesign sidebar with full access to all sub-role dashboards (2026-11-03)
- **`538750d`** — Payouts: auto-schedule payouts on payment confirmation + backfill (2026-11-03)
- **`d647bee`** — Implement 9 missing features (saved searches, push, SMS, maintenance, ticket attachments, etc.) (2026-11-03)
- **`568114e`** — Student: relax KYC gate + add guided next-steps checklist (2026-11-03)
- **`7683f5b`** — Payouts: landlord bank details form + Paystack Transfer API (2026-11-03)
- **`ce204e0`** — B.1: booking detail action buttons + Part A human prep (2026-11-03)

## fix (Bug Fixes)

- **`57793d3`** — Analytics login tracking + super admin UX + DB sync (2026-11-05)
- **`9219ee0`** — Platform revenue calc, payout bank auto-update, remove 3 duplicate routes (2026-11-04)
- **`c9bfd5e`** — Landlord bookings + transactions React #310 crash (2026-11-04)
- **`92df94d`** — Student payments page React #310 + `allowedDevOrigins` (2026-11-04)
- **`bc87b56`** — Bank accounts page, payout bank update, fee report, dead code cleanup (2026-11-04)
- **`8b54299`** — React #310 hooks, CSP WebSocket, bank approval, remove emojis (2026-11-04)
- **`cced848`** — Finance: requery button, error sanitization, audit categories, cleanup (2026-11-04)
- **`bd922f2`** — React error #310 on `/rooms/[id]` + bulk pricing forms (2026-11-04)
- **`f5f2d76`** — Bank code validation, payment requery tool, booking cards, error sanitization (2026-11-04)
- **`bead6b2`** — Landlord: SafeImage, verification evidence, booking actions, cleanup (2026-11-04)
- **`05040a4`** — Landlord: GRANT permissions, error sanitization, bug fixes (2026-11-04)
- **`e490f55`** — Student: RLS grants, error sanitization, agent fee, multiple bug fixes (2026-11-04)
- **`50dc5c3`** — Student: repair 4 API routes + add Unsplash to next/image config (2026-11-04)
- **`9f06fcb`** — Migrations: repair 0051, 0056, add 0061b for clean prod rebuild (2026-11-04)
- **`f4d1d7a`** — Pricing: update all booking detail pages with full cost breakdown (2026-11-04)
- **`5b593f8`** — Finance: repair audit trail integrity for Phase 2B (2026-11-04)
- **`8ded395`** — Referrals: secure referral attribution and commission eligibility (2026-11-04)
- **`dd173aa`** — Build: resolve `next/headers` error in Vercel build (2026-11-04)
- **`7bace7d`** — Migration 0062: DROP functions before CREATE to handle param name changes (2026-11-04)
- **`568114e`** — Bank-details: use correct column names matching actual DB schema (2026-11-03)
- **`614c205`** — Test: match 'Trust & security' group name in super admin nav test (2026-11-03)
- **`b74611d`** — Use `shell.dashboard` tKey for VO dashboard nav item (2026-11-03)
- **`cfaeac5`** — Bank-details: use correct column names matching actual DB schema (2026-11-03)
- **`0daf7b7`** — UI: mobile responsive homepage header and stats grid (2026-11-05)
- **`ce06057`** — VO: add document viewing to verification case evidence (2026-11-03)
- **`fb3f017`** — Middleware: exempt manager + agent from onboarding gate (2026-11-03)
- **`6f9ad8f`** — Auth: add `property_manager` to role priority list (2026-11-03)
- **`4764709`** — Auth: normalize `property_manager` → `manager` in auth-service + middleware (2026-11-03)
- **`201cec6`** — Remove `property_manager` case from `homeRouteForRole` (TS error) (2026-11-03)
- **`f036c9c`** — Remove language switcher from dashboards + fix chat widget response parsing (2026-11-03)
- **`c818fdb`** — Chat: try user's `ZAI_BASE_URL` first, fall back to default (2026-11-03)
- **`6fad9b6`** — Chat: validate `ZAI_BASE_URL` — fall back to default if invalid (2026-11-03)
- **`6a1b5dc`** — Chat: bypass SDK private constructor — call API directly with `fetch` (2026-11-03)
- **`655f453`** — 3 bugs — permission denied, duplicate submissions, chat API 500 (2026-11-03)
- **`77d9c00`** — Chat: try multiple Z.ai model names — `glm-4` not recognized (2026-11-03)
- **`20b3047`** — Chat: use `glm-4-plus` as primary model + balance error message (2026-11-03)

## security (Security Audits & Hardening)

- **`5b6b0b1`** — Stage 6 audit — Infrastructure & Dependencies (final stage) (2026-11-05)
- **`087b179`** — Stage 5 audit — Data Protection & Privacy (2026-11-05)
- **`4ec2327`** — Stage 4 audit — API Security (2026-11-05)
- **`30da211`** — Stage 3 audit — Input Validation & Injection Prevention (2026-11-05)
- **`a10d8e1`** — Stage 2 audit — Authorization & Access Control (2026-11-05)
- **`b91f444`** — Stage 1 audit — Authentication & Session Security (2026-11-05)
- **`51066ee`** — Fix IDOR on signed URL endpoint + repository cleanup (2026-11-03)

The 6-stage audit is now **complete**. No Critical or High vulnerabilities found. Remaining findings are Low/Informational hardening recommendations tracked in `docs/SECURITY_GUIDELINES.md` §8.

## test (Tests)

- **`ce7f4df`** — `super_admin` + `support_staff` deep browser testing (2026-11-05)
- **`30e9d9f`** — E2E: fix auth spec selectors + add remediation checklist (2026-11-03)

Test counts as of head commit:
- **113 unit tests passing** (Vitest, `tests/unit/`)
- **148 browser tests passing** (29 Playwright specs in `tests/e2e/` + 119 role-based script assertions in `scripts/`)

## docs (Documentation)

- **`a21d188`** — Implementation plan for super admin UX fixes + fee config + migration integrity (2026-11-05)
- **`a36f987`** — Final launch assessment — CONDITIONAL GO with 4 user actions (2026-11-03)
- **`0109933`** — Phase 2A verification report — APPROVED WITH CONDITIONS (2026-11-04)
- **`2ae6a24`** — Comprehensive pre-launch audit report (2026-11-03)
- **`71be084`** — Pre-launch polish report + cross-cutting audit screenshots (2026-11-03)
- **`b8326bb`** — Screenshots verifying language switcher fix (2026-11-03)
- **`c2e720a`** — Final launch verdict + manager/agent verification screenshots (2026-11-03)
- **`bd9c5ff`** — Audit finance: verify Phase 2B accounting and enable TEST payouts (2026-11-04)

## audit (Audit Work)

- **`bd9c5ff`** — Audit finance: verify Phase 2B accounting and enable TEST payouts (2026-11-04)

---

## Notes

- Several commits have UUID-style messages (e.g., `b67c516`, `afe4afc`, `580e412`, `45f7c07`, `01dff18`, `11062d6`, `aeb9bdf`). These are auto-generated messages from automated tooling and contain no semantic information.
- The repository was created from a fresh Next.js 16 scaffold. Earlier history (pre-Phase 2B finance implementation) is condensed; the commits above represent the meaningful recent work.
- For the complete list of commits, run: `git log --oneline --all | head -100`
