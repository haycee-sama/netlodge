# API_DOMAIN_ENDPOINT_MATRIX

**Phase:** API-0
**Date:** 2026-11-26
**Source:** `scripts/audit/api0_endpoint_inventory.json` + `api0_schema_surface.json`

## Executive summary

All 21 mandated business domains have existing API coverage. The matrix below lists, for each domain: existing routes (count + key examples), missing routes, required permissions, database dependencies, and risks. "Missing" means a route the directive implies but was not found in the inventory — not a request to build new routes without Chief Engineer approval.

## Matrix legend

- **Existing:** route count + key examples
- **Missing:** identified gaps (routes implied but not found)
- **Permissions:** the `requirePermission(code)` calls used
- **DB deps:** primary tables/RPCs
- **Risk:** LOW / MEDIUM / HIGH assessment

## Domain matrix

### 1. Public marketplace
| Field | Value |
|---|---|
| Existing | 8 routes: `GET /api/public/properties`, `GET /api/public/properties/[slug]`, `GET /api/public/properties/[slug]/units`, `GET /api/public/reviews`, `GET /api/public/locations`, `GET /api/public/universities`, `GET /api/public/pricing`, `GET /api/public/faqs` |
| Missing | None identified |
| Permissions | public (no auth) |
| DB deps | `properties`, `units`, `reviews`, `cities`, `states`, `lgas`, `neighbourhoods`, `universities`, `campuses`, `platform_config_definitions` |
| Risk | LOW — public data only; no PII |

### 2. Authentication & account management
| Field | Value |
|---|---|
| Existing | 2 routes: `GET /api/v1/me`, `GET /api/v1/me/permissions` |
| Missing | Login/signup/logout are handled by Supabase Auth client-side (not custom API routes). Account deletion request exists at `POST /api/v1/student/account/deletion-request`. **No `PATCH /api/v1/me` to update own profile** — profile updates are role-scoped (`student/profile`, `landlord/profile`, `agent/profile`). |
| Permissions | session-active |
| DB deps | `profiles`, `user_roles`, `permissions`, `role_permissions`, `user_permissions` |
| Risk | LOW |

### 3. Student
| Field | Value |
|---|---|
| Existing | 35 routes: bookings (CRUD + cancel/payment/receipt/pricing), payments (list/retry), refunds (list), conversations (CRUD + messages/attachments/read/report), notifications (list/read/read-all), reviews (CRUD + eligible/images/report), support/tickets (CRUD + messages/reopen), documents, favourites (CRUD), discover, overview, profile/account/avatar, account/deletion-request |
| Missing | None identified — comprehensive |
| Permissions | `student.bookings.read_own`, `student.bookings.create`, `student.payments.read_own`, `student.conversations.*`, `student.notifications.*`, `student.reviews.*`, `student.support.*`, `student.favourites.*`, `student.profile.read/update` |
| DB deps | `bookings`, `booking_items`, `booking_cost_breakdowns`, `payment_attempts`, `refunds`, `conversations`, `messages`, `notifications`, `reviews`, `support_tickets`, `favourites`, `profiles`, `student_profiles` |
| Risk | LOW |

### 4. Landlord
| Field | Value |
|---|---|
| Existing | 42 routes: properties (CRUD + submit + images/facilities), units (CRUD + images/facilities/occupants), agents (list/search/approve/revoke), bookings (list + check-in/check-out), finance (overview/ledger/payouts/export), refunds (list), reviews (list + respond), conversations (CRUD + messages), support/tickets (CRUD), verification-cases (create), verification-status, notification-preferences, overview, profile, documents |
| Missing | **Availability API route** — the `landlord/availability` page exists but no `/api/v1/landlord/availability` route found. May be handled via unit PATCH. Confirm. |
| Permissions | `landlord.properties.*`, `landlord.units.*`, `landlord.agents.*`, `landlord.bookings.read`, `landlord.finance.read`, `landlord.conversations.*`, `landlord.support.*` |
| DB deps | `properties`, `units`, `property_agent_assignments`, `bookings`, `booking_checkins`, `booking_checkouts`, `financial_ledger_entries`, `payout_requests`, `refunds`, `reviews`, `review_responses`, `conversations`, `messages`, `support_tickets`, `landlord_profiles`, `verification_cases` |
| Risk | MEDIUM — availability route gap |

