# API_DATABASE_DEPENDENCY_MAP

**Phase:** API-0
**Date:** 2026-11-26 (historical snapshot; not current schema sign-off)
**Source at snapshot:** `scripts/audit/api0_schema_surface.json` (derived from 116 forward migration files, read-only) + `scripts/audit/api0_endpoint_inventory.json`

> **Staleness warning (2026-12-09):** This document and both API-0 JSON inventories are historical artifacts. The current `rebuild/fresh-supabase-foundation` branch contains 208 SQL files under `supabase/migrations/`, including migration, test, and utility SQL. The TEST database has now received migrations 0151–0169, including atomic assignment transitions, caller-scoped referrer ledger access, the reconciliation-count correction, atomic verification decisions, required KYC evidence gates, draft-only case creation, profile-status synchronization, and enum-safe evidence helper overloads. Regenerate the schema surface and route inventory before using the historical mappings to plan schema changes, drop database objects, or declare an endpoint unused.

## Executive summary

The database schema comprises **80 tables, 4 views, 109 functions/RPCs, 54 enums, and 33 triggers** (plus 165+ RLS policies verified in Phase 11). This document maps each API domain to the actual database objects its routes depend on, identifies the authoritative object for every proposed API operation, and records mismatches between the API surface and the implemented schema. No tables or columns were invented; this is a read-only inspection of what already exists.

## Schema surface (derived from migrations)

| Object type | Count | Notes |
|---|---:|---|
| Tables | 80 | Public schema, application-owned |
| Views | 4 | `v_unbalanced_journals`, `v_refunds_exceeding_captured`, + 2 others |
| Materialized views | 0 | — |
| Functions/RPCs | 109 | Includes 35 action RPCs (create_*, approve_*, reject_*, etc.) |
| Enums | 54 | Status types, role names, config categories |
| Triggers | 33 | Includes `ledger_no_delete`, `audit_logs_no_delete`, `expire_hold` |

## Domain → database object mapping

### 1. Profiles & authentication
| API operation | DB object | Type | Notes |
|---|---|---|---|
| Get current user | `self_profile_id()` | RPC | Maps `auth.uid()` → `profiles.id` |
| List/search users (admin) | `profiles` | table | RLS-scoped; admin via `admin.users.read` permission |
| Suspend/deactivate user | `user_status_history` | table | Admin-only via service-role + audit |
| Assign role | `assign_role()` | RPC (SECURITY DEFINER) | Enforces MFA for root_admin |
| Revoke role | `revoke_role()` | RPC | — |

**Tables:** `profiles`, `user_roles`, `user_permissions`, `user_status_history`, `roles`, `permissions`, `role_permissions`
**Auth tables (Supabase-managed):** `auth.users`, `auth.mfa_factors` — accessed via `has_verified_mfa()` RPC, never directly.

### 2. Roles & permissions
| API operation | DB object | Type |
|---|---|---|
| Check permission | `has_permission(p_user, p_permission)` | RPC (SECURITY DEFINER) |
| Check role | `has_role(p_user, p_role)` | RPC |
| List roles (admin) | `roles` | table |
| List permissions (admin) | `permissions` | table |
| Manage role-permission mapping | `role_permissions` | table |
| Manage explicit user permissions | `user_permissions` | table (grant/deny) |

### 3. User verification
| API operation | DB object | Type |
|---|---|---|
| Submit verification case | `verification_cases` | table |
| Upload verification document | `verification_documents` | table + Storage bucket `verification-evidence` |
| Approve/reject case | `approve_verification_case_atomic()` / `reject_verification_case()` | RPC (SECURITY DEFINER) |
| Request correction | `verification_cases` (update) + `verification_decisions` | table |
| View verification status | `verification_cases` (RLS) | table |

### 4. Property ownership
| API operation | DB object | Type |
|---|---|---|
| Check ownership | `owns_property(p_user, p_property_id)` | RPC |
| Check management rights | `can_manage_property(p_user, p_property_id)` | RPC |
| Create property | `create_property_with_ownership()` | RPC (SECURITY DEFINER) |
| List own properties | `properties` (RLS) | table |

### 5. Agent assignments
| API operation | DB object | Type |
|---|---|---|
| Check active assignment | `has_active_assignment(p_user, p_property_id)` | RPC |
| Create assignment (landlord) | `property_agent_assignments` | table |
| Approve/revoke assignment | `property_agent_assignments` (update status) | table |
| Assignment scope | `property_agent_assignments.scope` | column (listing_agent / property_manager / full_authorized_manager) |

### 6. Properties & units
**Tables:** `properties`, `units`, `property_facilities`, `unit_facilities`, `property_documents`, `property_images`, `unit_images`
**Key constraint:** Property → units → bookings (1-to-many at each level). Landlord controls `permitted_rent_kobo`, `caution_fee_kobo`, `legal_fee_kobo`.

