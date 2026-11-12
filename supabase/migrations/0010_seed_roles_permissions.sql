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
insert into public.roles (name, display_name, description, is_administrative, is_assignable_via_api) values
  ('student',              'Student',              'Accommodation seeker who searches, books and pays for units.', false, true),
  ('landlord',             'Landlord',             'Property owner or authorized property controller.', false, true),
  ('agent',                'Agent',                'Person managing/marketing properties on behalf of a landlord (property-specific assignment).', false, true),
  ('support_admin',        'Support Admin',        'Customer support and issue resolution.', true, false),
  ('operations_admin',     'Operations Admin',     'Day-to-day marketplace operations.', true, false),
  ('verification_officer', 'Verification Officer', 'KYC, property and document verification.', true, false),
  ('finance_admin',        'Finance Admin',        'Financial records, reconciliation and payouts.', true, false),
  ('risk_admin',           'Risk/Fraud Admin',     'Fraud monitoring, disputes and suspicious activity.', true, false),
  ('super_admin',          'Super Admin',          'Full platform administration.', true, false),
  ('root_admin',           'Root Admin',           'Highest-level platform governance (break-glass).', true, false)
on conflict (name) do nothing;

-- Permissions (foundational catalogue for Milestone 1 scope) ----------------
-- Codes follow the <domain>.<action>[_<scope>] convention from the blueprint.
insert into public.permissions (code, description, category) values
  -- identity / profile
  ('profile.read_own',           'Read own profile', 'identity'),
  ('profile.update_own',         'Update own profile', 'identity'),
  -- student
  ('student.verification.submit','Submit student verification', 'student'),
  ('student.verification.read_own','Read own student verification', 'student'),
  ('student.favourites.manage_own','Manage own favourites', 'student'),
  ('student.notifications.read_own','Read own notifications', 'student'),
  -- public marketplace (anon + authenticated)
  ('properties.read_public',     'Read published property listings', 'marketplace'),
  ('units.read_public',          'Read published unit listings', 'marketplace'),
  ('universities.read_public',   'Read university directory', 'marketplace'),
  ('locations.read_public',      'Read location directory', 'marketplace'),
  ('reviews.read_public',        'Read public reviews', 'marketplace'),
  ('pricing.read_public',        'Read public fee information', 'marketplace'),
  -- landlord
  ('landlord.properties.create', 'Create a property (as landlord)', 'landlord'),
  ('landlord.properties.read_own','Read own properties', 'landlord'),
  ('landlord.properties.update_own','Update own properties', 'landlord'),
  ('landlord.properties.submit_verification','Submit own property for verification', 'landlord'),
  ('landlord.units.create_own',  'Create units under own properties', 'landlord'),
  ('landlord.units.read_own',    'Read own units', 'landlord'),
  ('landlord.units.update_own',  'Update own units', 'landlord'),
  ('landlord.agents.invite',     'Invite an agent to a property', 'landlord'),
  ('landlord.agents.authorize',  'Approve an agent assignment', 'landlord'),
  ('landlord.agents.revoke',     'Revoke an agent assignment', 'landlord'),
  ('landlord.agents.read_assigned','Read agents assigned to own properties', 'landlord'),
  -- agent (all assignment-dependent — checked against property_agent_assignments)
  ('agent.assignments.read_own', 'Read own agent assignments', 'agent'),
  ('agent.properties.read_assigned','Read assigned properties', 'agent'),
  ('agent.properties.update_assigned','Update assigned property listings (within scope)', 'agent'),
  ('agent.units.read_assigned',  'Read units of assigned properties', 'agent'),
  ('agent.units.manage_assigned','Manage units of assigned properties (within scope)', 'agent'),
  -- verification officer
  ('verification.students.read', 'Read student verification submissions', 'verification'),
  ('verification.students.review','Review student verification', 'verification'),
  ('verification.students.approve','Approve student verification', 'verification'),
  ('verification.students.reject','Reject student verification', 'verification'),
  ('verification.landlords.approve','Approve landlord verification', 'verification'),
  ('verification.properties.approve','Approve property verification', 'verification'),
  ('verification.agents.approve','Approve agent verification', 'verification'),
  ('verification.documents.read','Read verification documents', 'verification'),
  -- support
  ('support.tickets.read',       'Read support tickets', 'support'),
  ('support.tickets.create',     'Create support tickets', 'support'),
  ('support.users.read_basic',   'Read basic user profiles (support scope)', 'support'),
  -- operations
  ('operations.properties.read_all','Read all properties (operations)', 'operations'),
  ('operations.properties.moderate','Moderate listings', 'operations'),
  ('operations.users.read_basic','Read basic user profiles (operations scope)', 'operations'),
  -- finance
  ('finance.transactions.read',  'Read financial transactions', 'finance'),
  ('finance.refunds.approve',    'Approve refunds', 'finance'),
  ('finance.payouts.approve',    'Approve payouts', 'finance'),
  ('finance.commissions.approve','Approve commissions', 'finance'),
  -- risk
  ('risk.users.flag',            'Flag users for fraud review', 'risk'),
  ('risk.bookings.investigate',  'Investigate bookings', 'risk'),
  -- super admin
  ('admin.users.read_all',       'Read all users', 'admin'),
  ('admin.users.manage',         'Manage user accounts', 'admin'),
  ('admin.roles.assign',         'Assign roles', 'admin'),
  ('admin.roles.revoke',         'Revoke roles', 'admin'),
  ('admin.platform.settings.manage','Manage platform settings', 'admin'),
  ('admin.finance.read_all',     'Read all financial records', 'admin'),
  ('admin.audit.read',           'Read audit logs', 'admin')
on conflict (code) do nothing;

-- Role-permission mappings --------------------------------------------------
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
