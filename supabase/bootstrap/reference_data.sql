-- ============================================================================
-- NetLodge — Optional Reference-Data Bootstrap (NOT run during fresh install)
-- ============================================================================
-- This script provisions the application reference catalogues:
--   - roles (student, landlord, agent, support_admin, operations_admin,
--     verification_officer, finance_admin, risk_admin, super_admin, root_admin,
--     service_worker)
--   - permissions (the full permission catalogue across all domains)
--   - role_permissions (which permissions each role holds)
--   - financial_accounts (the chart of accounts: 1000-9000)
--   - retention_policies (data-retention framework catalogue)
--   - platform_config_definitions + platform_config_versions
--   - notification_templates
--
-- WHEN TO RUN:
--   This script is OPTIONAL and is NOT executed during the zero-seed fresh
--   database installation. It should be run ONCE after the fresh install, by
--   an operator, when the application is ready to go live and needs its
--   reference catalogues populated. It is idempotent (ON CONFLICT DO NOTHING).
--
-- WHEN NOT TO RUN:
--   - During the fresh-install certification (zero-seed requirement).
--   - On existing TEST/PROD environments (they already have this data from
--     the original migration seed statements, which were removed in Phase 10).
--
-- SOURCE: These INSERTs were extracted from the original committed migration
-- files (0010, 0028, 0031, 0036, 0050, 0052, 0054, 0057, 0059, 0060, 0071,
-- 0073, 0075, 0076, 0104, 0105, 0106) during Phase 10 Workstream C.
-- ============================================================================

BEGIN;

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

insert into public.permissions (code, description, category)
values
  ('admin.roles.assign_root',
   'Assign the root_admin break-glass role. Held only by root_admin.',
   'admin'),
  ('admin.roles.revoke_root',
   'Revoke the root_admin break-glass role. Held only by root_admin.',
   'admin')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'root_admin'
  and p.code in ('admin.roles.assign_root', 'admin.roles.revoke_root')
on conflict do nothing;

insert into public.permissions (code, description, category)
values
  ('student.bookings.create',  'Create a booking as a student', 'student'),
  ('student.bookings.read_own', 'Read own bookings', 'student'),
  ('student.bookings.cancel_own', 'Cancel own unpaid bookings', 'student'),
  ('landlord.bookings.read_managed', 'Read bookings for managed properties', 'landlord'),
  ('landlord.bookings.checkin', 'Check in a booking', 'landlord'),
  ('landlord.bookings.checkout', 'Check out a booking', 'landlord'),
  ('agent.bookings.read_assigned', 'Read bookings for assigned properties', 'agent')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where
  (r.name = 'student' and p.code in (
     'student.bookings.create',
     'student.bookings.read_own',
     'student.bookings.cancel_own'))
  or (r.name = 'landlord' and p.code in (
     'landlord.bookings.read_managed',
     'landlord.bookings.checkin',
     'landlord.bookings.checkout'))
  or (r.name = 'agent' and p.code in (
     'agent.bookings.read_assigned'))
on conflict do nothing;

insert into public.financial_accounts (code, name, type, description) values
  ('1000', 'Payment Clearing',        'asset',     'Money received from students, pre-allocation'),
  ('2000', 'NetLodge Service Fee',    'revenue',   '5.5% service fee revenue'),
  ('2100', 'NetLodge Finding Fee',    'revenue',   '10% finding fee when no eligible referrer'),
  ('3000', 'Landlord Payable',        'liability', 'Rent owed to landlord'),
  ('3100', 'Legal Fee Payable',       'liability', 'Legal fee owed to landlord'),
  ('3200', 'Caution Fee Liability',   'liability', 'Caution fee held as liability (return conditions apply)'),
  ('4000', 'Referrer Payable',        'liability', 'Finding fee attributed to eligible referrer'),
  ('5000', 'Payout Clearing',         'asset',     'Approved payouts awaiting execution'),
  ('6000', 'Refund Liability',        'liability', 'Potential refund obligations'),
  ('9000', 'Adjustment Account',      'equity',    'Reconciliation adjustments')
on conflict (code) do nothing;

