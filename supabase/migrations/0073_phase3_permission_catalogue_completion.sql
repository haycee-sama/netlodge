-- ===========================================================================
-- NetLodge — Migration 0073: Phase 3 — Permission catalogue completion
-- ===========================================================================
-- Addresses the ~45% permission catalogue gap identified in the RBAC
-- blueprint audit. Inserts ~91 missing permission codes across 10 role
-- sets and maps them to the appropriate roles.
--
-- CRITICAL BUG FIX: student.reviews.update_own is used by the route
-- handler at src/app/api/v1/student/reviews/[id]/route.ts:27 but was
-- never inserted into public.permissions. has_permission() always
-- returned false for this code, so the review edit endpoint always
-- 403'd. This migration inserts it + maps it to the student role.
--
-- All inserts are idempotent (ON CONFLICT DO NOTHING). Existing
-- permissions and role_permissions rows are preserved.
-- TEST-only. No production resources touched.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Insert all missing permission codes
-- ---------------------------------------------------------------------------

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

-- ---------------------------------------------------------------------------
-- 2. Map permissions to roles
-- ---------------------------------------------------------------------------
-- Each mapping is idempotent (ON CONFLICT DO NOTHING on role_permissions
-- composite PK). Mappings follow the blueprint's per-role permission lists
-- (sections 3-12). Super_admin inherits ALL admin.* permissions. Root_admin
-- inherits everything super_admin has.
-- ---------------------------------------------------------------------------

-- Student permissions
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

-- Landlord permissions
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

-- Agent permissions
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

-- Support Admin permissions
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

-- Operations Admin permissions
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

-- Verification Officer permissions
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

-- Finance Admin permissions
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'finance_admin'
  and p.code in (
    'finance.dashboard.read',
    'finance.transactions.reconcile',
    'finance.refunds.read', 'finance.refunds.review', 'finance.refunds.initiate',
    'finance.payouts.read', 'finance.payouts.prepare',
    'finance.commissions.read', 'finance.commissions.review',
    'finance.reports.read', 'finance.reports.export',
    'finance.settings.manage_authorized'
  )
on conflict do nothing;

-- Risk/Fraud Admin permissions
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

-- Super Admin permissions (inherits all admin.* + all domain read/review)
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

-- Root Admin inherits everything super_admin has (break-glass)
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

-- Done.
