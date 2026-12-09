# API_EXISTING_ENDPOINT_INVENTORY

**Phase:** API-0
**Date:** 2026-11-26
**Source:** `scripts/audit/api0_endpoint_inventory.json` + `api0_endpoint_inventory.md` (machine-extracted from all 191 `route.ts` files)

## Executive summary

191 API route handlers exist across 12 route domains. **136 are complete, 55 are partial (all due to missing Zod validation on query parameters — mostly GETs), 0 are missing, 0 are unsafe.** No duplicate route paths. Every non-public route has an explicit `requirePermission`/`requirePermissionAnyOf` call, a `requireAccountActive()` + RLS ownership scope, a `requirePropertyOwnership`/`requireActiveAssignment` ownership helper, or a SECURITY DEFINER RPC that performs authorization internally.

## Status definitions

| Status | Meaning |
|---|---|
| **complete** | Has auth + authz + validation (where applicable) + structured error handling |
| **partial** | Missing one element — in this codebase, always missing Zod validation on query params (GETs) or body (a few POSTs) |
| **missing** | Route declared but handler empty/not implemented |
| **unsafe** | Non-public route with no authz check (would allow unauthorized access) |

## Summary by domain

| Domain | Routes | Complete | Partial | Missing | Unsafe |
|---|---:|---:|---:|---:|---:|
| admin (operations/finance/risk/super/system) | 51 | 36 | 15 | 0 | 0 |
| landlord | 42 | 30 | 12 | 0 | 0 |
| student | 35 | 25 | 10 | 0 | 0 |
| agent | 24 | 18 | 6 | 0 | 0 |
| cron (scheduled jobs) | 9 | 6 | 3 | 0 | 0 |
| public (marketplace, no auth) | 8 | 5 | 3 | 0 | 0 |
| support (staff operations) | 8 | 6 | 2 | 0 | 0 |
| verification (officer) | 6 | 5 | 1 | 0 | 0 |
| referrer (referral finance) | 4 | 3 | 1 | 0 | 0 |
| me (current user) | 2 | 1 | 1 | 0 | 0 |
| internal (notification worker) | 1 | 1 | 0 | 0 | 0 |
| webhooks (Paystack) | 1 | 1 | 0 | 0 | 0 |
| **Total** | **191** | **136** | **55** | **0** | **0** |

## Authentication patterns observed

| Pattern | Count | Description |
|---|---:|---|
| permission | 109 | Calls `requirePermission(code)` or `requirePermissionAnyOf(...)` — RBAC/PBAC via SQL `has_permission()` |
| session-active | 38 | Calls `requireAccountActive()` only; relies on RLS ownership scoping for row visibility |
| ownership | 17 | Calls `requirePropertyOwnership` / `requirePropertyManagement` / `requireActiveAssignment` — relationship-based ABAC |
| cron-secret | 9 | `CRON_SECRET` bearer token, constant-time comparison |
| public | 9 | No auth (marketplace data, pricing, FAQs, locations) |
| session | 6 | Calls `requireAuth()` only (identity without permission check) |
| paystack-webhook | 2 | HMAC-SHA512 signature verification (charge.success / charge.failed) |
| worker-secret | 1 | Internal notification worker secret |

## Domain inventories (condensed)

The full per-route inventory (all 191 routes with route, methods, purpose, auth, authz, db_access, validation, error_handling, status) is in `scripts/audit/api0_endpoint_inventory.md` and `scripts/audit/api0_endpoint_inventory.json`. Below is a condensed view by domain.

### Public marketplace (8 routes)
| Route | Methods | Auth | Purpose |
|---|---|---|---|
| `/api/public/properties` | GET | public | List published properties (paginated, filtered) |
| `/api/public/properties/[slug]` | GET | public | Property detail by slug |
| `/api/public/properties/[slug]/units` | GET | public | Units for a property |
| `/api/public/reviews` | GET | public | Approved reviews |
| `/api/public/locations` | GET | public | Cities/states/LGAs/neighbourhoods |
| `/api/public/universities` | GET | public | Universities + campuses |
| `/api/public/pricing` | GET | public | Platform fee/pricing info |
| `/api/public/faqs` | GET | public | FAQ list |

### Authentication & account (2 routes)
| Route | Methods | Auth | Purpose |
|---|---|---|---|
| `/api/v1/me` | GET | session-active | Current user profile + status |
| `/api/v1/me/permissions` | GET | session-active | Current user's effective permissions |