insert into public.permissions (code, description, category)
values
  ('landlord.finance.read_own',        'Read own financial overview and ledger', 'landlord'),
  ('landlord.finance.payout.request',  'Request a payout of available balance', 'landlord'),
  ('referrer.finance.read_own',        'Read own attributed earnings and ledger', 'identity'),
  ('referrer.finance.payout.request',  'Request a payout of available referrer earnings', 'identity'),
  ('finance.ledger.read',              'Read the full financial ledger', 'finance'),
  ('finance.reconciliation.read',      'Read financial reconciliation reports', 'finance'),
  ('finance.payout.review',            'Deprecated; use finance.payouts.read and finance.payouts.approve', 'finance')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where
  (r.name = 'landlord' and p.code in ('landlord.finance.read_own', 'landlord.finance.payout.request'))
  or (r.name = 'finance_admin' and p.code in ('finance.ledger.read', 'finance.reconciliation.read', 'admin.finance.read_all', 'finance.transactions.read'))
  or (r.name = 'super_admin' and p.code in ('finance.ledger.read', 'finance.reconciliation.read', 'admin.finance.read_all'))
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name in ('student', 'landlord', 'agent')
  and p.code in ('referrer.finance.read_own', 'referrer.finance.payout.request')
on conflict do nothing;

insert into public.permissions (code, description, category)
values
  ('student.messaging.send',       'Send messages in authorized conversations', 'student'),
  ('student.messaging.read',       'Read own conversations', 'student'),
  ('landlord.messaging.send',      'Send messages for owned properties', 'landlord'),
  ('landlord.messaging.read',      'Read conversations for owned properties', 'landlord'),
  ('agent.messaging.send',         'Send messages for assigned properties', 'agent'),
  ('agent.messaging.read',         'Read conversations for assigned properties', 'agent'),
  ('student.reviews.submit',       'Submit reviews for completed bookings', 'student'),
  ('student.reviews.read',         'Read published reviews', 'student'),
  ('landlord.reviews.respond',     'Respond to reviews on owned properties', 'landlord'),
  ('admin.reviews.moderate',       'Moderate reviews', 'admin')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where
  (r.name = 'student' and p.code in ('student.messaging.send', 'student.messaging.read', 'student.reviews.submit', 'student.reviews.read'))
  or (r.name = 'landlord' and p.code in ('landlord.messaging.send', 'landlord.messaging.read', 'landlord.reviews.respond'))
  or (r.name = 'agent' and p.code in ('agent.messaging.send', 'agent.messaging.read'))
  or (r.name = 'super_admin' and p.code in ('admin.reviews.moderate'))
  or (r.name = 'operations_admin' and p.code in ('admin.reviews.moderate'))
on conflict do nothing;

insert into public.permissions (code, description, category)
values ('student.reviews.report', 'Report a published review for moderation', 'student')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'student' and p.code = 'student.reviews.report'
on conflict do nothing;

insert into public.permissions (code, description, category)
values
  ('support.tickets.assign',         'Assign/reassign support tickets', 'support'),
  ('support.tickets.escalate',       'Escalate support tickets', 'support'),
  ('support.tickets.resolve',        'Resolve support tickets', 'support'),
  ('support.tickets.close',          'Close support tickets', 'support'),
  ('support.tickets.internal_notes', 'Add internal staff-only notes', 'support'),
  ('support.tickets.manage_all',     'Supervisor: access all queues, workload, metrics', 'support')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where
  (
    (r.name = 'support_admin' and p.code in (
      'support.tickets.assign', 'support.tickets.escalate',
      'support.tickets.resolve', 'support.tickets.close',
      'support.tickets.internal_notes', 'support.tickets.manage_all'
    ))
    or (r.name = 'super_admin' and p.code in (
      'support.tickets.assign', 'support.tickets.escalate',
      'support.tickets.resolve', 'support.tickets.close',
      'support.tickets.internal_notes', 'support.tickets.manage_all'
    ))
  )
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where
  r.name in ('student', 'landlord', 'agent')
  and p.code = 'support.tickets.create'
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where
  r.name in ('student', 'landlord', 'agent')
  and p.code = 'support.tickets.read'
on conflict do nothing;

insert into public.permissions (code, description, category)
values
  ('risk.flags.read',         'Read risk flags', 'risk'),
  ('risk.flags.investigate',  'Investigate risk flags and change status', 'risk'),
  ('risk.flags.notes.create', 'Add investigation notes to risk flags', 'risk'),
  ('risk.flags.resolve',      'Resolve or dismiss risk flags', 'risk'),
  ('risk.flags.manage_all',   'Supervisor: all risk queues, metrics, escalation', 'risk')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where
  (
    (r.name = 'risk_admin' and p.code in (
      'risk.flags.read', 'risk.flags.investigate', 'risk.flags.notes.create', 'risk.flags.resolve'
    ))
    or (r.name in ('super_admin', 'root_admin') and p.code in (
      'risk.flags.read', 'risk.flags.investigate', 'risk.flags.notes.create', 'risk.flags.resolve', 'risk.flags.manage_all'
    ))
    or (r.name = 'finance_admin' and p.code in (
      'risk.flags.read', 'risk.flags.investigate'
    ))
  )
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'support_supervisor'
  and p.code = 'risk.flags.notes.create'
on conflict do nothing;

