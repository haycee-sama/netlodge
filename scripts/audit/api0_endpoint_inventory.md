# API Endpoint Inventory — NetLodge

Auto-generated inventory of every `route.ts` under `src/app/api/`.

- **Total routes:** 191

- **By status:** complete=136, partial=55, missing=0, unsafe=0

- **By auth:** cron-secret=9, ownership=17, paystack-webhook=2, permission=109, public=9, session=6, session-active=38, worker-secret=1

- **By domain:** admin=51, agent=24, cron=9, internal=1, landlord=42, me=2, public=8, referrer=4, student=35, support=8, verification=6, webhooks=1


## Notable findings


- **Duplicate route paths:** 0 (none)

- **Mutation routes with NO zod validation:** 6

  - `/api/internal/notification-worker` (GET,POST) — authz=secret/signature

  - `/api/v1/agent/properties/[id]/submit` (POST) — authz=requireActiveAssignment

  - `/api/v1/landlord/properties/[propertyId]/submit` (POST) — authz=landlord.properties.submit_verification, requirePropertyManagement

  - `/api/v1/landlord/verification-cases` (GET,POST) — authz=rls-active-account + ownership-scope

  - `/api/v1/student/avatar` (POST) — authz=rls-active-account + ownership-scope

  - `/api/v1/student/notifications/read-all` (POST) — authz=student.notifications.read_own

- **Routes relying ONLY on RLS + ownership scoping (no explicit `requirePermission`):** 38

