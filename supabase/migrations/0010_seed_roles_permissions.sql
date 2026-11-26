-- ===========================================================================
-- NetLodge — Migration 0010: Seed Roles & Permission Catalogue
-- ===========================================================================
-- Seeds the 10 platform roles and the foundational permission catalogue with
-- role-permission mappings, per the approved NetLodge RBAC/PBAC specification.
--
-- root_admin is NOT assignable via the API (is_assignable_via_api = false) and
-- must never be granted through normal registration or a user-facing endpoint.
--
-- This migration is idempotent (ON CONFLICT DO NOTHING).
-- ===========================================================================

-- Roles ---------------------------------------------------------------------

-- Permissions (foundational catalogue for Milestone 1 scope) ----------------
-- Codes follow the <domain>.<action>[_<scope>] convention from the blueprint.

-- Role-permission mappings --------------------------------------------------
-- [PHASE 10 WORKSTREAM C 2026-11-26] The following application-data INSERT
-- statements were removed from this migration and relocated:
--   CATALOGUE (2 INSERTs, tables: public.permissions, public.roles) → supabase/bootstrap/reference_data.sql
-- The schema DDL in this migration is unchanged. See Phase 10 report.

do $$
declare
  pair text;
  parts text[];
  mappings text[] := array[
    'student|profile.read_own',
    'student|profile.update_own',
    'student|student.verification.submit',
    'student|student.verification.read_own',
    'student|student.favourites.manage_own',
    'student|student.notifications.read_own',
    'student|properties.read_public',
    'student|units.read_public',
    'student|universities.read_public',
    'student|locations.read_public',
    'student|reviews.read_public',
    'student|pricing.read_public',
    'landlord|profile.read_own',
    'landlord|profile.update_own',
    'landlord|landlord.properties.create',
    'landlord|landlord.properties.read_own',
    'landlord|landlord.properties.update_own',
    'landlord|landlord.properties.submit_verification',
    'landlord|landlord.units.create_own',
    'landlord|landlord.units.read_own',
    'landlord|landlord.units.update_own',
    'landlord|landlord.agents.invite',
    'landlord|landlord.agents.authorize',
    'landlord|landlord.agents.revoke',
    'landlord|landlord.agents.read_assigned',
    'landlord|properties.read_public',
    'landlord|units.read_public',
    'landlord|universities.read_public',
    'landlord|locations.read_public',
    'agent|profile.read_own',
    'agent|profile.update_own',
    'agent|agent.assignments.read_own',
    'agent|agent.properties.read_assigned',
    'agent|agent.properties.update_assigned',
    'agent|agent.units.read_assigned',
    'agent|agent.units.manage_assigned',
    'agent|properties.read_public',
    'agent|units.read_public',
    'verification_officer|verification.students.read',
    'verification_officer|verification.students.review',
    'verification_officer|verification.students.approve',
    'verification_officer|verification.students.reject',
    'verification_officer|verification.landlords.approve',
    'verification_officer|verification.properties.approve',
    'verification_officer|verification.agents.approve',
    'verification_officer|verification.documents.read',
    'support_admin|support.tickets.read',
    'support_admin|support.tickets.create',
    'support_admin|support.users.read_basic',
    'operations_admin|operations.properties.read_all',
    'operations_admin|operations.properties.moderate',
    'operations_admin|operations.users.read_basic',
    'finance_admin|finance.transactions.read',
    'finance_admin|finance.refunds.approve',
    'finance_admin|finance.payouts.approve',
    'finance_admin|finance.commissions.approve',
    'risk_admin|risk.users.flag',
    'risk_admin|risk.bookings.investigate',
    'super_admin|admin.users.read_all',
    'super_admin|admin.users.manage',
    'super_admin|admin.roles.assign',
    'super_admin|admin.roles.revoke',
    'super_admin|admin.platform.settings.manage',
    'super_admin|admin.finance.read_all',
    'super_admin|admin.audit.read',
    'super_admin|operations.properties.read_all',
    'super_admin|finance.transactions.read'
  ];
begin
  foreach pair in array mappings
  loop
    parts := string_to_array(pair, '|');
    insert into public.role_permissions (role_id, permission_id)
      select ro.id, pe.id
      from public.roles ro, public.permissions pe
      where ro.name = parts[1] and pe.code = parts[2]
    on conflict do nothing;
  end loop;
end;
$$;
