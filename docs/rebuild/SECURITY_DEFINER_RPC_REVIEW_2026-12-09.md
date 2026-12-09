# SECURITY DEFINER RPC review — 2026-12-09

## Scope and method

Reviewed the 52 advisor warning signatures on the TEST project after migrations 0126–0145. There are 50 distinct function names; `approve_refund_request` and `reject_refund_request` each have two callable overloads, and both overloads were reviewed separately.

This is a source/permission/RLS review, not a complete penetration test. TEST currently has no Auth users and no representative business records, so user-to-user authorization, concurrency and end-to-end API workflows still need seeded integration tests.

## Findings fixed in this pass

| Migration | Finding | Change |
|---|---|---|
| 0139 | Revoked direct permission rows still counted by `has_permission` | Filter both direct grants and denials by `revoked_at IS NULL` |
| 0139 | Invite acceptance called the admin role-assignment RPC with the invitee as actor and target | Use the invitation-specific locked acceptance flow; preserve inviter provenance and root-admin MFA |
| 0139/0140 | NULL invitation expiry bypassed validation; email regex escaping was inconsistent | Reject NULL expiry and use a slash-free literal-dot regex |
| 0141 | Caller could choose an arbitrary booking hold duration | Read hold duration from active DB config; retain old argument only for compatibility |
| 0141 | Payout reviewer could reject their own payout | Add maker-checker guard |
| 0141 | Staff with read-only ticket access could reopen tickets | Require ticket-update capability for staff reopen |
| 0142 | Ticket attachment registration accepted arbitrary Storage object paths | Require an existing object in the private ticket bucket owned by the caller |
| 0142 | Storage RLS policy called an internal-only helper | Use the participant-filtered `ticket_attachments` RLS policy instead |
| 0142 | Support role permission mappings did not match `manage_all` / supervisor capabilities | Add ticket-read to support_admin and ticket-update to support_supervisor |
| 0143 | Read-only security-feed permission also authorized writing dispositions | Add `admin.security.disposition` for risk_admin, root_admin and super_admin only |
| 0143 | Verification submission omitted active-account and row-lock checks | Require active account and lock the draft case |
| 0143 | Ticket requester role was caller-asserted without role validation | Require the actor to hold the selected active role |
| 0144 | Payout RPC relied on API-only input validation | Validate party type, positive amount, bank-reference length and notes length in SQL |
| 0145 | Ordinary role-assignment permission could revoke a root-admin invitation | Require `admin.roles.assign_root` for root-admin invitation revocation |
| 0145 | Verification resubmission skipped the document-presence check and row lock | Require at least one document and serialize resubmissions |

## Individual signature review