### 7. Availability & bookings
| API operation | DB object | Type |
|---|---|---|
| Create booking | `create_booking()` | RPC (SECURITY DEFINER) — calculates cost server-side |
| Calculate cost | `calculate_booking_cost()` | RPC — trusted server-side pricing |
| Cancel booking | `cancel_booking()` / `cancel_booking_system()` | RPC |
| Expire hold | `expire_hold()` / `expire_holds_batch()` / `expire_overlapping_holds_for_unit()` | RPC + trigger |
| Check-in / check-out | `booking_checkins` / `booking_checkouts` | tables |
| Booking items | `booking_items` | table (GiST exclusion constraint `booking_items_no_overlap_active`) |
| Cost breakdown | `booking_cost_breakdowns` | table (immutable snapshot) |
| Idempotency | `booking_idempotency_keys` | table (UNIQUE on user+key+operation) |
| Cancellations | `booking_cancellations` | table |

**Business rule preserved:** Booking totals are calculated by `calculate_booking_cost()` (trusted server-side). The 5.5% service fee and 10% agent/finding-fee allocation follow the first-qualifying-referred-booking rules. Same-property renewal does not incur the 10% fee.

### 8. Payments & payment attempts
| API operation | DB object | Type |
|---|---|---|
| Create payment attempt | `create_payment_attempt()` | RPC |
| Process verified payment | `process_verified_payment()` | RPC (SECURITY DEFINER, service-role only) — the only path that confirms a booking |
| Record payment failure | `record_payment_failure()` | RPC |
| Retry payment | `payment_attempts` + Paystack `initializeTransaction` | table + external |
**Tables:** `payment_attempts`, `webhook_events` (idempotency: UNIQUE on event_type+reference)

### 9. Financial ledger & journal entries
**Tables:** `financial_accounts`, `financial_ledger_entries`
**View:** `v_unbalanced_journals` (double-entry integrity check)
**Triggers:** `ledger_no_delete` (prevents DELETE/UPDATE on ledger entries)
**Business rule preserved:** Financial ledger history is not silently edited or deleted. Corrections use reversing entries. Internal monetary calculations use kobo (integer).

### 10. Refunds & payouts
| API operation | DB object | Type |
|---|---|---|
| Request refund | `refunds` | table |
| Approve/reject refund | `approve_refund_request()` / `reject_refund_request()` | RPC (SECURITY DEFINER, separation of duties) |
| Request payout | `payout_requests` | table |
| Approve/reject payout | `approve_payout_request()` / `reject_payout_request()` | RPC |
| Cancel payout | `cancel_payout_request()` | RPC |
**View:** `v_refunds_exceeding_captured` (refund integrity: refund cannot exceed captured amount)
**Business rule preserved:** Payout processing remains disabled until verification + approval gates are satisfied (`PAYOUTS_ENABLED` env gate + DB-level checks).

### 11. Referral attribution & commissions
**Tables:** `referrals`, `referral_codes`, `referral_attribution_snapshots`
**RPC:** Commission allocation via `/api/cron/process-agent-commissions` (cron job) — follows the 10% finding-fee rule for first qualifying referred booking.
**Finance:** `financial_ledger_entries` (commission entries), `admin/finance/commissions` (admin view), `agent/commissions` (agent view), `referrer/finance/*` (referrer view).

### 12. Messaging & notifications
**Messaging tables:** `conversations`, `messages`, `message_attachments`, `message_reports`, `conversation_read_state`
**Notification tables:** `notification_outbox`, `notification_preferences`, `notification_templates`, `notifications`
**RPC:** `create_conversation()`, `create_agent_conversation()`
**Worker:** `/api/internal/notification-worker` drains `notification_outbox` (at-least-once, idempotent).

### 13. Support tickets
**Tables:** `support_tickets`, `ticket_messages`, `ticket_assignments`, `ticket_attachments`
**RPC:** `create_ticket()`, `assign_ticket()`

### 14. Audit logs & security events
**Tables:** `audit_logs` (FORCE RLS, `audit_logs_no_delete` trigger), `security_events`, `risk_flags`, `risk_notes`, `risk_status_history`
**RPC:** `record_security_event_disposition()`, `create_risk_flag()`
**Cron:** `/api/cron/risk-scan` (scans for risk patterns), `/api/cron/security-drift` (detects config drift).

### 15. Administrative approvals
**Tables:** `admin_action_approvals`, `admin_invitations`
**Config tables:** `platform_config_definitions`, `platform_config_versions`
**RPCs:** `create_config_draft()`, `submit_config_version()`, `approve_config_version()`, `reject_config_version()`, `activate_scheduled_config()`
**Business rule preserved:** Sensitive financial operations require separation of duties (approve/reject RPCs enforce different approver than requester).

