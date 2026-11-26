-- ===========================================================================
-- NetLodge — Migration 0055: Phase 11 security fix — permission scoping
-- ===========================================================================
-- Fixes three critical security issues introduced in migration 0054:
--
--   BUG-1 (CRITICAL): support.tickets.read was mapped to student, landlord,
--     and agent roles. This gave ALL requesters access to ALL tickets (not
--     just their own) via the RLS policy `support_tickets_select` which
--     allows `has_permission(self, 'support.tickets.read')` to see every
--     ticket. Requesters should only see their own tickets via the
--     `requester_id = self_profile_id()` check — they do NOT need the
--     permission.
--
--   BUG-2 (CRITICAL): the ticket_messages RLS policy allowed
--     `support.tickets.read` permission holders to see ALL messages
--     including internal notes. Combined with BUG-1, this meant students
--     could see staff internal notes on any ticket. Fix: internal notes
--     require the `support.tickets.internal_notes` permission (staff only).
--
--   BUG-3 (HIGH): support.tickets.manage_all was mapped to support_admin.
--     This made every support_admin a supervisor, blurring the staff/
--     supervisor boundary. Fix: remove manage_all from support_admin;
--     only super_admin keeps it. A future migration can add a dedicated
--     support supervisor role if needed.
--
-- No applied migration is edited. No RLS policy is weakened.
-- TEST only. PROD is not touched.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Remove support.tickets.read from student, landlord, agent
-- ---------------------------------------------------------------------------
-- Requesters access their own tickets via `requester_id = self_profile_id()`
-- in the RLS policy. They do NOT need the support.tickets.read permission,
-- which grants access to ALL tickets (staff scope).
delete from public.role_permissions
where permission_id = (select id from public.permissions where code = 'support.tickets.read')
  and role_id in (
    select id from public.roles where name in ('student', 'landlord', 'agent')
  );

-- ---------------------------------------------------------------------------
-- 2. Remove support.tickets.manage_all from support_admin
-- ---------------------------------------------------------------------------
-- Only super_admin keeps manage_all. support_admin remains a regular
-- support staff role with operational permissions (assign, escalate,
-- resolve, close, internal_notes) but NOT supervisor access to ops
-- queue, workload, or metrics.
delete from public.role_permissions
where permission_id = (select id from public.permissions where code = 'support.tickets.manage_all')
  and role_id in (
    select id from public.roles where name = 'support_admin'
  );

-- ---------------------------------------------------------------------------
-- 3. Fix ticket_messages RLS policy — internal notes isolation
-- ---------------------------------------------------------------------------
-- Replace the existing policy. Internal notes (visibility='internal') are
-- ONLY visible to users with the support.tickets.internal_notes permission.
-- Public messages are visible to ticket participants (requester, assigned
-- staff) and staff with support.tickets.read.
drop policy if exists ticket_messages_select on public.ticket_messages;

create policy ticket_messages_select on public.ticket_messages
  for select to authenticated
  using (
    exists (
      select 1 from public.support_tickets t
      where t.id = ticket_messages.ticket_id
      and (
        -- Internal notes: ONLY visible to staff with internal_notes permission.
        -- Requesters NEVER see internal notes, even on their own tickets.
        (ticket_messages.visibility = 'internal'
         and public.has_permission(public.self_profile_id(), 'support.tickets.internal_notes'))
        -- Public messages: visible to requester, assigned staff, and
        -- staff with support.tickets.read permission.
        or (ticket_messages.visibility = 'public'
            and (
              t.requester_id = public.self_profile_id()
              or t.assigned_to = public.self_profile_id()
              or public.has_permission(public.self_profile_id(), 'support.tickets.read')
            )
        )
      )
    )
  );

-- ===========================================================================
-- End of migration 0055
-- ===========================================================================