| # | RPC signature | Decision | Review result |
|---:|---|---|---|
| 1 | `accept_admin_invitation(uuid,text,uuid)` | Hardened — 0139 | Authenticated invitee, exact email match, pending/expiry checks, role revalidation and root-admin MFA; no call to self-assignment RPC |
| 2 | `accept_assignment(uuid)` | Retain | Active assigned agent, scoped permission and pending assignment state checked |
| 3 | `add_ticket_message(uuid,text,ticket_message_visibility)` | Retain | Active account, requester/assignee/support access; internal visibility requires internal-notes permission |
| 4 | `approve_payout_request(uuid,text,uuid)` | Retain | Finance review permission, row lock, pending state and requester/reviewer separation |
| 5 | `approve_refund_request(uuid,text)` | Retain | Finance refund approval permission, active account, reason, pending state and self-review prohibition |
| 6 | `approve_refund_request(uuid,text,text,uuid)` | Retain | Same authorization and maker-checker checks; metadata overload separately inspected |
| 7 | `approve_verification_case_atomic(uuid,text)` | Retain | Entity-aware verification approval permission and atomic decision path |
| 8 | `can_manage_property(uuid,uuid)` | Converted — 0148 | Wrapper does no privileged table access; delegates to scoped ownership/assignment helpers under caller privileges |
| 9 | `cancel_booking(uuid,text)` | Retain | Booking ownership and allowed booking-state checks inside the function |
| 10 | `change_ticket_status(uuid,ticket_status,text)` | Hardened — 0141/0142 | Requester/assignee/staff checks and transition-specific permissions; staff reopen requires update capability |
| 11 | `create_agent_conversation(uuid,uuid,text)` | Retain | Agent assignment, active target student and unique conversation constraints checked |
| 12 | `create_booking(uuid,uuid,date,date,rental_period,text,text,integer)` | Hardened — 0141 | Active student permission, locked unit, date-overlap check, server-configured hold and SHA-256 idempotency validation |
| 13 | `create_conversation(uuid,text)` | Retain | Active student permission and published property/authorized counterpart checks |
| 14 | `create_payment_attempt(uuid)` | Retain | Caller must own the booking; payment state and attempt creation guarded |
| 15 | `create_property_with_ownership(text,property_type,text,uuid,uuid,uuid,uuid,text,text,text)` | Retain | Property-create permission and atomic initial ownership creation |
| 16 | `create_ticket(text,text,ticket_category,ticket_priority,text,uuid,uuid,uuid,uuid,uuid)` | Hardened — 0143 | Active requester, create permission, bounded text, priority clamp and selected requester role verified against active roles |
| 17 | `edit_review(uuid,integer,text,text)` | Retain | Review owner and review-edit permission checked; input and review state constrained |
| 18 | `get_active_config_value(text)` | Converted — 0146 | Read-only; authenticated SELECT grants and active-version RLS provide the required boundary; key allowlist retained |
| 19 | `get_user_balance(uuid,payout_party_type)` | Retain | Own balance or `admin.finance.read_all`; cross-user query is not generally available |
| 20 | `has_active_assignment(uuid,uuid)` | Converted — 0149 | Assignment SELECT RLS already exposes only the caller's own landlord/agent assignments |
| 21 | `has_assignment_with_scope(uuid,uuid,assignment_scope)` | Converted — 0149 | Assignment SELECT RLS already scopes rows to the caller; scope remains explicit |
| 22 | `has_permission(uuid,text)` | Hardened — 0139 | Self-scoped for authenticated users; direct grants and denials ignored after revocation |
| 23 | `has_role(uuid,text)` | Retain helper | Authenticated target is self-scoped; active role assignment semantics retained |
| 24 | `has_verified_mfa(uuid)` | Retain helper | Own MFA state or narrowly privileged root-role assignment check |
| 25 | `is_account_active(uuid)` | Converted — 0147 | Caller RLS exposes own profile or admin.users.read_all; removed broader property-manager account-status lookup |
| 26 | `issue_admin_invitation(citext,text,text,text,uuid,integer)` | Hardened — 0139/0140 | Assignment vs root-assignment permission, role assignability, email validation and non-NULL 1–30 day expiry |
| 27 | `landlord_check_in(uuid)` | Retain | Active actor, check-in permission, property ownership and confirmed booking state under row lock |
| 28 | `landlord_check_out(uuid)` | Retain | Active actor, check-out permission, property ownership and checked-in/occupied state under row lock |
| 29 | `log_audit_event(text,text,uuid,audit_severity,jsonb,uuid,text,uuid)` | Retain | Actor is derived from authenticated identity; event types and caller-supplied metadata are constrained |
| 30 | `mark_conversation_read(uuid)` | Retain | Conversation participant check; only the caller's read state is changed |
| 31 | `mark_message_delivered(uuid)` | Retain | Message recipient/participant check; caller cannot mark another user's message delivered |
| 32 | `mark_message_read(uuid)` | Retain | Message recipient/participant check; caller cannot mark another user's message read |
| 33 | `owns_property(uuid,uuid)` | Retain helper | Authenticated target is self-scoped; admin exceptions are limited to property-management/finance permissions |
| 34 | `record_security_event_disposition(uuid,text,text)` | Hardened — 0143 | Separate write permission, active account, existing source event and bounded note |
| 35 | `register_ticket_attachment(uuid,text,text,text,integer)` | Hardened — 0142 | Ticket participant check plus Storage object existence, private bucket and caller ownership |
| 36 | `reject_assignment(uuid,text)` | Retain | Active assigned agent and assignment state/permission checked |
| 37 | `reject_payout_request(uuid,text,text,uuid)` | Hardened — 0141 | Finance review permission, row lock, pending state, reason and self-review prohibition |
| 38 | `reject_refund_request(uuid,text)` | Retain | Finance refund permission, active account, pending state and self-review prohibition |
| 39 | `reject_refund_request(uuid,text,text,uuid)` | Retain | Same authorization and maker-checker checks; metadata overload separately inspected |
| 40 | `reject_verification_case(uuid,verification_decision,text)` | Retain | Entity-specific rejection permission and valid decision/state checks |
| 41 | `report_review(uuid,text)` | Retain | Only published reviews; reporter cannot report own review; partial unique index blocks duplicate pending reports |
| 42 | `request_payout(bigint,payout_party_type,text,text)` | Hardened — 0144 | Active account, role-specific permission, verification gate, advisory lock, balance check and SQL-level input bounds |
| 43 | `respond_to_review(uuid,text)` | Retain | Property ownership and landlord response permission checked |
| 44 | `resubmit_verification_case(uuid)` | Hardened — 0145 | Active owner, row lock, rejected/resubmission-required state and document-presence check |
| 45 | `revoke_admin_invitation(uuid,text,text,uuid)` | Hardened — 0145 | Permission now depends on the invited role; root-admin invitations require root-assignment permission |
| 46 | `revoke_user_permission(uuid,text,text,text,uuid)` | Retain | Active administrator with permission-management grant; self-revocation blocked; revocation audited |
| 47 | `run_retention_dry_run(uuid)` | Retain — privileged | Authenticated execution requires compliance.manage; policy INSERT/UPDATE is service-role-only and dry-run only executes approved, service-managed policy rows |
| 48 | `self_profile_id()` | Retain helper | Returns the current authenticated profile identity; foundational to RLS and RPC identity checks |
| 49 | `send_message(uuid,text)` | Retain | Active actor, conversation participant/assignment and role-specific messaging permission |
| 50 | `submit_review(uuid,uuid,integer,text,text)` | Retain | Student permission, booking/property eligibility and review constraints checked |
| 51 | `submit_verification_case(uuid)` | Hardened — 0143 | Active case owner, draft state, row lock and uploaded-document requirement |
| 52 | `transfer_property_ownership(uuid,uuid,uuid,numeric,text,text,uuid)` | Retain | Current owner or authorized property admin, active new owner, share/ownership checks and audit trail |

## Current disposition

- 16 issue groups were fixed through migrations 0139–0145.
- No blanket authenticated revokes were used. RLS helpers and user-facing business RPCs remain callable where the app or RLS requires them.
- Zero public SECURITY DEFINER functions are executable by `anon`.
- Zero public SECURITY DEFINER functions have an unpinned search path.
- The advisor still reports 52 authenticated-executable SECURITY DEFINER warnings. These are pending policy decisions, not automatically vulnerabilities.
- `scripts/audit/db_hardening_assertions.sql` passed after migration 0145.
- End-to-end role tests with seeded Auth users, ownership/assignment records, bookings, tickets and verification documents remain required before production readiness.