insert into public.platform_config_definitions (key, category, value_type, description, default_value, validation_rules, requires_approval, requires_effective_date, unit, can_edit_in_production)
values
  -- Financial settings
  ('finance.service_fee_rate', 'financial', 'number',
   'Student service fee rate as a fraction of rent (0.055 = 5.5%)',
   '0.055'::jsonb,
   '{"min": 0, "max": 0.20, "unit": "fraction"}'::jsonb,
   true, true, 'fraction', true),
  ('finance.finding_fee_rate', 'financial', 'number',
   'Finding fee rate as a fraction of rent (0.10 = 10%)',
   '0.10'::jsonb,
   '{"min": 0, "max": 0.25, "unit": "fraction"}'::jsonb,
   true, true, 'fraction', true),
  -- Booking settings
  ('booking.hold_duration_minutes', 'booking', 'integer',
   'How long a booking hold lasts before expiring (in minutes)',
   '30'::jsonb,
   '{"min": 5, "max": 1440, "unit": "minutes"}'::jsonb,
   false, false, 'minutes', true),
  ('booking.expiry_hours', 'booking', 'integer',
   'How long a pending booking remains valid before expiring (in hours)',
   '24'::jsonb,
   '{"min": 1, "max": 168, "unit": "hours"}'::jsonb,
   false, false, 'hours', true),
  -- Platform settings
  ('platform.name', 'platform', 'string',
   'Public platform name displayed across the application',
   '"NetLodge"'::jsonb,
   '{"max_length": 100}'::jsonb,
   false, false, null, true),
  ('platform.support_email', 'platform', 'string',
   'Public support contact email',
   '"support@netlodge.ng"'::jsonb,
   '{"max_length": 200, "pattern": "^[^@]+@[^@]+\\.[^@]+$"}'::jsonb,
   false, false, null, true),
  -- Operational settings
  ('operational.sla_first_response_hours', 'operational', 'integer',
   'Target first response time for support tickets (in hours)',
   '4'::jsonb,
   '{"min": 1, "max": 72, "unit": "hours"}'::jsonb,
   false, false, 'hours', true),
  ('operational.sla_resolution_hours', 'operational', 'integer',
   'Target resolution time for support tickets (in hours)',
   '48'::jsonb,
   '{"min": 4, "max": 720, "unit": "hours"}'::jsonb,
   false, false, 'hours', true),
  -- Feature flags
  ('feature.messaging_enabled', 'feature_flag', 'boolean',
   'Whether the messaging feature is available to users',
   'true'::jsonb,
   '{}'::jsonb,
   true, false, null, true),
  ('feature.reviews_enabled', 'feature_flag', 'boolean',
   'Whether the reviews feature is available to users',
   'true'::jsonb,
   '{}'::jsonb,
   true, false, null, true),
  ('feature.payouts_enabled', 'feature_flag', 'boolean',
   'Whether payout execution is enabled. When false, payouts can be requested and approved but not executed.',
   'false'::jsonb,
   '{}'::jsonb,
   true, false, null, true)
on conflict (key) do nothing;

-- platform_config_versions requires a creator profile (created_by FK -> profiles).
-- On a fresh zero-seed database, no profiles exist yet. This INSERT is
-- CONDITIONAL: it only provisions versions if a super_admin profile already
-- exists. On a fresh install, versions are created in Operation B step 4
-- (after the first administrator is provisioned). This keeps the bootstrap
-- safe to run on a zero-seed database without violating the FK constraint.
insert into public.platform_config_versions (config_key, version_number, value, status, effective_from, change_reason, created_by, approved_by, approved_at)
select
  d.key, 1, d.default_value, 'active', now(), 'Initial configuration',
  (select p.id from public.profiles p
   join public.user_roles ur on ur.user_id = p.id
   join public.roles r on r.id = ur.role_id
   where r.name = 'super_admin' limit 1),
  (select p.id from public.profiles p
   join public.user_roles ur on ur.user_id = p.id
   join public.roles r on r.id = ur.role_id
   where r.name = 'super_admin' limit 1),
  now()
from public.platform_config_definitions d
where exists (
  select 1 from public.profiles p
  join public.user_roles ur on ur.user_id = p.id
  join public.roles r on r.id = ur.role_id
  where r.name = 'super_admin'
)
on conflict (config_key, version_number) do nothing;

insert into public.roles (name, display_name, description, is_administrative, is_assignable_via_api)
select 'support_supervisor', 'Support Supervisor', 'Senior support staff with supervisor access', true, true
where not exists (select 1 from public.roles where name = 'support_supervisor');

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'support_supervisor'
  and p.code in (
    'support.tickets.create', 'support.tickets.read',
    'support.tickets.assign', 'support.tickets.escalate',
    'support.tickets.resolve', 'support.tickets.close',
    'support.tickets.internal_notes', 'support.tickets.manage_all',
    'support.users.read_basic',
    'risk.flags.read', 'risk.flags.investigate', 'risk.flags.resolve', 'risk.flags.manage_all'
  )
