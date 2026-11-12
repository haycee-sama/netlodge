-- ===========================================================================
-- NetLodge — Migration 0016: Trustworthy audit logging (fixes M1)
-- ===========================================================================
-- Phase 4.1 audit finding M1: the `audit_logs_insert_any` policy used
-- `WITH CHECK (true)`, allowing any authenticated user to INSERT an audit row
-- with `actor_user_id` set to ANY existing profile id (FK blocked non-existent
-- ids, but real-user forgery was possible — framing another user for a
-- privileged-looking event).
--
-- Fix: the INSERT policy now requires `actor_user_id = self_profile_id()` — a
-- user can only insert audit events attributed to THEMSELVES. Trusted server-
-- side audit events are written via the service_role key (which bypasses RLS),
-- so they remain fully supported. The append-only triggers (prevent_update /
-- prevent_delete from migration 0009) continue to block UPDATE/DELETE.
--
-- Event attribution model:
--   - Self-attributed user actions (e.g. a user's own login, own settings
--     change): writable by the authenticated user (actor = self).
--   - Privileged/administrative events (role assignments, suspensions,
--     verification decisions, financial actions): written server-side via
--     service_role (bypasses RLS), attributed to the admin actor.
--   - System/background events: written via service_role.
-- ===========================================================================

drop policy if exists audit_logs_insert_any on public.audit_logs;

create policy audit_logs_insert_self on public.audit_logs
  for insert to authenticated
  with check (actor_user_id = public.self_profile_id());

-- Note: service_role bypasses RLS, so trusted server-side inserts with any
-- legitimate actor_user_id (including admin actors) are unaffected.