### 5. Agent
| Field | Value |
|---|---|
| Existing | 24 routes: assignments (list + accept/reject), properties (CRUD + submit + units + images), bookings (list + detail), commissions (list), payouts (list), referrals (list), conversations (CRUD + messages), support/tickets (CRUD), overview, account, profile |
| Missing | None identified |
| Permissions | `agent.assignments.*`, `agent.properties.*` (via `requireActiveAssignment`), `agent.bookings.read_assigned`, `agent.commissions.read`, `agent.payouts.read`, `agent.conversations.*`, `agent.support.*` |
| DB deps | `property_agent_assignments`, `properties`, `units`, `bookings`, `financial_ledger_entries`, `payout_requests`, `referrals`, `conversations`, `messages`, `support_tickets`, `agent_profiles` |
| Risk | LOW |

### 6. Referral
| Field | Value |
|---|---|
| Existing | 4 routes: `GET /api/v1/referrer/profile`, `GET /api/v1/referrer/finance/overview`, `GET /api/v1/referrer/finance/ledger`, `GET /api/v1/referrer/finance/payouts` |
| Missing | None identified (referrer is read-only finance view; commission allocation is via cron) |
| Permissions | session-active (referrer scope via RLS) |
| DB deps | `referrals`, `referral_codes`, `referral_attribution_snapshots`, `financial_ledger_entries`, `payout_requests` |
| Risk | LOW |

### 7. Property & unit management
| Field | Value |
|---|---|
| Existing | Folded into landlord (42 routes) + agent (24 routes). No standalone `/api/v1/properties` namespace — property management is role-scoped. |
| Missing | None — role-scoped design is intentional (avoids duplicate implementations per the directive). |
| Permissions | `landlord.properties.*` / `agent.properties.*` (via ownership/assignment helpers) |
| DB deps | `properties`, `units`, `property_facilities`, `unit_facilities`, `property_documents`, `property_images`, `unit_images` |
| Risk | LOW |

### 8. Booking & availability
| Field | Value |
|---|---|
| Existing | Student: `bookings` (GET/POST + `[id]` + cancel/payment/receipt/pricing). Landlord: `bookings` (GET + `[id]` + check-in/check-out). Agent: `bookings` (GET + `[id]`). |
| Missing | **Availability management route** (see domain 4). Pricing is covered (`student/bookings/pricing`). |
| Permissions | `student.bookings.*`, `landlord.bookings.read`, `agent.bookings.read_assigned` |
| DB deps | `bookings`, `booking_items`, `booking_cost_breakdowns`, `booking_cancellations`, `booking_checkins`, `booking_checkouts`, `booking_idempotency_keys`; RPCs: `create_booking`, `calculate_booking_cost`, `cancel_booking`, `expire_hold` |
| Risk | MEDIUM — availability route gap |

### 9. Payments
| Field | Value |
|---|---|
| Existing | Student: `payments` (GET + `[id]` + retry), `bookings/[id]/payment` (POST — init Paystack). Webhook: `/api/webhooks/paystack` (POST — the only confirmation path). |
| Missing | None identified |
| Permissions | `student.payments.read_own`, `student.payments.retry`; webhook = Paystack HMAC |
| DB deps | `payment_attempts`, `webhook_events`; RPCs: `create_payment_attempt`, `process_verified_payment`, `record_payment_failure` |
| Risk | LOW — exemplary webhook security |

### 10. Refunds
| Field | Value |
|---|---|
| Existing | Student: `refunds` (GET — list own). Landlord: `refunds` (GET — list on own properties). Admin: `finance/refunds` (GET), `finance/refunds/[id]/approve` (POST), `finance/refunds/[id]/reject` (POST). |
| Missing | **Student refund request creation** — `student/refunds` is GET-only (list). No `POST /api/v1/student/refunds` to request a refund. May be handled via a different flow (support ticket → admin-initiated refund). Confirm. |
| Permissions | `student.refunds.read_own`, `landlord.refunds.read`, `admin.finance.refund.approve/reject` |
| DB deps | `refunds`, `payment_attempts`, `bookings`; RPCs: `approve_refund_request`, `reject_refund_request`; view: `v_refunds_exceeding_captured` |
| Risk | MEDIUM — refund request creation flow unclear |