on conflict do nothing;

insert into public.permissions (code, description, category)
values (
  'admin.properties.manage_all',
  'Manage all properties (cross-owner administrative access)',
  'admin'
)
on conflict (code) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name in ('super_admin', 'root_admin')
  and p.code = 'admin.properties.manage_all'
on conflict (role_id, permission_id) do nothing;

insert into public.permissions (code, description, category)
values
  -- Student (7 codes — includes the critical student.reviews.update_own fix)
  ('student.payments.create',          'Initiate payment for own booking',                 'student'),
  ('student.payments.read_own',        'Read own payment history',                         'student'),
  ('student.refunds.request_own',      'Request refund for own booking',                   'student'),
  ('student.referrals.read_own',       'Read own referral attribution and history',        'student'),
  ('student.referrals.share',          'Share own referral link',                          'student'),
  ('student.verification.resubmit',    'Resubmit rejected verification documents',         'student'),
  ('student.reviews.update_own',       'Edit own review within the allowed editing window','student'),

  -- Landlord (11 codes)
  ('landlord.verification.submit',     'Submit landlord verification documents',           'landlord'),
  ('landlord.verification.read_own',   'Read own landlord verification status',            'landlord'),
  ('landlord.properties.archive_own',  'Archive own properties',                           'landlord'),
  ('landlord.units.manage_availability','Manage unit availability status',                 'landlord'),
  ('landlord.pricing.manage_own',      'Set rent, caution fee, legal fee on own properties','landlord'),
  ('landlord.bookings.manage_own',     'Manage bookings on own properties',                'landlord'),
  ('landlord.occupancy.manage_own',    'Manage occupancy and check-in/out on own properties','landlord'),
  ('landlord.payouts.read_own',        'Read own payout history',                          'landlord'),
  ('landlord.reviews.read_own',        'Read reviews on own properties',                   'landlord'),
  ('landlord.notifications.read_own',  'Read own notifications',                           'landlord'),
  ('landlord.support.create',          'Create own support tickets',                       'landlord'),

  -- Agent (11 codes)
  ('agent.verification.submit',        'Submit agent verification documents',              'agent'),
  ('agent.verification.read_own',      'Read own agent verification status',               'agent'),
  ('agent.properties.submit',          'Submit property for landlord approval',            'agent'),
  ('agent.bookings.coordinate_assigned','Coordinate bookings on assigned properties',      'agent'),
  ('agent.students.read_relevant',     'Read relevant student information for assigned properties','agent'),
  ('agent.referrals.read_own',         'Read own referral attribution and history',        'agent'),
  ('agent.referrals.share',            'Share own referral link',                          'agent'),
  ('agent.commissions.read_own',       'Read own commission records',                      'agent'),
  ('agent.payouts.read_own',           'Read own payout history',                          'agent'),
  ('agent.notifications.read_own',     'Read own notifications',                           'agent'),
  ('agent.support.create',             'Create own support tickets',                       'agent'),

  -- Support Admin (8 codes)
  ('support.tickets.update',           'Update support ticket details',                    'support'),
  ('support.users.search',             'Search users by permitted identifiers',            'support'),
  ('support.users.read_status',        'Read user account and verification status',        'support'),
  ('support.bookings.read_relevant',   'Read booking details relevant to support cases',   'support'),
  ('support.payments.read_status',     'Read payment status for support cases',            'support'),
  ('support.refunds.read_status',      'Read refund status for support cases',             'support'),
  ('support.messages.create',          'Send support messages to users',                   'support'),
  ('support.notifications.send_approved','Send approved system notifications',             'support'),

  -- Operations Admin (9 codes)
  ('operations.properties.suspend',    'Suspend properties under approved procedures',     'operations'),
  ('operations.units.read_all',        'Read all units across properties',                 'operations'),
  ('operations.users.flag',            'Flag suspicious accounts',                         'operations'),
  ('operations.users.suspend_authorized','Suspend accounts within delegated authority',    'operations'),
  ('operations.bookings.read_all',     'Read all bookings',                                'operations'),
  ('operations.bookings.investigate',  'Investigate booking failures and anomalies',       'operations'),
  ('operations.reports.read',          'Read operational reports',                         'operations'),
  ('operations.analytics.read',        'Read marketplace analytics',                       'operations'),
  ('operations.support.escalate',      'Escalate support cases to operations',             'operations'),

  -- Verification Officer (11 codes)
  ('verification.landlords.read',      'Read landlord verification queue',                 'verification'),
  ('verification.landlords.review',    'Review landlord verification submissions',         'verification'),
  ('verification.landlords.reject',    'Reject landlord verification',                     'verification'),
  ('verification.agents.read',         'Read agent verification queue',                    'verification'),
  ('verification.agents.review',       'Review agent verification submissions',            'verification'),
  ('verification.agents.reject',       'Reject agent verification',                        'verification'),
  ('verification.properties.read',     'Read property verification queue',                 'verification'),
  ('verification.properties.review',   'Review property verification submissions',         'verification'),
  ('verification.properties.reject',   'Reject property verification',                     'verification'),
  ('verification.documents.request',   'Request additional verification documents',        'verification'),
  ('verification.decisions.audit',     'Audit verification decision history',              'verification'),

  -- Finance Admin (12 codes)
  ('finance.dashboard.read',           'Read finance dashboard overview',                  'finance'),
  ('finance.transactions.reconcile',   'Reconcile payment transactions with provider',     'finance'),
  ('finance.refunds.read',             'Read refund requests queue',                       'finance'),
  ('finance.refunds.review',           'Review refund eligibility',                        'finance'),
  ('finance.refunds.initiate',         'Initiate authorized refund processing',            'finance'),
  ('finance.payouts.read',             'Read payout requests queue',                       'finance'),
  ('finance.payouts.prepare',          'Prepare payout batches',                           'finance'),
  ('finance.commissions.read',         'Read commission records',                          'finance'),
  ('finance.commissions.review',       'Review commission calculations',                   'finance'),
  ('finance.reports.read',             'Read financial reports',                           'finance'),
  ('finance.reports.export',           'Export financial reports (CSV/PDF)',               'finance'),
  ('finance.settings.manage_authorized','Manage authorized operational financial settings', 'finance'),

  -- Risk/Fraud Admin (10 codes)
  ('risk.users.read_flagged',          'Read flagged users list',                          'risk'),
  ('risk.users.restrict_authorized',   'Recommend account restrictions',                   'risk'),
  ('risk.payments.investigate',        'Investigate suspicious payments',                  'risk'),
  ('risk.referrals.investigate',       'Investigate suspicious referral activity',         'risk'),
  ('risk.properties.investigate',      'Investigate property ownership disputes',           'risk'),
  ('risk.bank_changes.review',         'Review suspicious bank account changes',           'risk'),
  ('risk.cases.create',                'Create fraud investigation cases',                 'risk'),
  ('risk.cases.update',                'Update fraud investigation cases',                 'risk'),
  ('risk.cases.escalate',              'Escalate fraud cases to higher authority',         'risk'),
  ('risk.reports.read',                'Read fraud reports and analytics',                 'risk'),

  -- Super Admin (12 codes — admin.properties.manage_all was added in Phase 1)
  ('admin.permissions.manage',         'Manage permission definitions and catalogue',       'admin'),
  ('admin.units.manage_all',           'Manage all units across all properties',           'admin'),
  ('admin.platform.features.manage',   'Manage platform feature flags',                    'admin'),
  ('admin.platform.policies.manage',   'Manage platform policies (booking, cancellation, refund)','admin'),
  ('admin.finance.configuration.manage','Manage platform-wide fee configuration',          'admin'),
  ('admin.finance.operations.authorize','Authorize sensitive financial operations',        'admin'),
  ('admin.reports.read_all',           'Read all platform reports',                        'admin'),
  ('admin.analytics.read_all',         'Read all platform analytics',                      'admin'),
  ('admin.system.logs.read',           'Read system logs',                                 'admin'),
  ('admin.system.health.read',         'Read system health metrics',                       'admin'),
  ('admin.system.configuration.manage','Manage system-level configuration',                'admin'),
  ('admin.administrators.manage',      'Manage administrative accounts and invitations',   'admin'),

  -- Public/marketplace (1 code)
  ('faqs.read_public',                 'Read public FAQs',                                 'marketplace')
