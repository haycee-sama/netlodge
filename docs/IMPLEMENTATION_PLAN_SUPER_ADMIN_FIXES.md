# Implementation Plan: Super Admin UX + Override + Fee Config + Migration Integrity

## Part 1: Super Admin Sidebar Fixes

### 1A. Fix repetitive naming

| Current Label | Location | Problem | Proposed Label |
|---------------|----------|---------|----------------|
| "VO Dashboard" | Verification group | Confusing for super admin | "Verification overview" |
| "Properties" (x2) | Marketplace + Verification | Duplicate | Marketplace: "Properties" → keep; Verification: "Properties" → "Property reviews" |
| "Overview" (x2) | Platform + Analytics | Duplicate | Platform: "Overview" → keep; Analytics: "Overview" → "Analytics overview" |
| "Escalations" (x2) | Verification + Support | Duplicate | Verification: "Verification escalations"; Support: "Support escalations" |
| "Finance Dashboard" | Finance group | Implies separate dashboard | "Finance overview" |
| "Support Dashboard" | Support group | Implies separate dashboard | "Support overview" |
| "All verifications" | Marketplace | Redundant with Verification group | Remove (covered by verification group) |

### 1B. Fix cross-role sidebar switching

**Root cause:** `src/app/(admin)/layout.tsx` has `inferRoleFromPath()` that renders different RoleShell variants based on the URL path. When super_admin visits `/admin/finance/*`, the layout switches to the finance_admin RoleShell — changing the entire sidebar navigation.

**Fix:** When the authenticated user is `super_admin`, ALWAYS render the super_admin RoleShell regardless of path. Only use path-based role inference for non-super_admin users (e.g., a finance_admin visiting `/admin/finance/*` gets the finance_admin shell).

```
// In inferRoleFromPath, add user role check:
function inferRoleFromPath(pathname: string | null, userRole?: UserRole): UserRole {
  // Super admin always gets their own shell — they have oversight access to all sections
  if (userRole === "super_admin") return "super_admin";
  // For other roles, infer from path
  if (pathname?.startsWith("/admin/verification")) return "verification_officer";
  if (pathname?.startsWith("/admin/support")) return "support_staff";
  if (pathname?.startsWith("/admin/finance")) return "finance_admin";
  return "super_admin";
}
```

**Files to change:** `src/app/(admin)/layout.tsx`

### 1C. Add a "Platform-wide escalations" page

Create `/admin/escalations` — a new page that aggregates ALL escalation queues:
- Dispute escalations (from `disputes` where `escalated_to = 'super_admin'`)
- Verification escalations (from `verification_cases` where status = escalated)
- Support ticket escalations (from `support_tickets` where `escalated = true`)
- Fraud signals (from `fraud_signals` where status = 'open' and severity = 'critical')
- Login alerts (from `login_alerts` where `resolved_at IS NULL` and severity = 'critical')

Add to super_admin sidebar under "Trust & security" group.

## Part 2: Super Admin Override Capabilities

### Current state (verified)

| Capability | RPC | Super admin can? | Status |
|-----------|-----|-----------------|--------|
| Approve payout | `approve_payout` | ✓ Yes | Working |
| Reject payout | `reject_payout` | ✓ Yes | Working |
| Review refund | `review_refund` | ✓ Yes | Working |
| Transition dispute | `transition_dispute` | ✓ Yes | Working |
| Resolve escalated dispute | `transition_dispute` | ✓ Yes (super_admin only for escalated) | Working |
| Review verification case | `review_verification_case` | ✓ Yes | Working |
| Start/fulfill/reject DSAR | `start_dsar_processing`, `fulfill_dsar`, `reject_dsar` | ✓ Yes | Working |
| Resolve fraud signal | Direct update | ✓ Yes (via RLS) | Working |
| Resolve login alert | Direct update | ✓ Yes (via RLS) | Working |
| Approve settings changes | `approve_setting_change` | ✓ Yes | Working |
| Set user role | `set_user_role` | ✓ Yes | Working |
| Set user status | `set_user_active_status` | ✓ Yes | Working |

### Missing override UI

| Missing feature | What it should do | Priority |
|---------------|-------------------|----------|
| Override verification decision | Super admin can force-approve/reject a verification case even after a VO has decided | Medium |
| Force-settle payout | Super admin can force-settle a payout even if it's in "failed" status | Low |
| Platform-wide escalation dashboard | Single view of all escalated items | High (see 1C above) |

## Part 3: Fee Configuration

### Current fee settings in platform_settings