- **Routes with no direct `.from()`/`.rpc()` DB access (use helper modules or are pure proxies):** 8

  - `/api/cron/saved-searches` — check for new properties matching saved searches

  - `/api/public/faqs` — public frequently asked questions

  - `/api/public/locations` — public location hierarchy. Returns states, cities, and/or neighbourhoods based on the requested scope. Query params:

  - `/api/public/properties/[slug]` — public property detail. Returns a single published property by slug. RLS hides unpublished/suspended/ rejected/draft/unpublished/archived...

  - `/api/public/properties/[slug]/units` — public units for a property. Returns public unit information for the specified PUBLISHED property. If the property does not exist or is n...

  - `/api/public/properties` — public property listing. Anonymous discovery. Paginated, filtered, sorted. Only returns properties with status='published' (RLS-enforced)

  - `/api/public/universities` — public university listing. Returns universities (all rows — RLS allows anon to read all universities since the catalogue itself is not se...

  - `/api/v1/student/reviews/images/upload-auth` — Review image upload (Phase 3 partial completion). The previous POST /api/v1/student/reviews only accepted pre-uploaded

- **Routes with no structured error handling:** 0


## Auth tag legend


- `public` — anonymous, no auth

- `session` — `requireAuth()` / `getCurrentUser()` (Supabase JWT)

- `session-active` — `requireAccountActive()` (session + active-account gate)

- `permission` — `requirePermission(code)` / `requirePermissionAnyOf(...)`

- `role` — `requireRole(...)`

- `ownership` — `requirePropertyOwnership` / `requirePropertyManagement` / `requireActiveAssignment`

- `mfa` — `requireMfa` / `requireMfaForRootAdminTarget`

- `storage-upload` — `requireStorageUploadAuthorization`

- `cron-secret` — Vercel Cron `CRON_SECRET` bearer

- `worker-secret` — `WORKER_SECRET` header

- `paystack-webhook` — HMAC-SHA512 signature verification


## Status legend


- `complete` — auth + authz + validation + error handling all present

- `partial` — missing validation (or, rarely, error handling); authz is present

- `missing` — placeholder/stub (none found)

- `unsafe` — no authorization on a non-public route (none found; RLS is the documented authoritative boundary)


## Authz note


NetLodge treats the database (RLS + SECURITY DEFINER RPCs) as the authoritative security boundary (see `src/lib/auth/authorization.ts`). Routes tagged `rls-ownership-scope` or `rls-active-account + ownership-scope` authorize via row-level security + `.eq("..._id", profileId)` scoping rather than an explicit `requirePermission` call. These are NOT flagged `unsafe`. Routes tagged `rpc-delegated:*` delegate authorization into a SECURITY DEFINER RPC.



## Domain: public  (8 routes)

| Route | Methods | Purpose | Auth | Authz | DB access | Validation | Error handling | Status |
|---|---|---|---|---|---|---|---|---|
| `/api/public/faqs` | GET | public frequently asked questions | public | none (public) | none | none | withErrorHandling+json | partial |
| `/api/public/locations` | GET | public location hierarchy. Returns states, cities, and/or neighbourhoods based on the requested scope. Query params: | public | none (public) | none | schemas:querySchema | withErrorHandling+json | complete |
| `/api/public/pricing` | GET | public fee information | public | none (public) | rpcs:get_active_config_value | none | withErrorHandling+json | partial |
| `/api/public/properties` | GET | public property listing. Anonymous discovery. Paginated, filtered, sorted. Only returns properties with status='published' (RLS-enforced) | public | none (public) | none | schemas:querySchema | withErrorHandling+json | complete |
| `/api/public/properties/[slug]` | GET | public property detail. Returns a single published property by slug. RLS hides unpublished/suspended/ rejected/draft/unpublished/archived... | public | none (public) | none | none | withErrorHandling+json | partial |
| `/api/public/properties/[slug]/units` | GET | public units for a property. Returns public unit information for the specified PUBLISHED property. If the property does not exist or is n... | public | none (public) | none | none | withErrorHandling+json | partial |
| `/api/public/reviews` | GET | published property reviews (anonymous). rating (`meta.aggregate`) calculated from ALL published reviews for the property (or across all p... | public | none (public) | tables:reviews | schemas:querySchema | withErrorHandling+json | complete |
| `/api/public/universities` | GET | public university listing. Returns universities (all rows — RLS allows anon to read all universities since the catalogue itself is not se... | public | none (public) | none | schemas:querySchema | withErrorHandling+json | complete |

## Domain: me  (2 routes)

| Route | Methods | Purpose | Auth | Authz | DB access | Validation | Error handling | Status |
|---|---|---|---|---|---|---|---|---|
| `/api/v1/me` | GET | current authenticated user + profile | session | rls-ownership-scope | tables:profiles | none | withErrorHandling+json | partial |
| `/api/v1/me/permissions` | GET | current active roles + effective permission codes. 403 for pending-verification users. This was inconsistent with `/api/v1/me` (which use... | session | rls-ownership-scope | tables:user_roles,roles,role_permissions,permissions | none | withErrorHandling+json | partial |

## Domain: student  (35 routes)

| Route | Methods | Purpose | Auth | Authz | DB access | Validation | Error handling | Status |
|---|---|---|---|---|---|---|---|---|
| `/api/v1/student/account` | GET | safe account information for the student. Does not duplicate /me; returns student-specific account view | session-active | rls-active-account + ownership-scope | tables:profiles,user_roles | none | withErrorHandling+json | partial |
| `/api/v1/student/account/deletion-request` | GET, POST, DELETE | request account deletion. GET — check if a deletion request is pending. DELETE — cancel a pending deletion request | session | rls-ownership-scope | tables:account_deletion_requests; rpcs:request_account_deletion,cancel_account_deletion | schemas:requestSchema | withErrorHandling+json | complete |
| `/api/v1/student/avatar` | POST | upload or replace the student's profile photo. Accepts multipart/form-data with a single `file` field. Validates file type (jpeg/png/webp... | session-active | rls-active-account + ownership-scope | tables:profiles,avatars; rpcs:log_audit_event | none | withErrorHandling+json | partial |
| `/api/v1/student/bookings` | GET, POST | create a booking (atomic, idempotent). POST body: | permission | student.bookings.read_own, student.bookings.create | tables:bookings; rpcs:get_active_config_value,create_booking | schemas:listQuerySchema,createSchema | withErrorHandling+json | complete |
| `/api/v1/student/bookings/[id]` | GET | fetch a booking belonging to the authenticated student. RLS: bookings_select_own_or_manager — a student sees only their own rows | permission | student.bookings.read_own | tables:bookings | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/student/bookings/[id]/cancel` | POST | cancel an eligible unpaid booking. status can be cancelled (Phase 6 does not process refunds for paid bookings). Body: { "reason": "<1..1... | permission | student.bookings.cancel_own | rpcs:cancel_booking | schemas:cancelSchema | withErrorHandling+json | complete |
| `/api/v1/student/bookings/[id]/payment` | GET, POST | retrieve payment status. POST flow: | paystack-webhook | rpc-delegated:record_payment_failure | tables:profiles,payment_attempts,audit_logs; rpcs:create_payment_attempt,record_payment_failure | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/student/bookings/[id]/receipt` | GET | return receipt data in the PaymentWithBooking shape that the client-side jsPDF generator (src/lib/utils/receipt-pdf.ts) consumes | session-active | rls-active-account + ownership-scope | tables:bookings | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/student/bookings/pricing` | GET | authoritative fee breakdown for a unit. Calls the get_booking_pricing RPC (migration 0049) which computes: rent_kobo, service_fee_kobo, f... | session | rls-ownership-scope | rpcs:get_booking_pricing | schemas:querySchema | withErrorHandling+json | complete |
| `/api/v1/student/conversations` | GET, POST | list own conversations. POST — create conversation | permission | student.messaging.read, student.messaging.send | tables:conversations,conversation_read_state,messages; rpcs:create_conversation | schemas:createSchema | withErrorHandling+json | complete |
| `/api/v1/student/conversations/[id]/attachments/upload-auth` | POST | Message attachment upload (Phase 3 partial completion). The previous POST /api/v1/student/conversations/[id]/messages only accepted | permission | student.messaging.send | tables:conversations | schemas:uploadAuthSchema | withErrorHandling+json | complete |
| `/api/v1/student/conversations/[id]/messages` | GET, POST | list messages. POST — send message | permission | student.messaging.read, student.messaging.send | tables:messages,message_attachments; rpcs:send_message | schemas:sendSchema | withErrorHandling+json | complete |
| `/api/v1/student/conversations/[id]/messages/[messageId]/report` | POST | report an inappropriate message. (migration 0069). RLS ensures only conversation participants can report | session-active | rls-active-account + ownership-scope | tables:messages,message_reports | schemas:reportSchema | withErrorHandling+json | complete |
| `/api/v1/student/conversations/[id]/read` | POST | mark conversation as read | permission | student.messaging.read | rpcs:mark_conversation_read | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/student/discover` | GET | browse published accommodation. Returns published properties with starting rent (min unit rent) and available-unit count. Private ownersh... | session-active | rls-active-account + ownership-scope | tables:properties | schemas:discoverQuerySchema | withErrorHandling+json | complete |
| `/api/v1/student/documents` | POST | upload verification document metadata | session-active | rls-active-account + ownership-scope | tables:verification_cases,verification_documents | schemas:docSchema | withErrorHandling+json | complete |
| `/api/v1/student/favourites` | GET, POST | list own favourites with property details. units (for price range + availability), and facilities — so the favourites page can render pro... | session-active | rls-active-account + ownership-scope | tables:favourites,units,properties | schemas:createFavouriteSchema | withErrorHandling+json | complete |
| `/api/v1/student/favourites/[id]` | DELETE | delete own favourite. RLS ensures only the user's own favourites are visible/deletable; another user's favourite id returns 404 (conceale... | session-active | rls-active-account + ownership-scope | tables:favourites | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/student/notifications` | GET | list own notifications. written by the worker but had no REST read endpoint. The notification bell component queries via the Supabase cli... | permission | student.notifications.read_own | tables:notifications | none | withErrorHandling+json | partial |
| `/api/v1/student/notifications/[id]/read` | POST | mark a single notification as read. RLS: notifications_update_self (user_id = self_profile_id()) ensures a student can only mark their ow... | permission | student.notifications.read_own | tables:notifications | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/student/notifications/read-all` | POST | mark all own notifications as read. RLS: notifications_update_self (user_id = self_profile_id()) | permission | student.notifications.read_own | tables:notifications | none | withErrorHandling+json | partial |
| `/api/v1/student/overview` | GET | comprehensive student dashboard data | session | rls-ownership-scope | tables:profiles,student_profiles,favourites,bookings,payment_attempts,conversations,reviews,support_tickets,notifications | none | withErrorHandling+json | partial |
| `/api/v1/student/payments` | GET | list the authenticated student's payment attempts (joined with booking + property + unit). The underlying table is `payment_attempts` (no... | permission | student.bookings.read_own | tables:payment_attempts | schemas:listQuerySchema | withErrorHandling+json | complete |
| `/api/v1/student/payments/[id]/retry` | POST | retry a failed payment | session-active | rls-active-account + ownership-scope | tables:payment_attempts,bookings | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/student/profile` | GET, PATCH | Fields a student is permitted to edit on their own profile. Privileged fields (account_status, verification_status, user_id, email, verif... | session-active | rls-active-account + ownership-scope | tables:profiles,student_profiles; rpcs:log_audit_event | schemas:profileUpdateSchema | withErrorHandling+json | complete |
| `/api/v1/student/refunds` | GET | list the student's refund-related support tickets. table, this endpoint queries support_tickets with category='refund_enquiry' that belon... | session-active | rls-active-account + ownership-scope | tables:support_tickets | none | withErrorHandling+json | partial |
| `/api/v1/student/reviews` | GET, POST | list own reviews. POST — submit a review | permission | student.reviews.read, student.reviews.submit | tables:reviews,review_images; rpcs:submit_review | schemas:reviewSchema | withErrorHandling+json | complete |
| `/api/v1/student/reviews/[id]` | PATCH | edit own review within allowed period. Calls the edit_review RPC (migration 0060) which enforces: - Review belongs to the caller | permission | student.reviews.update_own | rpcs:edit_review | schemas:editSchema | withErrorHandling+json | complete |
| `/api/v1/student/reviews/[id]/report` | POST | student reports a published review | permission | student.reviews.report | rpcs:report_review | schemas:reportSchema | withErrorHandling+json | complete |
| `/api/v1/student/reviews/eligible` | GET | bookings the student may review (completed/checked_out without a review) | permission | student.reviews.submit | tables:bookings,reviews | none | withErrorHandling+json | partial |
| `/api/v1/student/reviews/images/upload-auth` | POST | Review image upload (Phase 3 partial completion). The previous POST /api/v1/student/reviews only accepted pre-uploaded | permission | student.reviews.submit | none | schemas:uploadAuthSchema | withErrorHandling+json | complete |
| `/api/v1/student/support/tickets` | GET, POST | list own support tickets. POST — create | permission | support.tickets.create | tables:support_tickets; rpcs:create_ticket | schemas:createSchema | withErrorHandling+json | complete |
| `/api/v1/student/support/tickets/[id]` | GET | view own ticket + messages + history | session-active | rls-active-account + ownership-scope | tables:support_tickets,ticket_messages,ticket_attachments,ticket_status_history | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/student/support/tickets/[id]/messages` | POST | requester replies | session-active | rpc-delegated:add_ticket_message | rpcs:add_ticket_message | schemas:msgSchema | withErrorHandling+json | complete |
| `/api/v1/student/support/tickets/[id]/reopen` | POST | requester reopens a resolved/closed ticket | session-active | rpc-delegated:change_ticket_status | rpcs:change_ticket_status | schemas:reopenSchema | withErrorHandling+json | complete |

## Domain: landlord  (42 routes)

| Route | Methods | Purpose | Auth | Authz | DB access | Validation | Error handling | Status |
|---|---|---|---|---|---|---|---|---|
| `/api/v1/landlord/agents` | GET, POST | list agent assignments for owned properties. POST — invite/assign agent | permission | landlord.agents.read_assigned, landlord.agents.invite | tables:property_ownerships,property_agent_assignments; rpcs:owns_property | schemas:assignSchema | withErrorHandling+json | complete |
| `/api/v1/landlord/agents/[id]/approve` | POST | approve a pending agent assignment | permission | landlord.agents.authorize | tables:property_agent_assignments | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/landlord/agents/[id]/revoke` | POST | revoke an agent assignment | permission | landlord.agents.revoke | tables:property_agent_assignments | schemas:revokeSchema | withErrorHandling+json | complete |
| `/api/v1/landlord/agents/search` | GET | search for registered agents by email or name. Returns up to 10 matches with their user_id (needed for the POST /api/v1/landlord/agents a... | permission | landlord.agents.invite | tables:profiles,roles,user_roles | none | withErrorHandling+json | partial |
| `/api/v1/landlord/bookings` | GET | list bookings for properties the authenticated landlord owns. for properties they own (via owns_property()) | permission | landlord.bookings.read_managed | tables:bookings | schemas:querySchema | withErrorHandling+json | complete |
| `/api/v1/landlord/bookings/[id]` | GET | fetch a booking detail for a property the landlord owns. RLS: bookings_select_own_or_manager — landlord sees bookings for owned | permission | landlord.bookings.read_managed | tables:bookings | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/landlord/bookings/[id]/check-in` | POST | landlord checks in a confirmed booking. inside the transactional boundary | permission | landlord.bookings.checkin | rpcs:landlord_check_in | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/landlord/bookings/[id]/check-out` | POST | landlord checks out a checked-in or occupied booking. inside the transactional boundary | permission | landlord.bookings.checkout | rpcs:landlord_check_out | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/landlord/conversations` | GET | list conversations for owned properties | permission | landlord.messaging.read | tables:conversations | none | withErrorHandling+json | partial |
| `/api/v1/landlord/conversations/[id]/messages` | GET, POST | list messages. POST — send message | permission | landlord.messaging.read, landlord.messaging.send | tables:messages; rpcs:send_message | schemas:sendSchema | withErrorHandling+json | complete |
| `/api/v1/landlord/documents` | POST | upload landlord verification document metadata | session-active | rls-active-account + ownership-scope | tables:verification_cases,verification_documents | schemas:docSchema | withErrorHandling+json | complete |
| `/api/v1/landlord/finance/export` | GET | export the landlord's ledger as CSV. Streams a CSV file with columns: Date, Type, Account, Credit (NGN), Debit (NGN), Description, Bookin... | public | none (public) | tables:financial_ledger_entries | none | withErrorHandling+json | partial |
| `/api/v1/landlord/finance/ledger` | GET | landlord's ledger entries (RLS-gated) | permission | landlord.finance.read_own | tables:financial_ledger_entries | schemas:q | withErrorHandling+json | complete |
| `/api/v1/landlord/finance/overview` | GET | landlord financial overview | permission | landlord.finance.read_own | rpcs:get_user_balance | none | withErrorHandling+json | partial |
| `/api/v1/landlord/finance/payouts` | GET, POST | request a payout | permission | landlord.finance.read_own, landlord.finance.payout.request | tables:payout_requests,landlord_profiles; rpcs:request_payout | schemas:req | withErrorHandling+json | complete |
| `/api/v1/landlord/notification-preferences` | GET, PATCH | update preferences | session-active | rls-active-account + ownership-scope | tables:notification_preferences | schemas:updateSchema | withErrorHandling+json | complete |
| `/api/v1/landlord/overview` | GET | comprehensive landlord dashboard data | permission | landlord.properties.read_own | tables:property_ownerships,properties,units,bookings,conversations,reviews,payout_requests,notifications,support_tickets,property_agent_assignments,landlord_profiles; rpcs:get_user_balance | none | withErrorHandling+json | partial |
| `/api/v1/landlord/profile` | GET, PATCH | Fields the landlord can update. Personal fields (first_name, last_name, phone) live on `profiles`; business field (company_name) lives on... | session-active | rls-active-account + ownership-scope | tables:landlord_profiles,profiles; rpcs:log_audit_event | schemas:landlordProfileUpdateSchema | withErrorHandling+json | complete |
| `/api/v1/landlord/properties` | GET, POST | list own properties | permission | landlord.properties.read_own, landlord.properties.create | tables:property_ownerships,properties; rpcs:create_property_with_ownership | schemas:createPropertySchema | withErrorHandling+json | complete |
| `/api/v1/landlord/properties/[propertyId]` | GET, PATCH | own property detail | ownership | requirePropertyManagement | tables:properties; rpcs:log_audit_event | schemas:updatePropertySchema | withErrorHandling+json | complete |
| `/api/v1/landlord/properties/[propertyId]/facilities` | GET, POST, DELETE | list property facilities | ownership | requirePropertyManagement | tables:property_facilities | schemas:facilitySchema | withErrorHandling+json | complete |
| `/api/v1/landlord/properties/[propertyId]/images` | GET, POST | list property images | ownership | requirePropertyManagement | tables:property_images | schemas:uploadAuthSchema | withErrorHandling+json | complete |
| `/api/v1/landlord/properties/[propertyId]/images/[imageId]` | PATCH, DELETE | update metadata | ownership | requirePropertyManagement | tables:property_images | schemas:patchSchema | withErrorHandling+json | complete |
| `/api/v1/landlord/properties/[propertyId]/images/register` | POST | confirm upload. Verifies the asset exists in Cloudinary via the Admin API, validates the public_id matches the expected server-generated ... | ownership | requirePropertyManagement | tables:property_images; rpcs:log_audit_event | schemas:registerSchema | withErrorHandling+json | complete |
| `/api/v1/landlord/properties/[propertyId]/submit` | POST | POST /api/v1/landlord/properties/[propertyId]/submit Submits a draft property for verification. Transitions the property status from 'dra... | permission | landlord.properties.submit_verification, requirePropertyManagement | tables:properties,verification_cases; rpcs:log_audit_event | none | withErrorHandling+json | partial |
| `/api/v1/landlord/properties/[propertyId]/units` | GET, POST | list units in an owned property | ownership | requirePropertyManagement | tables:units | schemas:createUnitSchema | withErrorHandling+json | complete |
| `/api/v1/landlord/properties/[propertyId]/units/[unitId]` | GET, PATCH | unit detail | ownership | requirePropertyManagement | tables:units | schemas:updateUnitSchema | withErrorHandling+json | complete |
| `/api/v1/landlord/properties/[propertyId]/units/[unitId]/facilities` | GET, POST, DELETE | GET /api/v1/landlord/properties/[propertyId]/units/[unitId]/facilities POST /api/v1/landlord/properties/[propertyId]/units/[unitId]/facil... | ownership | requirePropertyManagement | tables:unit_facilities | schemas:facilitySchema | withErrorHandling+json | complete |
| `/api/v1/landlord/properties/[propertyId]/units/[unitId]/images` | GET, POST | list unit images | ownership | requirePropertyManagement | tables:units,unit_images | schemas:uploadAuthSchema | withErrorHandling+json | complete |
| `/api/v1/landlord/properties/[propertyId]/units/[unitId]/images/[imageId]` | PATCH, DELETE | PATCH — update unit image metadata (cover/order) | ownership | requirePropertyManagement | tables:unit_images | schemas:patchSchema | withErrorHandling+json | complete |
| `/api/v1/landlord/properties/[propertyId]/units/[unitId]/images/register` | POST | POST — verify Cloudinary asset + register unit image metadata | ownership | requirePropertyManagement | tables:units,unit_images; rpcs:log_audit_event | schemas:registerSchema | withErrorHandling+json | complete |
| `/api/v1/landlord/properties/[propertyId]/units/[unitId]/occupants` | GET | bookings where status is 'checked_in' or 'occupied' | ownership | requirePropertyManagement | tables:bookings,booking_items,profiles,booking_checkins | none | withErrorHandling+json | partial |
| `/api/v1/landlord/referrals` | GET | the landlord's referral code, referred students, and commission history. Returns: | session-active | rls-active-account + ownership-scope | tables:referral_codes,referrals | none | withErrorHandling+json | partial |
| `/api/v1/landlord/refunds` | GET | list cancellations (which trigger refunds) for bookings on the landlord's properties. Returns booking_cancellations joined with the booki... | permission | landlord.finance.read_own | tables:property_ownerships,booking_cancellations | none | withErrorHandling+json | partial |
| `/api/v1/landlord/reviews` | GET | list reviews for properties owned by this landlord | permission | landlord.reviews.respond | tables:reviews,property_ownerships | none | withErrorHandling+json | partial |
| `/api/v1/landlord/reviews/[id]/respond` | POST | landlord responds to a review | permission | landlord.reviews.respond | rpcs:respond_to_review | schemas:respondSchema | withErrorHandling+json | complete |
| `/api/v1/landlord/support/tickets` | GET, POST | list own support tickets. POST — create | permission | support.tickets.create | tables:support_tickets; rpcs:create_ticket | schemas:createSchema | withErrorHandling+json | complete |
| `/api/v1/landlord/support/tickets/[id]` | GET | view own ticket + messages + history | session-active | rls-active-account + ownership-scope | tables:support_tickets,ticket_messages,ticket_attachments,ticket_status_history | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/landlord/support/tickets/[id]/messages` | POST | requester replies | session-active | rpc-delegated:add_ticket_message | rpcs:add_ticket_message | schemas:msgSchema | withErrorHandling+json | complete |
| `/api/v1/landlord/support/tickets/[id]/reopen` | POST | requester reopens a resolved/closed ticket | session-active | rpc-delegated:change_ticket_status | rpcs:change_ticket_status | schemas:reopenSchema | withErrorHandling+json | complete |
| `/api/v1/landlord/verification-cases` | GET, POST | create a new landlord verification case. A verification case is the container for a KYC submission. When created, | session-active | rls-active-account + ownership-scope | tables:verification_cases,landlord_profiles; rpcs:log_audit_event | none | withErrorHandling+json | partial |
| `/api/v1/landlord/verification-status` | GET | read-only verification status | session-active | rls-active-account + ownership-scope | tables:landlord_profiles | none | withErrorHandling+json | partial |

## Domain: agent  (24 routes)

| Route | Methods | Purpose | Auth | Authz | DB access | Validation | Error handling | Status |
|---|---|---|---|---|---|---|---|---|
| `/api/v1/agent/account` | GET | safe account info for the agent | session-active | rls-active-account + ownership-scope | tables:profiles,user_roles,agent_profiles | none | withErrorHandling+json | partial |
| `/api/v1/agent/assignments` | GET | list own assignments | permission | agent.assignments.read_own | tables:property_agent_assignments | schemas:querySchema | withErrorHandling+json | complete |
| `/api/v1/agent/assignments/[id]` | GET | own assignment detail | session-active | rls-active-account + ownership-scope | tables:property_agent_assignments | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/agent/assignments/[id]/accept` | POST | agent accepts a pending assignment invitation | session-active | rls-active-account + ownership-scope | tables:property_agent_assignments; rpcs:log_audit_event | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/agent/assignments/[id]/reject` | POST | agent rejects a pending assignment invitation | session-active | rls-active-account + ownership-scope | tables:property_agent_assignments; rpcs:log_audit_event | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/agent/bookings` | GET | read-only bookings for properties where the agent has an active, approved assignment. assigned properties via has_active_assignment(). Th... | permission | agent.bookings.read_assigned | tables:bookings | schemas:querySchema | withErrorHandling+json | complete |
| `/api/v1/agent/bookings/[id]` | GET | read-only booking detail for an agent with an active assignment to the booking's property. agent's assignment has expired or been revoked... | permission | agent.bookings.read_assigned | tables:bookings | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/agent/commissions` | GET | list own commission records. existed but had no API route. Commissions are derived from booking_financial_allocations where referrer_user... | permission | agent.commissions.read_own | tables:booking_financial_allocations | none | withErrorHandling+json | partial |
| `/api/v1/agent/conversations` | GET, POST | start a new conversation with a student about a property the agent is assigned to. Uses the | permission | agent.messaging.read, agent.messaging.send | tables:conversations; rpcs:create_agent_conversation | schemas:createSchema | withErrorHandling+json | complete |
| `/api/v1/agent/conversations/[id]/messages` | GET, POST | list messages. POST — send message | permission | agent.messaging.read, agent.messaging.send | tables:messages; rpcs:send_message | schemas:sendSchema | withErrorHandling+json | complete |
| `/api/v1/agent/overview` | GET | comprehensive agent dashboard data | permission | agent.assignments.read_own | tables:property_agent_assignments,agent_profiles,units,bookings,reviews,conversations,notifications,support_tickets | none | withErrorHandling+json | partial |
| `/api/v1/agent/payouts` | GET | list own payout requests. existed but had no API route. Agents (as referrers) can request payouts via POST /api/v1/referrer/finance/payou... | permission | agent.payouts.read_own | tables:payout_requests | none | withErrorHandling+json | partial |
| `/api/v1/agent/profile` | GET, PATCH | own agent profile + personal info | session-active | rls-active-account + ownership-scope | tables:agent_profiles,profiles; rpcs:log_audit_event | schemas:agentProfileUpdateSchema | withErrorHandling+json | complete |
| `/api/v1/agent/properties` | GET | update property listing within scope | permission | agent.properties.read_assigned | tables:property_agent_assignments,properties | schemas:querySchema | withErrorHandling+json | complete |
| `/api/v1/agent/properties/[id]` | GET, PATCH | update permitted listing info. Requires at least listing_agent scope | ownership | requireActiveAssignment | tables:properties; rpcs:log_audit_event | schemas:updateSchema | withErrorHandling+json | complete |
| `/api/v1/agent/properties/[id]/images` | GET, POST | request upload authorization (Cloudinary signed params). Requires at least listing_agent scope | ownership | requireActiveAssignment | tables:property_images | schemas:uploadAuthSchema | withErrorHandling+json | complete |
| `/api/v1/agent/properties/[id]/submit` | POST | request landlord approval to publish/update the property listing. This doesn't directly publish — it transitions the property to | ownership | requireActiveAssignment | tables:properties,verification_cases; rpcs:log_audit_event | none | withErrorHandling+json | partial |
| `/api/v1/agent/properties/[id]/units` | GET | units in an assigned property | ownership | requireActiveAssignment | tables:units | schemas:querySchema | withErrorHandling+json | complete |
| `/api/v1/agent/properties/[id]/units/[unitId]` | GET | unit detail in an assigned property. Verifies both the property assignment AND the unit-to-property relationship | ownership | requireActiveAssignment | tables:units | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/agent/referrals` | GET | the agent's referral code, referred students, and commission stats. Same pattern as /api/v1/landlord/referrals but for the agent role | session-active | rls-active-account + ownership-scope | tables:referral_codes,referrals | none | withErrorHandling+json | partial |
| `/api/v1/agent/support/tickets` | GET, POST | list own support tickets. POST — create | permission | support.tickets.create | tables:support_tickets; rpcs:create_ticket | schemas:createSchema | withErrorHandling+json | complete |
| `/api/v1/agent/support/tickets/[id]` | GET | view own ticket + messages + history | session-active | rls-active-account + ownership-scope | tables:support_tickets,ticket_messages,ticket_attachments,ticket_status_history | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/agent/support/tickets/[id]/messages` | POST | requester replies | session-active | rpc-delegated:add_ticket_message | rpcs:add_ticket_message | schemas:msgSchema | withErrorHandling+json | complete |
| `/api/v1/agent/support/tickets/[id]/reopen` | POST | requester reopens a resolved/closed ticket | session-active | rpc-delegated:change_ticket_status | rpcs:change_ticket_status | schemas:reopenSchema | withErrorHandling+json | complete |

## Domain: referrer  (4 routes)

| Route | Methods | Purpose | Auth | Authz | DB access | Validation | Error handling | Status |
|---|---|---|---|---|---|---|---|---|
| `/api/v1/referrer/finance/ledger` | GET | referrer's attributed ledger entries | permission | referrer.finance.read_own | tables:financial_ledger_entries | none | withErrorHandling+json | partial |
| `/api/v1/referrer/finance/overview` | GET | referrer earnings overview | permission | referrer.finance.read_own | rpcs:get_user_balance | none | withErrorHandling+json | partial |
| `/api/v1/referrer/finance/payouts` | GET, POST | request a referrer payout | permission | referrer.finance.read_own, referrer.finance.payout.request | tables:payout_requests; rpcs:request_payout | schemas:req | withErrorHandling+json | complete |
| `/api/v1/referrer/profile` | GET | returns the authenticated user's referral code, shareable link, referral history, and commission overview. - referral_codes table (the us... | session | rls-ownership-scope | tables:referral_codes,referrals; rpcs:get_user_balance | none | withErrorHandling+json | partial |

## Domain: admin  (51 routes)

| Route | Methods | Purpose | Auth | Authz | DB access | Validation | Error handling | Status |
|---|---|---|---|---|---|---|---|---|
| `/api/v1/admin/audit-logs` | GET | audit log access (admin.audit.read) | permission | admin.audit.read | tables:audit_logs | schemas:querySchema | withErrorHandling+json | complete |
| `/api/v1/admin/bookings` | GET | list all bookings (admin view). existed. Operations/super admins had no API to browse all bookings. Supports: | permission | operations.bookings.read_all, admin.properties.manage_all | tables:bookings | none | withErrorHandling+json | partial |
| `/api/v1/admin/config` | GET, POST | list config definitions + active values. POST — create draft | permission | admin.platform.settings.manage | tables:platform_config_definitions,platform_config_versions; rpcs:create_config_draft | schemas:createDraftSchema | withErrorHandling+json | complete |
| `/api/v1/admin/config/versions/[id]` | GET | config version detail + history | permission | admin.platform.settings.manage | tables:platform_config_versions,platform_config_definitions | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/admin/config/versions/[id]/activate` | POST | activate an approved scheduled version | permission | admin.platform.settings.manage | rpcs:activate_scheduled_config | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/admin/config/versions/[id]/approve` | POST | approve pending version | permission | admin.platform.settings.manage | rpcs:approve_config_version | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/admin/config/versions/[id]/reject` | POST | reject pending version | permission | admin.platform.settings.manage | rpcs:reject_config_version | schemas:rejectSchema | withErrorHandling+json | complete |
| `/api/v1/admin/config/versions/[id]/submit` | POST | submit draft for approval | permission | admin.platform.settings.manage | rpcs:submit_config_for_approval | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/admin/finance/commissions` | GET | list commission records | permission | finance.commissions.approve | tables:referral_attribution_snapshots | none | withErrorHandling+json | partial |
| `/api/v1/admin/finance/ledger` | GET | full ledger (admin) | permission | finance.ledger.read | tables:financial_ledger_entries | schemas:q | withErrorHandling+json | complete |
| `/api/v1/admin/finance/overview` | GET | admin financial overview with full metrics. TD-06/TD-17: Enhanced with precise metric categories: - gross_booking_value: sum of total_kob... | permission | admin.finance.read_all | tables:financial_ledger_entries,booking_cost_breakdowns,bookings,payment_attempts,payout_requests | none | withErrorHandling+json | partial |
| `/api/v1/admin/finance/payment-exceptions` | GET | payment anomalies requiring investigation | permission | finance.reconciliation.read | tables:payment_attempts,bookings | none | withErrorHandling+json | partial |
| `/api/v1/admin/finance/payouts` | GET | list all payout requests (admin). POST approve/reject handled by sub-routes | permission | finance.payouts.read | tables:payout_requests | schemas:q | withErrorHandling+json | complete |
| `/api/v1/admin/finance/payouts/[id]/approve` | POST | maker-checker approval | permission | finance.payouts.approve | rpcs:approve_payout_request | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/admin/finance/payouts/[id]/reject` | POST | reject a payout request | permission | finance.payouts.approve | rpcs:reject_payout_request | schemas:rej | withErrorHandling+json | complete |
| `/api/v1/admin/finance/reconciliation` | GET | detect financial discrepancies. Identifies: - Confirmed bookings without allocation | permission | finance.reconciliation.read | tables:bookings,payment_attempts,payout_requests | none | withErrorHandling+json | partial |
| `/api/v1/admin/finance/reconciliation/[id]/resolve` | POST | mark a payment reconciliation exception as reviewed/resolved. detects discrepancies (unallocated bookings, payment exceptions, payout | permission | finance.transactions.reconcile | tables:payment_attempts; rpcs:log_audit_event | schemas:resolveSchema | withErrorHandling+json | complete |
| `/api/v1/admin/finance/refunds` | GET | list refund requests | permission | finance.refunds.approve | tables:refunds | none | withErrorHandling+json | partial |
| `/api/v1/admin/finance/refunds/[id]/approve` | POST | approve a refund request. (migration 0072) instead of doing a direct table update via the service client. The RPC enforces maker-checker ... | permission | finance.refunds.approve | rpcs:approve_refund_request | schemas:approveSchema | withErrorHandling+json | complete |
| `/api/v1/admin/finance/refunds/[id]/reject` | POST | reject a refund request. (migration 0072) instead of doing a direct table update via the service client. The RPC enforces maker-checker (... | permission | finance.refunds.approve | rpcs:reject_refund_request | schemas:rejectSchema | withErrorHandling+json | complete |
| `/api/v1/admin/finance/transactions` | GET | search transactions by reference, booking, or payment | permission | finance.transactions.read | tables:payment_attempts,bookings | none | withErrorHandling+json | partial |
| `/api/v1/admin/finance/transactions/[id]` | GET | transaction detail with linked records | permission | finance.transactions.read | tables:payment_attempts,bookings,financial_ledger_entries | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/admin/operations/overview` | GET | operations admin dashboard data | permission | operations.properties.read_all | tables:properties,profiles,bookings,units,reviews,support_tickets | none | withErrorHandling+json | partial |
| `/api/v1/admin/overview` | GET | administrative summary | permission | admin.users.read_all | tables:profiles,verification_cases | none | withErrorHandling+json | partial |
| `/api/v1/admin/permissions` | GET | permission catalogue. - code, description, category Authorization: admin.users.read_all | permission | admin.users.read_all | tables:permissions | none | withErrorHandling+json | partial |
| `/api/v1/admin/properties` | GET | list all properties (admin view). list route existed. Operations/super admins had no API to browse all properties across all landlords | permission | operations.properties.read_all, admin.properties.manage_all | tables:properties | none | withErrorHandling+json | partial |
| `/api/v1/admin/review-reports` | GET | list pending/all review reports | permission | admin.reviews.moderate | tables:review_reports | none | withErrorHandling+json | partial |
| `/api/v1/admin/review-reports/[id]/resolve` | POST | mark a report reviewed/dismissed/actioned | permission | admin.reviews.moderate | rpcs:resolve_review_report | schemas:resolveSchema | withErrorHandling+json | complete |
| `/api/v1/admin/reviews/[id]` | GET | review detail incl. responses, reports, moderation audit history | permission | admin.reviews.moderate | tables:reviews,review_reports,audit_logs | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/admin/reviews/[id]/moderate` | POST | publish/hide/remove a review with a mandatory reason | permission | admin.reviews.moderate | rpcs:moderate_review | schemas:moderateSchema | withErrorHandling+json | complete |
| `/api/v1/admin/reviews/queue` | GET | moderation queue (all reviews, filterable by status) | permission | admin.reviews.moderate | tables:reviews | none | withErrorHandling+json | partial |
| `/api/v1/admin/risk/flags` | GET, POST | list risk flags. POST — create | permission | risk.flags.read, risk.flags.investigate | tables:risk_flags; rpcs:create_risk_flag | schemas:createSchema | withErrorHandling+json | complete |
| `/api/v1/admin/risk/flags/[id]` | GET | risk flag detail with notes + history | permission | risk.flags.read | tables:risk_flags,risk_notes,risk_status_history,audit_logs | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/admin/risk/flags/[id]/notes` | POST | add investigation note | permission | risk.flags.read | rpcs:add_risk_note | schemas:noteSchema | withErrorHandling+json | complete |
| `/api/v1/admin/risk/flags/[id]/status` | POST | change risk flag status | permission | risk.flags.investigate, risk.flags.resolve | rpcs:change_risk_flag_status | schemas:statusSchema | withErrorHandling+json | complete |
| `/api/v1/admin/roles` | GET | role catalogue. assignment count for each role. Authorization: admin.users.read_all. Catalogue fields exposed: | permission | admin.users.read_all | tables:roles,role_permissions,user_roles | none | withErrorHandling+json | partial |
| `/api/v1/admin/roles/[roleId]` | GET | role detail. - Role info (id, name, display_name, description, is_administrative, is_assignable_via_api) | permission | admin.users.read_all | tables:roles,role_permissions,user_roles | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/admin/roles/[roleId]/permissions` | GET | role permission detail. Read-only — no mutation capability is exposed (per §4.G: "do not implement permission-mapping mutation unless the... | permission | admin.users.read_all | tables:roles,role_permissions | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/admin/support/tickets/[id]/attachments/[attachmentId]/download` | GET | signed URL for attachment | permission | support.tickets.read | tables:ticket_attachments | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/admin/system-health` | GET | platform health + security overview. system-health or security dashboard endpoint existed. Only the background cron/security-drift worker... | permission | admin.system.health.read | tables:profiles,properties,bookings,payment_attempts,payout_requests,refunds,verification_cases,support_tickets,risk_flags,notification_outbox,audit_logs | none | withErrorHandling+json | partial |
| `/api/v1/admin/users` | GET | list users (admin only) | permission | admin.users.read_all | tables:profiles | schemas:querySchema | withErrorHandling+json | complete |
| `/api/v1/admin/users/[id]` | GET | user detail (admin only) | permission | admin.users.read_all | tables:profiles,user_roles | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/admin/users/[id]/roles` | GET, POST | assign a role. GET returns the target user's active AND historical (revoked) assignments | permission | admin.users.read_all, admin.roles.assign, admin.roles.assign_root, mfa+root-admin-target | tables:profiles,user_roles,roles; rpcs:assign_role | schemas:assignSchema | withErrorHandling+json | complete |
| `/api/v1/admin/users/[id]/roles/[roleId]` | DELETE | revoke a role. Body (or ?reason= query): { reason: string } - reason is mandatory | permission | admin.roles.revoke, admin.roles.revoke_root | tables:roles; rpcs:revoke_role | schemas:revokeSchema | withErrorHandling+json | complete |
| `/api/v1/admin/users/[id]/status` | PATCH | change user account status | permission | admin.users.manage | tables:profiles,user_status_history; rpcs:log_audit_event | schemas:statusSchema | withErrorHandling+json | complete |
| `/api/v1/admin/verification/cases` | GET | review queue | permission | verification.students.read | tables:verification_cases,profiles | schemas:querySchema | withErrorHandling+json | complete |
| `/api/v1/admin/verification/cases/[id]` | GET | reviewer case detail | permission | verification.students.read | tables:verification_cases,verification_documents,verification_decisions | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/admin/verification/cases/[id]/approve` | POST | POST approve | permission | verification.students.approve | tables:verification_cases,verification_decisions; rpcs:log_audit_event | schemas:decisionSchema | withErrorHandling+json | complete |
| `/api/v1/admin/verification/cases/[id]/documents/[documentId]` | GET | signed download URL for reviewer | permission | verification.documents.read | tables:verification_documents | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/admin/verification/cases/[id]/reject` | POST | POST reject | permission | verification.students.approve | tables:verification_cases,verification_decisions; rpcs:log_audit_event | schemas:decisionSchema | withErrorHandling+json | complete |
| `/api/v1/admin/verification/cases/[id]/request-correction` | POST | POST request correction | permission | verification.students.review | tables:verification_cases,verification_decisions; rpcs:log_audit_event | schemas:correctionSchema | withErrorHandling+json | complete |

## Domain: support  (8 routes)

| Route | Methods | Purpose | Auth | Authz | DB access | Validation | Error handling | Status |
|---|---|---|---|---|---|---|---|---|
| `/api/v1/support/operations/metrics` | GET | operational performance summaries | permission | support.tickets.manage_all | tables:support_tickets | none | withErrorHandling+json | partial |
| `/api/v1/support/operations/queue` | GET | supervisor queue overview (overdue, escalated, unassigned) | permission | support.tickets.manage_all | tables:support_tickets | none | withErrorHandling+json | partial |
| `/api/v1/support/operations/workload` | GET | staff workload distribution | permission | support.tickets.manage_all | tables:support_tickets | none | withErrorHandling+json | partial |
| `/api/v1/support/tickets` | GET | staff ticket queue with filtering | permission | support.tickets.read | tables:support_tickets | none | withErrorHandling+json | partial |
| `/api/v1/support/tickets/[id]` | GET | staff ticket detail with messages, history, assignments, attachments | permission | support.tickets.read | tables:support_tickets,ticket_messages,ticket_attachments,ticket_status_history,ticket_assignments,audit_logs | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/support/tickets/[id]/assign` | POST | assign/reassign a ticket | permission | support.tickets.assign | rpcs:assign_ticket | schemas:assignSchema | withErrorHandling+json | complete |
| `/api/v1/support/tickets/[id]/messages` | POST | staff reply (public or internal note) | permission | support.tickets.read | rpcs:add_ticket_message | schemas:msgSchema | withErrorHandling+json | complete |
| `/api/v1/support/tickets/[id]/status` | POST | change ticket status (staff transitions) | permission | support.tickets.assign, support.tickets.escalate, support.tickets.resolve, support.tickets.close | rpcs:change_ticket_status | schemas:statusSchema | withErrorHandling+json | complete |

## Domain: verification  (6 routes)

| Route | Methods | Purpose | Auth | Authz | DB access | Validation | Error handling | Status |
|---|---|---|---|---|---|---|---|---|
| `/api/v1/verification` | GET | authenticated user's verification overview | session-active | rls-active-account + ownership-scope | tables:verification_cases,student_profiles,landlord_profiles,agent_profiles | none | withErrorHandling+json | partial |
| `/api/v1/verification/cases` | GET, POST | list own verification cases | session-active | rls-active-account + ownership-scope | tables:verification_cases; rpcs:log_audit_event | schemas:querySchema,createCaseSchema | withErrorHandling+json | complete |
| `/api/v1/verification/cases/[id]` | GET, PATCH | resubmit a case. The PATCH resubmission previously used the service-role client to UPDATE | session-active | rls-active-account + ownership-scope | tables:verification_cases,verification_decisions; rpcs:submit_verification_case,resubmit_verification_case | schemas:patchSchema | withErrorHandling+json | complete |
| `/api/v1/verification/cases/[id]/documents` | GET, POST | list own case documents | session-active | rls-active-account + ownership-scope | tables:verification_cases,verification_documents | schemas:uploadAuthSchema,registerSchema | withErrorHandling+json | complete |
| `/api/v1/verification/cases/[id]/documents/[documentId]` | GET, DELETE | delete evidence. Only permitted when the case status allows modification (pending, resubmission_required) | session-active | rls-active-account + ownership-scope | tables:verification_cases,verification_documents | parse (no schema name) | withErrorHandling+json | complete |
| `/api/v1/verification/requirements` | GET | verification requirements for the authenticated user | session-active | rls-active-account + ownership-scope | tables:user_roles | none | withErrorHandling+json | partial |

## Domain: cron  (9 routes)

| Route | Methods | Purpose | Auth | Authz | DB access | Validation | Error handling | Status |
|---|---|---|---|---|---|---|---|---|
| `/api/cron/config-activate` | GET | auto-activate scheduled config changes | cron-secret | secret/signature | tables:platform_config_versions; rpcs:activate_scheduled_config | none | json-responses | complete |
| `/api/cron/notification-worker` | GET | Vercel Cron entry point for the notification delivery worker. Vercel Cron invokes this route on the schedule declared in `vercel.json` | cron-secret | secret/signature | tables:profiles,notification_preferences,notifications; rpcs:recover_stalled_outbox_events,claim_outbox_events,complete_outbox_event,fail_outbox_event | none | try-catch+json | complete |
| `/api/cron/process-agent-commissions` | GET | process pending agent commission payouts | cron-secret | secret/signature | tables:referral_attribution_snapshots | none | json-responses | complete |
| `/api/cron/process-deletions` | GET | process account deletion requests | cron-secret | secret/signature | tables:profiles | none | json-responses | complete |
| `/api/cron/reconciliation` | GET | daily financial reconciliation scan | cron-secret | secret/signature | tables:bookings,payment_attempts,financial_ledger_entries,payout_requests; rpcs:get_active_config_value | none | json-responses | complete |
| `/api/cron/retention` | GET | daily data retention cleanup | cron-secret | secret/signature | tables:bookings,notification_outbox,notifications | none | json-responses | complete |
| `/api/cron/risk-scan` | GET | auto-detect risk indicators (TD-16) | cron-secret | secret/signature | rpcs:scan_risk_indicators | none | json-responses | complete |
| `/api/cron/saved-searches` | GET | check for new properties matching saved searches | cron-secret | secret/signature | none | none | json-responses | complete |
| `/api/cron/security-drift` | GET | detect security configuration drift | cron-secret | secret/signature | tables:notification_outbox,bookings; rpcs:get_active_config_value | none | json-responses | complete |

## Domain: internal  (1 routes)

| Route | Methods | Purpose | Auth | Authz | DB access | Validation | Error handling | Status |
|---|---|---|---|---|---|---|---|---|
| `/api/internal/notification-worker` | GET, POST | notification delivery worker. in-app notifications table, and records success/failure. Authentication: protected by a server-side secret ... | worker-secret | secret/signature | tables:notification_outbox,profiles,notification_preferences,notifications; rpcs:recover_stalled_outbox_events,claim_outbox_events,complete_outbox_event,fail_outbox_event | none | try-catch+json | complete |

## Domain: webhooks  (1 routes)

| Route | Methods | Purpose | Auth | Authz | DB access | Validation | Error handling | Status |
|---|---|---|---|---|---|---|---|---|
| `/api/webhooks/paystack` | POST | Paystack webhook handler. 'confirmed'. The flow: 1. Read the raw request body (NOT parsed JSON — needed for signature) | paystack-webhook | rpc-delegated:record_payment_failure,record_payment_failure,process_verified_payment,record_payment_failure | tables:webhook_events,payment_attempts,audit_logs,bookings; rpcs:record_payment_failure,process_verified_payment | parse (no schema name) | try-catch+json | complete |