### 11. Commissions
| Field | Value |
|---|---|
| Existing | Admin: `finance/commissions` (GET). Agent: `commissions` (GET). Cron: `/api/cron/process-agent-commissions` (GET — calculates + allocates). |
| Missing | None identified |
| Permissions | `admin.finance.commissions.read`, `agent.commissions.read` |
| DB deps | `financial_ledger_entries`, `referral_attribution_snapshots`, `referrals` |
| Risk | LOW |

### 12. Payouts
| Field | Value |
|---|---|
| Existing | Admin: `finance/payouts` (GET) + `[id]/approve`/`reject` (POST). Landlord: `finance/payouts` (GET). Agent: `payouts` (GET). Referrer: `finance/payouts` (GET). |
| Missing | **Payout request creation** — no `POST` route for a landlord/agent/referrer to request a payout. May be automatic (cron) or via a different flow. Confirm. |
| Permissions | `admin.finance.payout.approve/reject`, `landlord.payouts.read`, `agent.payouts.read`, `referrer.payouts.read` |
| DB deps | `payout_requests`, `financial_ledger_entries`, `bank_accounts`; RPCs: `approve_payout_request`, `reject_payout_request`, `cancel_payout_request` |
| Risk | MEDIUM — payout request creation flow unclear; gated by `PAYOUTS_ENABLED` |

### 13. Verification & document management
| Field | Value |
|---|---|
| Existing | Officer: `verification` (GET), `requirements` (GET), `cases` (GET), `cases/[id]` (GET), `cases/[id]/documents` (GET/POST), `cases/[id]/documents/[documentId]` (DELETE). Admin: `verification/cases` (GET), `[id]` (GET), `[id]/approve`/`reject`/`request-correction` (POST). Landlord: `verification-cases` (POST), `verification-status` (GET). |
| Missing | None identified |
| Permissions | `verification.case.review/approve/reject/assign`, `admin.verification.*` |
| DB deps | `verification_cases`, `verification_documents`, `verification_decisions`; RPCs: `approve_verification_case_atomic`, `reject_verification_case`; Storage: `verification-evidence` bucket |
| Risk | LOW |

### 14. Messaging
| Field | Value |
|---|---|
| Existing | Student: `conversations` (GET/POST + messages/attachments/upload-auth/read/report). Landlord: `conversations` (GET + messages POST). Agent: `conversations` (GET + messages POST). |
| Missing | None identified |
| Permissions | `student.conversations.*`, `landlord.conversations.*`, `agent.conversations.*` |
| DB deps | `conversations`, `messages`, `message_attachments`, `message_reports`, `conversation_read_state`; RPCs: `create_conversation`, `create_agent_conversation`; Storage: message attachments bucket |
| Risk | LOW |

### 15. Notifications
| Field | Value |
|---|---|
| Existing | Student: `notifications` (GET + `[id]/read` + `read-all`). Landlord: `notification-preferences` (GET/PATCH). Internal worker: `notification-worker` (POST). Cron: `notification-worker` (GET). |
| Missing | **Landlord/agent notification list routes** — only student has notification list/read. Landlord/agent may use the same notification table via RLS but no dedicated routes. Confirm. |
| Permissions | `student.notifications.*`, `landlord.notification_preferences.read/update` |
| DB deps | `notifications`, `notification_outbox`, `notification_preferences`, `notification_templates` |
| Risk | LOW-MEDIUM — landlord/agent notification access unclear |

### 16. Support
| Field | Value |
|---|---|
| Existing | Staff: `support/tickets` (GET/POST + `[id]` + assign/status/messages), `support/operations` (metrics/queue/workload). Users: student/landlord/agent each have `support/tickets` (GET/POST + messages/reopen). Admin: `admin/support/tickets` + `escalations` + `reports` + attachments download. |
| Missing | None identified |
| Permissions | `support.ticket.read_all/assign/reply/escalate`, `student.support.*`, `landlord.support.*`, `agent.support.*` |
| DB deps | `support_tickets`, `ticket_messages`, `ticket_assignments`, `ticket_attachments`; RPC: `create_ticket`, `assign_ticket` |
| Risk | LOW |

### 17. Operations administration
| Field | Value |
|---|---|
| Existing | `admin/operations/overview` (GET), `admin/overview` (GET), `admin/system-health` (GET). |
| Missing | None identified |
| Permissions | `admin.operations.read`, `admin.system_health.read` |
| DB deps | `bookings`, `payment_attempts`, `notification_outbox`, `support_tickets`, `risk_flags` (aggregate counts) |
| Risk | LOW |