### 16. Reference data (bootstrap)
**Tables:** `roles`, `permissions`, `role_permissions`, `financial_accounts`, `retention_policies`, `platform_config_definitions`, `notification_templates`
**Bootstrap:** `supabase/bootstrap/reference_data.sql` (provisions 12 roles, 197 permissions, 262 role_permissions, 10 financial_accounts, 8 retention_policies, 11 config defs, 21 notification templates). `platform_config_versions` is conditional (requires a super_admin profile).

### 17. Background workers & retention
**Tables:** `retention_policies`, `retention_runs`
**Cron routes:** `retention` (enforces retention policies), `process-deletions` (executes approved deletions), `saved-searches` (processes saved search alerts), `reconciliation` (financial reconciliation).

## Mismatches between API blueprint and database

The directive asks to record any mismatch. The following were identified:

1. **Availability API route.** The `landlord/availability` page exists in the UI route tree, but no `/api/v1/landlord/availability` route was found in the endpoint inventory. Availability may be managed via `properties/[propertyId]` or `units/[unitId]` PATCH routes, or via a server action. **Action:** confirm with app owner whether availability has a dedicated API or is folded into property/unit updates. This is a documentation gap, not a schema mismatch — the underlying `units.available_from`/`available_to` columns exist.

2. **`payment_methods` table.** Phase 11 dependency audit found `payment_methods` has no references in application source code. It exists in the schema but no API route reads/writes it. **Action:** confirm whether this is a placeholder for a future feature or genuinely unused. Do not delete (Uncertain classification).

3. **`bank_accounts` table.** Same as `payment_methods` — exists in schema, no API references found in app source. The landlord/agent `bank-details` pages exist but may use a different table or a server action. **Action:** confirm.

4. **Frontend `Action` type vs. backend permission codes.** `src/lib/auth/permissions.ts` defines a frontend `Action` union (e.g. `booking:view_own`) for UI affordances. The backend uses DB-stored permission codes (e.g. `student.bookings.read_own`) via `has_permission()`. The naming conventions differ (`booking:view_own` vs `student.bookings.read_own`). This is **intentional** (frontend type is for UI; backend codes are authoritative) but could cause confusion. **Action:** document the mapping in the architecture proposal.

5. **`security-drift` cron route queries `information_schema` via service-role PostgREST** — which does not work (commented-out code acknowledges this). The route falls back to checking known critical tables + `PAYOUTS_ENABLED` + stuck outbox events + unallocated bookings. **Action:** the `information_schema` query should be removed (dead code) or replaced with a SECURITY DEFINER RPC that returns drift data.

No mismatches require creating new tables or changing business rules. All identified mismatches are documentation gaps or dead code.

## Business rules verification (preserved)

| Rule | DB enforcement | API enforcement |
|---|---|---|
| Property → units → bookings | FK constraints | `create_booking()` RPC validates unit belongs to property |
| Landlord ownership separate from agent authorization | `owns_property()` vs `has_active_assignment()` (separate RPCs) | `requirePropertyOwnership` vs `requireActiveAssignment` (separate helpers) |
| Agent access requires active approved property-specific assignment | `has_active_assignment()` checks status=approved + validity period | `requireActiveAssignment()` helper + scope hierarchy |
| 5.5% service fee | `calculate_booking_cost()` RPC | Client cannot override — cost computed server-side |
| 10% finding-fee allocation | `process-agent-commissions` cron + `referral_attribution_snapshots` | Cron enforces; no client override |
| Same-property renewal no 10% fee | `calculate_booking_cost()` checks prior booking | Server-side only |
| Landlord controls rent/caution/legal fees | `properties`/`units` columns (landlord-writable via RLS) | API PATCH routes enforce ownership |
| Kobo for internal money | `*_kobo` integer columns | `koboAmount` Zod schema (integer) |
| Booking totals server-side | `calculate_booking_cost()` | Client never sends total |
| Payment success requires verified evidence | `process_verified_payment()` + Paystack `verifyTransaction` | Webhook re-verifies server-side |
| Ledger history immutable | `ledger_no_delete` trigger | No API route updates/deletes ledger entries |
| Corrections use reversing entries | `financial_ledger_entries` (entry_type) | Admin finance routes use reversing RPCs |
| Separation of duties | approve/reject RPCs enforce different approver | Admin routes require distinct permission |
| Payouts disabled until gates met | `PAYOUTS_ENABLED` env + DB checks | `security-drift` cron alerts if enabled prematurely |

All 14 business rules are preserved at both DB and API layers.

---

*Full schema surface: `scripts/audit/api0_schema_surface.json`*


> **Historical snapshot notice (2026-12-09):** This dependency map was generated on 2026-11-26. It is retained as audit history, not as the current route/schema inventory. The current follow-up audit is `API_ROUTE_HARDENING_AUDIT_2026-12-09.md`. In particular, the saved-searches placeholder was removed, commission cron processing remains diagnostic-only and unscheduled, and the public review aggregate now uses `get_public_review_aggregate(uuid)`. Re-run the dependency extractor against the current branch before using counts or declaring an API/database dependency complete.