on conflict (code) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'student'
  and p.code in (
    'student.payments.create', 'student.payments.read_own',
    'student.refunds.request_own',
    'student.referrals.read_own', 'student.referrals.share',
    'student.verification.resubmit',
    'student.reviews.update_own',
    'faqs.read_public'
  )
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'landlord'
  and p.code in (
    'landlord.verification.submit', 'landlord.verification.read_own',
    'landlord.properties.archive_own',
    'landlord.units.manage_availability',
    'landlord.pricing.manage_own',
    'landlord.bookings.manage_own',
    'landlord.occupancy.manage_own',
    'landlord.payouts.read_own',
    'landlord.reviews.read_own',
    'landlord.notifications.read_own',
    'landlord.support.create',
    'faqs.read_public'
  )
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'agent'
  and p.code in (
    'agent.verification.submit', 'agent.verification.read_own',
    'agent.properties.submit',
    'agent.bookings.coordinate_assigned',
    'agent.students.read_relevant',
    'agent.referrals.read_own', 'agent.referrals.share',
    'agent.commissions.read_own',
    'agent.payouts.read_own',
    'agent.notifications.read_own',
    'agent.support.create',
    'faqs.read_public'
  )
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'support_admin'
  and p.code in (
    'support.tickets.update',
    'support.users.search', 'support.users.read_status',
    'support.bookings.read_relevant',
    'support.payments.read_status',
    'support.refunds.read_status',
    'support.messages.create',
    'support.notifications.send_approved'
  )
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'operations_admin'
  and p.code in (
    'operations.properties.suspend',
    'operations.units.read_all',
    'operations.users.flag', 'operations.users.suspend_authorized',
    'operations.bookings.read_all', 'operations.bookings.investigate',
    'operations.reports.read', 'operations.analytics.read',
    'operations.support.escalate'
  )
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'verification_officer'
  and p.code in (
    'verification.landlords.read', 'verification.landlords.review', 'verification.landlords.reject',
    'verification.agents.read', 'verification.agents.review', 'verification.agents.reject',
    'verification.properties.read', 'verification.properties.review', 'verification.properties.reject',
    'verification.documents.request',
    'verification.decisions.audit'
  )
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'finance_admin'
  and p.code in (
    'finance.dashboard.read',
    'finance.transactions.reconcile',
    'finance.refunds.read', 'finance.refunds.review', 'finance.refunds.initiate',
    'finance.payouts.read',

    'finance.payouts.prepare',
    'finance.commissions.read', 'finance.commissions.review',
    'finance.reports.read', 'finance.reports.export',
    'finance.settings.manage_authorized'
  )
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'risk_admin'
  and p.code in (
    'risk.users.read_flagged', 'risk.users.restrict_authorized',
    'risk.payments.investigate',
    'risk.referrals.investigate',
    'risk.properties.investigate',
    'risk.bank_changes.review',
    'risk.cases.create', 'risk.cases.update', 'risk.cases.escalate',
    'risk.reports.read'
  )
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'super_admin'
  and p.code in (
    -- admin.* permissions
    'admin.permissions.manage',
    'admin.units.manage_all',
    'admin.platform.features.manage', 'admin.platform.policies.manage',
    'admin.finance.configuration.manage', 'admin.finance.operations.authorize',
    'admin.reports.read_all', 'admin.analytics.read_all',
    'admin.system.logs.read', 'admin.system.health.read', 'admin.system.configuration.manage',
    'admin.administrators.manage',
    -- super_admin also gets all operations.* permissions
    'operations.properties.suspend',
    'operations.units.read_all',
    'operations.users.flag', 'operations.users.suspend_authorized',
    'operations.bookings.read_all', 'operations.bookings.investigate',
    'operations.reports.read', 'operations.analytics.read',
    'operations.support.escalate',
    -- super_admin also gets finance read/review permissions
    'finance.dashboard.read',
    'finance.refunds.read', 'finance.refunds.review',
    'finance.payouts.read',
    'finance.payouts.approve',
    'finance.commissions.read', 'finance.commissions.review',
    'finance.reports.read', 'finance.reports.export',
    -- super_admin also gets risk investigation permissions
    'risk.users.read_flagged',
    'risk.payments.investigate', 'risk.referrals.investigate', 'risk.properties.investigate',
    'risk.bank_changes.review',
    'risk.reports.read',
    -- super_admin also gets verification read/audit permissions
    'verification.landlords.read', 'verification.agents.read', 'verification.properties.read',
    'verification.decisions.audit'
  )
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'root_admin'
  and p.code in (
    'admin.permissions.manage',
    'admin.units.manage_all',
    'admin.platform.features.manage', 'admin.platform.policies.manage',
    'admin.finance.configuration.manage', 'admin.finance.operations.authorize',
    'admin.reports.read_all', 'admin.analytics.read_all',
    'admin.system.logs.read', 'admin.system.health.read', 'admin.system.configuration.manage',
    'admin.administrators.manage',
    'operations.properties.suspend',
    'operations.units.read_all',
    'operations.users.flag', 'operations.users.suspend_authorized',
    'operations.bookings.read_all', 'operations.bookings.investigate',
    'operations.reports.read', 'operations.analytics.read',
    'operations.support.escalate',
    'finance.dashboard.read',
    'finance.refunds.read', 'finance.refunds.review',
    'finance.payouts.read',
    'finance.payouts.approve',
    'finance.commissions.read', 'finance.commissions.review',
    'finance.reports.read', 'finance.reports.export',
    'risk.users.read_flagged',
    'risk.payments.investigate', 'risk.referrals.investigate', 'risk.properties.investigate',
    'risk.bank_changes.review',
    'risk.reports.read',
    'verification.landlords.read', 'verification.agents.read', 'verification.properties.read',
    'verification.decisions.audit'
  )