| Key | Value | Description | Who sets it |
|-----|-------|-------------|-------------|
| `commission.default_rate` | 5.5% | Platform commission on each booking | Super admin |
| `agent_commission.rate` | 10% | Paid to referring agent on first booking | Super admin |
| `acquisition_fee.rate` | 10% | Retained by NetLodge for non-referred bookings | Super admin |
| `service_fee.rate` | 5.5% | Charged to student | Super admin |
| `booking.service_fee_rate` | 5.5% | DUPLICATE of service_fee.rate — should be consolidated | Super admin |
| `payout.fee_percentage` | 0% | Deducted from landlord payout | Super admin |
| `payout.delay_hours` | 24h | Delay before payout eligible | Super admin |
| `agent_commission.cooling_off_days` | 30 days | Days before commission eligible for payout | Super admin |
| `agent_commission.payout_threshold_kobo` | ₦10,000 | Minimum commission balance for payout | Super admin |
| `security.dual_approval_threshold_kobo` | ₦1,000,000 | Payout threshold requiring dual approval | Super admin |

### Issues

1. **Duplicate setting:** `service_fee.rate` and `booking.service_fee_rate` are the same value stored twice. Should consolidate to one key.

2. **No fee editing UI:** `/admin/finance/settings` is read-only. The settings changes workflow (migration 0037) exists but the submit/approve UI may not be fully wired for fee changes. Need to verify `/admin/settings` page has fee editing capability.

3. **Agent fee not landlord fee:** The user correctly noted that the agent fee (10% of rent) is charged to the student, NOT the landlord. The landlord pays a payout fee (`payout.fee_percentage = 0%`). These are separate and should be clearly labeled in the UI.

### Plan

1. **Consolidate duplicate fee keys** — Remove `booking.service_fee_rate` (keep `service_fee.rate`). Update any code that reads the old key.

2. **Add fee editing UI** — On `/admin/finance/settings`, add "Edit" buttons next to each fee setting. Clicking opens a dialog to submit a new value via the settings changes workflow (`submit_setting_change` RPC). Changes require super_admin approval.

3. **Group fees clearly in the UI:**
   - **Student fees:** Service fee (5.5%), Agent fee (10% on referred bookings)
   - **Platform commission:** Default commission (5.5%), Acquisition fee (10% on non-referred)
   - **Landlord fees:** Payout fee (0%), Payout delay (24h)
   - **Agent commission settings:** Rate (10%), Cooling-off period (30 days), Payout threshold (₦10,000)

## Part 4: Migration Integrity

### Issues found

1. **53 migrations missing `NOTIFY pgrst`** — These don't refresh the PostgREST schema cache. Not critical (Supabase auto-refreshes periodically) but should be added for reliability.

2. **86 migration files** — Need to verify they all run cleanly on a fresh DB.

3. **Known problematic migrations:**
   - `0033_fix_all_rls_policies.sql` — Previously caused transaction abort on test DB
   - `0051_backfill_missing_schema.sql` — Had issues in earlier sessions
   - `0061b_phase2a_enum_additions.sql` — Enum transaction issue

### Plan

1. **Reset test DB** to a clean state
2. **Run all 86 migrations** sequentially via the migration runner
3. **Capture all errors** and fix each one
4. **Verify final state** — table count, RLS policies, RPCs, functions all match expected
5. **Add `NOTIFY pgrst, 'reload schema';` to the end of all migrations** that make schema changes but are missing it
6. **Document any migrations that are order-dependent** or have special requirements

### Migration runner approach

Use the existing `scripts/apply-migrations.ts` which:
- Connects via pooler (tries multiple regions)
- Splits SQL into statements (respects $$ blocks)
- Runs each statement individually (reports failures but continues)
- Is idempotent (skips already-applied migrations)

After resetting the test DB, run the script and capture all errors. Fix each migration file, then re-run until all 86 migrations apply cleanly with 0 errors.

## Implementation Order

1. **Fix sidebar naming** (Part 1A) — Quick, no dependencies
2. **Fix cross-role sidebar switching** (Part 1B) — Single file change
3. **Add platform-wide escalations page** (Part 1C) — New page
4. **Consolidate duplicate fee keys** (Part 3) — Migration + code change
5. **Add fee editing UI** (Part 3) — Settings page enhancement
6. **Reset test DB + run all migrations** (Part 4) — Most critical, do last
7. **Fix migration errors found** (Part 4) — Iterative
8. **Deep test super admin** (all pages, buttons, forms)