### Student (35 routes)
Key routes: `bookings` (GET/POST, with `[id]` GET, `[id]/cancel` POST, `[id]/payment` POST, `[id]/receipt` GET, `pricing` GET), `payments` (GET, `[id]` GET, `[id]/retry` POST), `refunds` (GET), `conversations` (GET/POST + messages/attachments/read/report), `notifications` (GET + read/read-all), `reviews` (GET/POST + eligible/images/report), `support/tickets` (GET/POST + messages/reopen), `documents` (GET), `favourites` (GET/POST + `[id]` DELETE), `discover` (GET), `overview` (GET), `profile`/`account`/`avatar` (GET/PATCH/POST), `account/deletion-request` (POST).

### Landlord (42 routes)
Key routes: `properties` (GET/POST + `[propertyId]` GET/PATCH + `submit` POST + `images`/`facilities`), `properties/[propertyId]/units` (GET/POST + `[unitId]` GET/PATCH + images/facilities/occupants), `agents` (GET/POST + search + `[id]/approve`/`revoke`), `bookings` (GET + `[id]` GET + check-in/check-out POST), `finance` (overview/ledger/payouts/export GET), `refunds` (GET), `reviews` (GET + `[id]/respond` POST), `conversations` (GET + messages POST), `support/tickets` (full CRUD), `verification-cases` (POST), `verification-status` (GET), `notification-preferences` (GET/PATCH), `overview` (GET), `profile`/`documents` (GET/PATCH).

### Agent (24 routes)
Key routes: `assignments` (GET + `[id]` GET/accept/reject POST), `properties` (GET/POST + `[id]` GET/PATCH/submit + units + images), `bookings` (GET + `[id]` GET), `commissions` (GET), `payouts` (GET), `referrals` (GET), `conversations` (GET + messages POST), `support/tickets` (full CRUD), `overview`/`account`/`profile` (GET/PATCH).

### Referrer (4 routes)
| Route | Methods | Auth | Purpose |
|---|---|---|---|
| `/api/v1/referrer/profile` | GET | session-active | Referrer profile + referral code |
| `/api/v1/referrer/finance/overview` | GET | session-active | Referral earnings overview |
| `/api/v1/referrer/finance/ledger` | GET | session-active | Commission ledger entries |
| `/api/v1/referrer/finance/payouts` | GET | session-active | Payout history |

### Property & unit management
Covered within `landlord/properties/*` and `agent/properties/*` (see above). No separate `/api/v1/properties` namespace — property management is role-scoped under landlord/agent.

### Booking & availability
Covered within `student/bookings/*` (create/cancel/pay), `landlord/bookings/*` (view/check-in/check-out), `agent/bookings/*` (view). Pricing via `student/bookings/pricing`. Availability managed via `landlord/availability` page (route TBD — page exists, API route not found in inventory).

### Payments
- `student/payments` (GET), `student/payments/[id]` (GET), `student/payments/[id]/retry` (POST)
- `student/bookings/[id]/payment` (POST — initializes Paystack transaction)
- `/api/webhooks/paystack` (POST — the only path that confirms a booking)

### Refunds
- `student/refunds` (GET — student views own refund requests)
- `admin/finance/refunds` (GET), `admin/finance/refunds/[id]/approve` (POST), `admin/finance/refunds/[id]/reject` (POST)
- `landlord/refunds` (GET — landlord views refunds on their properties)

### Commissions
- `admin/finance/commissions` (GET)
- `agent/commissions` (GET)
- Cron: `/api/cron/process-agent-commissions` (GET — calculates + allocates commissions per the 10% finding-fee rule)

### Payouts
- `admin/finance/payouts` (GET), `admin/finance/payouts/[id]/approve` (POST), `admin/finance/payouts/[id]/reject` (POST)
- `landlord/finance/payouts` (GET), `agent/payouts` (GET), `referrer/finance/payouts` (GET)
- Gated by `PAYOUTS_ENABLED` env var.

### Verification & document management (6 + admin routes)
- `/api/v1/verification` (GET — officer dashboard), `/api/v1/verification/requirements` (GET), `/api/v1/verification/cases` (GET), `/api/v1/verification/cases/[id]` (GET), `/api/v1/verification/cases/[id]/documents` (GET/POST), `/api/v1/verification/cases/[id]/documents/[documentId]` (DELETE)
- Admin: `admin/verification/cases` (GET), `[id]` (GET), `[id]/approve`/`reject`/`request-correction` (POST)

### Messaging
- `student/conversations` (GET/POST + messages/attachments/upload-auth/read/report), `landlord/conversations` (GET + messages POST), `agent/conversations` (GET + messages POST)

### Notifications
- `student/notifications` (GET + `[id]/read` POST + `read-all` POST)
- `landlord/notification-preferences` (GET/PATCH)