on conflict do nothing;

insert into public.roles (name, display_name, description, is_administrative, is_assignable_via_api)
select
  'service_worker',
  'Service Worker',
  'Background system process for cron jobs and workers. Not a human user. Has narrowly scoped per-worker privileges.',
  false,
  false
where not exists (select 1 from public.roles where name = 'service_worker');

insert into public.permissions (code, description, category)
values
  ('worker.notifications.process',
   'Process notification outbox events (claim, deliver, retry)',
   'worker'),
  ('worker.reconciliation.run',
   'Run daily financial reconciliation scan',
   'worker'),
  ('worker.retention.process',
   'Process data retention cleanup',
   'worker'),
  ('worker.risk.scan',
   'Auto-detect risk indicators',
   'worker'),
  ('worker.saved_searches.process',
   'Check new properties matching saved searches',
   'worker'),
  ('worker.security.drift_scan',
   'Detect security configuration drift',
   'worker'),
  ('worker.deletions.process',
   'Process pending account deletion requests',
   'worker'),
  ('worker.commissions.process',
   'Process pending agent commission payouts',
   'worker'),
  ('worker.config.activate',
   'Auto-activate scheduled config versions',
   'worker')
on conflict (code) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'service_worker'
  and p.code like 'worker.%'
on conflict do nothing;

