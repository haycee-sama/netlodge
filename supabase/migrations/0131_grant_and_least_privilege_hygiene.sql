-- ===========================================================================
-- NetLodge — Migration 0131: grant + least-privilege hygiene
-- (closes audit findings RP-2, FZ-8.)
-- ===========================================================================
-- Problems:
--   RP-2: assign_role (re-created in 0077 with a new signature) is granted
--     ONLY to service_role. The admin route calls it via the authenticated
--     (publishable-key) client, so it would raise "permission denied for
--     function assign_role" at runtime — breaking admin role management
--     from the UI. The RPC is SECURITY DEFINER, derives the actor from
--     self_profile_id(), re-checks admin.roles.assign / admin.roles.assign_root,
--     blocks self-assignment, and requires MFA for root_admin targets — so
--     granting to authenticated is safe (the RPC is the security boundary,
--     not the grant). revoke_role is already granted to authenticated.
--   FZ-8: bank_accounts grants full DML (select, insert, update, delete) to
--     authenticated (0076:144). Mitigated by FORCE RLS + self-scoped policies,
--     but broader than least-privilege for a PII table. Revoke DML from
--     authenticated; keep SELECT (the policies scope to self) and route
--     writes through service_role / SD RPCs. (FORCE RLS remains, so even
--     service_role writes are policy-scoped.)
--
-- FZ-11 (0124 anon-grant revocations): the migration file is present and
--   committed. Whether it has been APPLIED to the live TEST DB is a
--   deployment-state question that cannot be answered from the repo. This
--   migration does NOT re-issue 0124 (it is idempotent if applied). The
--   final report flags FZ-11 as "confirm 0124 applied in TEST/PROD".
--
-- Scope: 2 grant changes. No schema changes. No RLS changes. Forward-only.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. RP-2: grant execute on assign_role to authenticated.
--    The RPC is SECURITY DEFINER and derives the actor from self_profile_id()
--    internally; it re-checks admin.roles.assign / admin.roles.assign_root,
--    blocks self-assignment, and requires MFA for root_admin targets. The
--    grant to authenticated is safe because the RPC is the security boundary.
--    This unblocks the admin role-management UI (which uses the publishable-
--    key client with the user's cookie session).
-- ---------------------------------------------------------------------------
grant execute on function public.assign_role(uuid, text, text, text, uuid) to authenticated;

comment on function public.assign_role(uuid, text, text, text, uuid) is
  'Migration 0131 (RP-2): now granted to authenticated (was service_role-only, which broke the admin role-management UI). Safe because the RPC is SECURITY DEFINER + derives the actor from self_profile_id() + re-checks admin.roles.assign / admin.roles.assign_root + blocks self-assignment + requires MFA for root_admin.';

-- ---------------------------------------------------------------------------
-- 2. FZ-8: revoke DML from authenticated on bank_accounts.
--    Keep SELECT (the bank_accounts_*_own RLS policies scope to self). Writes
--    go through service_role / SD RPCs. FORCE RLS (0088) remains, so even
--    service_role writes are policy-scoped. This narrows the authenticated
--    grant from full DML to SELECT-only — least-privilege for a PII table.
-- ---------------------------------------------------------------------------
revoke insert, update, delete on public.bank_accounts from authenticated;

comment on table public.bank_accounts is
  'Migration 0131 (FZ-8): authenticated DML revoked (was full select/insert/update/delete). SELECT remains (scoped by bank_accounts_*_own RLS policies). Writes go through service_role (FORCE RLS still applies). Least-privilege for a PII table.';