### 18. Finance administration
| Field | Value |
|---|---|
| Existing | `admin/finance/overview`/`ledger`/`transactions`/`payment-exceptions`/`reconciliation`/`commissions`/`refunds`/`payouts` (GET), `reconciliation/[id]/resolve` (POST), `transactions/[id]` (GET), `refunds/[id]/approve`/`reject` (POST), `payouts/[id]/approve`/`reject` (POST). |
| Missing | None identified |
| Permissions | `admin.finance.*` (read, refund.approve/reject, payout.approve/reject, reconcile) |
| DB deps | `financial_ledger_entries`, `financial_accounts`, `payment_attempts`, `refunds`, `payout_requests`, `booking_financial_allocations`; view: `v_unbalanced_journals`; RPCs: `run_financial_reconciliation` |
| Risk | LOW — separation of duties enforced in RPCs |

### 19. Risk & fraud
| Field | Value |
|---|---|
| Existing | `admin/risk/flags` (GET), `[id]` (GET/PATCH), `[id]/status` (PATCH), `[id]/notes` (POST). Cron: `risk-scan` (GET), `security-drift` (GET). |
| Missing | None identified |
| Permissions | `admin.risk.*` (read, flag.create, flag.update, note.add) |
| DB deps | `risk_flags`, `risk_notes`, `risk_status_history`, `security_events`, `audit_logs`; RPC: `create_risk_flag`, `record_security_event_disposition` |
| Risk | LOW — `security-drift` cron has dead code (GAP-7) |

### 20. Super administration
| Field | Value |
|---|---|
| Existing | `admin/users` (GET/POST + `[id]` + status + roles), `admin/roles` (GET/POST + `[roleId]` + permissions), `admin/permissions` (GET), `admin/config` (GET/POST + versions submit/approve/reject/activate), `admin/audit-logs` (GET), `admin/bookings` (GET), `admin/properties` (GET), `admin/reviews` (GET + moderate), `admin/review-reports` (GET + resolve). |
| Missing | None identified |
| Permissions | `admin.users.*`, `admin.roles.*`, `admin.config.*`, `admin.audit.read`, `admin.bookings.read_all`, `admin.properties.read_all`, `admin.reviews.moderate` |
| DB deps | `profiles`, `user_roles`, `roles`, `permissions`, `role_permissions`, `user_permissions`, `platform_config_definitions`, `platform_config_versions`, `audit_logs`, `bookings`, `properties`, `reviews`, `review_reports`; RPCs: `assign_role`, `revoke_role`, `create_config_draft`, `approve_config_version`, `activate_scheduled_config` |
| Risk | LOW — MFA enforced for root_admin; separation of duties for config approval |

### 21. System health & background workers
| Field | Value |
|---|---|
| Existing | `admin/system-health` (GET). Cron (9): `config-activate`, `notification-worker`, `process-agent-commissions`, `process-deletions`, `reconciliation`, `retention`, `risk-scan`, `saved-searches`, `security-drift`. Internal (1): `notification-worker` (POST). |
| Missing | None identified |
| Permissions | `admin.system_health.read`; cron = CRON_SECRET; internal = worker secret |
| DB deps | `retention_policies`, `retention_runs`, `notification_outbox`, `platform_config_versions`, `bookings`, `financial_ledger_entries`, `referral_attribution_snapshots` |
| Risk | LOW — cron auth consistent; `security-drift` dead code (GAP-7) |

## Cross-domain risks

1. **Availability management (domains 4, 8):** No dedicated availability API route found. Confirm whether availability is managed via unit PATCH or a missing route.
2. **Refund/payout request creation (domains 10, 12):** No student `POST /refunds` or landlord/agent `POST /payouts` found. These may be admin-initiated or cron-triggered. Confirm the intended flow.
3. **Landlord/agent notifications (domain 15):** Only student has notification list/read routes. Confirm whether landlord/agent access notifications via the same table (RLS) without dedicated routes, or if routes are missing.
4. **Rate limiting (all domains):** Only 4 routes adopt `enforceRateLimit`. All domains are under-protected against abuse.

## Domains with no gaps

Domains 1, 2, 3, 5, 6, 7, 9, 11, 13, 14, 16, 17, 18, 19, 20, 21 have no identified gaps. The API surface is comprehensive.

---

*Cross-reference: `API_IMPLEMENTATION_ROADMAP.md` for the prioritized sequence to close the identified gaps.*