insert into public.notification_templates (code, channel, subject, body_template) values
  -- Account & security
  ('account.welcome', 'email', 'Welcome to NetLodge', 'Hello {{first_name}},\n\nWelcome to NetLodge! Your account has been created. Click here to complete your profile: {{verify_url}}'),
  ('account.welcome', 'in_app', 'Welcome!', 'Welcome to NetLodge! Complete your profile to get started.'),
  ('account.email_verified', 'email', 'Email verified', 'Your email address has been verified. You can now access all NetLodge features.'),
  ('account.security_alert', 'email', 'Security alert', 'A new login was detected on your account. If this was not you, please secure your account immediately. Details: {{login_details}}'),

  -- Verification
  ('verification.submitted', 'in_app', 'Verification submitted', 'Your verification documents have been submitted and are under review.'),
  ('verification.approved', 'email', 'Verification approved', 'Hello {{first_name}},\n\nYour verification has been approved. You can now access all platform features.'),
  ('verification.approved', 'in_app', 'Verification approved', 'Your verification has been approved.'),
  ('verification.rejected', 'email', 'Verification requires attention', 'Your verification was not approved. Reason: {{reason}}. Please resubmit with the correct documents.'),
  ('verification.rejected', 'in_app', 'Verification needs attention', 'Your verification was not approved. Please review and resubmit.'),

  -- Booking & payment
  ('booking.created', 'email', 'Booking created', 'Your booking for {{property_name}} has been created. Reference: {{booking_reference}}. Complete payment to confirm your reservation.'),
  ('booking.created', 'in_app', 'Booking created', 'Booking {{booking_reference}} created for {{property_name}}.'),
  ('payment.confirmed', 'email', 'Payment confirmed', 'Your payment of {{amount}} for booking {{booking_reference}} has been confirmed. Your booking is now confirmed.'),
  ('payment.confirmed', 'in_app', 'Payment confirmed', 'Payment confirmed for booking {{booking_reference}}.'),
  ('payment.failed', 'email', 'Payment failed', 'Your payment of {{amount}} for booking {{booking_reference}} failed. Reason: {{reason}}. Please retry.'),
  ('payment.failed', 'in_app', 'Payment failed', 'Payment failed for booking {{booking_reference}}.'),
  ('booking.cancelled', 'email', 'Booking cancelled', 'Your booking {{booking_reference}} has been cancelled. If eligible, a refund will be processed.'),
  ('booking.checked_in', 'in_app', 'Checked in', 'Your booking {{booking_reference}} has been checked in. Enjoy your stay!'),
  ('booking.checked_out', 'in_app', 'Checked out', 'Your booking {{booking_reference}} has been checked out. Please leave a review.'),

  -- Messaging
  ('message.received', 'in_app', 'New message', 'You have a new message from {{sender_name}}: {{message_preview}}'),

  -- Reviews
  ('review.eligible', 'in_app', 'Review your stay', 'You can now review {{property_name}}. Share your experience!'),

  -- Support
  ('support.ticket_updated', 'in_app', 'Support ticket updated', 'Your support ticket {{ticket_reference}} has been updated: {{status}}')