### Support (8 staff routes + role-scoped user routes)
- Staff: `/api/v1/support/tickets` (GET/POST + `[id]` GET + `assign`/`status`/`messages` POST), `/api/v1/support/operations` (metrics/queue/workload GET)
- Users: `student/support/tickets`, `landlord/support/tickets`, `agent/support/tickets` (each GET/POST + messages/reopen)

### Operations administration
- `admin/operations/overview` (GET), `admin/overview` (GET)

### Finance administration
- `admin/finance/overview`/`ledger`/`transactions`/`payment-exceptions`/`reconciliation`/`commissions`/`refunds`/`payouts` (GET), `reconciliation/[id]/resolve` (POST), `transactions/[id]` (GET)

### Risk & fraud
- `admin/risk/flags` (GET), `[id]` (GET/PATCH), `[id]/status` (PATCH), `[id]/notes` (POST)
- Cron: `/api/cron/risk-scan` (GET — scans for risk patterns)

### Super administration
- `admin/users` (GET/POST + `[id]` GET/PATCH + `status` PATCH + `roles` GET/POST + `roles/[roleId]` DELETE)
- `admin/roles` (GET/POST + `[roleId]` GET/PATCH + `[roleId]/permissions` GET/POST)
- `admin/permissions` (GET), `admin/config` (GET/POST + `versions/[id]` submit/approve/reject/activate), `admin/audit-logs` (GET)

### System health & background workers (11 routes)
- `admin/system-health` (GET)
- Cron (9): `config-activate`, `notification-worker`, `process-agent-commissions`, `process-deletions`, `reconciliation`, `retention`, `risk-scan`, `saved-searches`, `security-drift`
- Internal (1): `notification-worker` (POST, worker-secret)

## Notable findings

1. **No duplicate routes.** All 191 paths are unique.
2. **Zero unsafe routes.** Every non-public route has explicit authz.
3. **6 mutation routes have no Zod validation** — worth reviewing:
   - `/api/internal/notification-worker` (POST) — legit machine-only worker
   - `/api/v1/agent/properties/[id]/submit` + `/api/v1/landlord/properties/[propertyId]/submit` (POST) — status-flip, path-param only
   - `/api/v1/landlord/verification-cases` (POST) — takes `entity_type`, could add enum check
   - `/api/v1/student/avatar` (POST) — multipart upload, no body schema (acceptable)
   - `/api/v1/student/notifications/read-all` (POST) — no body (acceptable)
4. **38 routes rely solely on RLS + ownership scoping** (no explicit `requirePermission`). Security depends entirely on RLS policies being correct; no application-layer backstop. Examples: `/api/v1/me`, `/api/v1/student/overview`, `/api/v1/landlord/verification-status`.
5. **8 routes delegate DB access to imported lib modules** (e.g. `listPublicProperties` in `@/lib/public/property-queries`) or are storage-auth proxies — the `db_access` field undercounts these; real DB work is in the lib.
6. **All 55 "partial" routes are partial due to missing Zod validation** — every route has structured error handling (`withErrorHandling+json` or `try-catch+json`).
7. **All 9 cron routes use a consistent `CRON_SECRET` bearer pattern** with constant-time comparison.
8. **The Paystack webhook** is robust: HMAC verification + server-side re-verification + atomic `process_verified_payment` RPC + idempotency + service-role-only RPC grant.
9. **`requirePermission` is imported but unused** in several support-ticket detail routes (dead import, harmless but misleading).
10. **Availability API gap:** the `landlord/availability` page exists but no corresponding `/api/v1/landlord/availability` route was found in the inventory. Availability may be managed via property/unit PATCH routes — confirm with app owner.

## Duplicated, conflicting, incomplete, unprotected

- **Duplicated:** None found (no overlapping route paths).
- **Conflicting:** None found.
- **Incomplete:** 55 routes missing Zod validation (all GETs except 6 mutation routes listed above).
- **Unprotected:** None found (0 unsafe).

---

*Full machine-readable inventory: `scripts/audit/api0_endpoint_inventory.json`*
*Full human-readable inventory: `scripts/audit/api0_endpoint_inventory.md`*


> **Historical snapshot notice (2026-12-09):** This 2026-11-26 inventory is not the current route tree. It remains as a baseline record only. The current branch has 191 route handlers after removal of the unused saved-searches cron placeholder. See `API_ROLE_READINESS_2026-12-09.md` and `API_ROUTE_HARDENING_AUDIT_2026-12-09.md` for later work and unresolved gaps. Do not treat the old “zero unsafe routes” or 55 partial-route count as a current audit result.