on conflict (code, channel) do nothing;

INSERT INTO public.permissions (code, description, category)
SELECT 'admin.security.read', 'Read security_events investigation feed', 'security'
WHERE NOT EXISTS (
  SELECT 1 FROM public.permissions WHERE code = 'admin.security.read'
);

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r, public.permissions p
WHERE p.code = 'admin.security.read'
  AND r.name IN ('risk_admin','operations_admin','super_admin','root_admin','support_supervisor')
  AND NOT EXISTS (
    SELECT 1 FROM public.role_permissions rp
    WHERE rp.role_id = r.id AND rp.permission_id = p.id
  );

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r, public.permissions p
WHERE p.code = 'admin.audit.read'
  AND r.name = 'service_worker'
  AND NOT EXISTS (
    SELECT 1 FROM public.role_permissions rp
    WHERE rp.role_id = r.id AND rp.permission_id = p.id
  );

INSERT INTO public.permissions (code, description, category)
SELECT 'admin.compliance.read', 'Read retention policies and run history', 'compliance'
WHERE NOT EXISTS (SELECT 1 FROM public.permissions WHERE code='admin.compliance.read');

INSERT INTO public.permissions (code, description, category)
SELECT 'admin.compliance.manage', 'Create/approve retention policies and trigger dry-runs', 'compliance'
WHERE NOT EXISTS (SELECT 1 FROM public.permissions WHERE code='admin.compliance.manage');

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r, public.permissions p
WHERE p.code = 'admin.compliance.read'
  AND r.name IN ('risk_admin','operations_admin','super_admin','root_admin','support_supervisor')
  AND NOT EXISTS (SELECT 1 FROM public.role_permissions rp
                  WHERE rp.role_id=r.id AND rp.permission_id=p.id);

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r, public.permissions p
WHERE p.code = 'admin.compliance.manage'
  AND r.name IN ('operations_admin','super_admin','root_admin')
  AND NOT EXISTS (SELECT 1 FROM public.role_permissions rp
                  WHERE rp.role_id=r.id AND rp.permission_id=p.id);

INSERT INTO public.retention_policies (data_category, target_table, action, description)
SELECT 'kyc_records', 'public.verification_cases', 'archive',
       'KYC verification cases — retention period pending legal approval'
WHERE NOT EXISTS (SELECT 1 FROM public.retention_policies WHERE data_category='kyc_records');

INSERT INTO public.retention_policies (data_category, target_table, action, description)
SELECT 'kyc_documents', 'public.verification_documents', 'archive',
       'KYC evidence documents — retention period pending legal approval'
WHERE NOT EXISTS (SELECT 1 FROM public.retention_policies WHERE data_category='kyc_documents');

INSERT INTO public.retention_policies (data_category, target_table, action, description)
SELECT 'audit_logs', 'public.audit_logs', 'archive',
       'Administrative audit trail — retention period pending legal approval'
WHERE NOT EXISTS (SELECT 1 FROM public.retention_policies WHERE data_category='audit_logs');

INSERT INTO public.retention_policies (data_category, target_table, action, description)
SELECT 'security_events', 'public.security_events', 'archive',
       'Security event investigation feed — retention period pending legal approval'
WHERE NOT EXISTS (SELECT 1 FROM public.retention_policies WHERE data_category='security_events');

INSERT INTO public.retention_policies (data_category, target_table, action, description)
SELECT 'payment_attempts', 'public.payment_attempts', 'archive',
       'Payment attempt history — retention period pending finance approval'
WHERE NOT EXISTS (SELECT 1 FROM public.retention_policies WHERE data_category='payment_attempts');

INSERT INTO public.retention_policies (data_category, target_table, action, description)
SELECT 'financial_ledger', 'public.financial_ledger_entries', 'archive',
       'Financial ledger entries — retention period pending finance approval (long-term)'
WHERE NOT EXISTS (SELECT 1 FROM public.retention_policies WHERE data_category='financial_ledger');

INSERT INTO public.retention_policies (data_category, target_table, action, description)
SELECT 'booking_history', 'public.bookings', 'archive',
       'Booking history — retention period pending operations approval'
WHERE NOT EXISTS (SELECT 1 FROM public.retention_policies WHERE data_category='booking_history');

INSERT INTO public.retention_policies (data_category, target_table, action, description)
SELECT 'property_ownership_transfers', 'public.property_ownership_transfers', 'archive',
       'Ownership transfer history — permanent retention recommended (no deletion)'
WHERE NOT EXISTS (SELECT 1 FROM public.retention_policies WHERE data_category='property_ownership_transfers');

COMMIT;
