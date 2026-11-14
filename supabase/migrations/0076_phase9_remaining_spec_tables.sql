-- ===========================================================================
-- NetLodge — Migration 0076: Phase 9 — Remaining spec tables with business
-- value (payment_methods, bank_accounts, notification_templates)
-- ===========================================================================
-- Addresses the "Not implemented at all" tables from the RBAC blueprint
-- audit that have immediate business value. The audit identified ~19
-- missing spec tables, but most are intentional renames or deferred
-- (covered by existing infrastructure). This migration creates the 3
-- that have clear business value:
--
--   1. payment_methods — saved payment methods for faster checkout.
--      Currently not supported; students re-enter card details every
--      time. Paystack provides a tokenization API that returns an
--      authorization code which can be stored for recurring payments.
--
--   2. bank_accounts — structured bank account details for payouts.
--      Currently payout_requests.bank_account_ref is a free-text
--      opaque reference with no structure. This table provides
--      verified, structured bank details (account number, bank code,
--      verification status) that payout_requests can reference via FK.
--
--   3. notification_templates — centralized template store.
--      Currently email/SMS templates are hardcoded in
--      src/lib/notifications/email-templates.ts. This table allows
--      admins to update templates without code changes, and supports
--      per-channel (email/sms/in_app) templates with variable
--      substitution ({{variable}} syntax).
--
-- All changes idempotent. TEST-only. No production resources touched.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. payment_methods — saved payment method tokens
-- ---------------------------------------------------------------------------

create table if not exists public.payment_methods (
  id              uuid primary key default extensions.uuid_generate_v4(),
  user_id         uuid not null references public.profiles(id) on delete cascade,
  provider        text not null default 'paystack',
  provider_token  text not null,          -- Paystack authorization code
  card_type       text,                   -- 'visa', 'mastercard', 'verve'
  last4           text,                   -- last 4 digits of card number
  expiry_month    integer check (expiry_month is null or (expiry_month >= 1 and expiry_month <= 12)),
  expiry_year     integer check (expiry_year is null or expiry_year >= 2024),
  is_default      boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint payment_methods_unique_token unique (user_id, provider_token)
);

create index if not exists payment_methods_user_idx on public.payment_methods (user_id);

alter table public.payment_methods enable row level security;

-- Users can manage their own payment methods
drop policy if exists payment_methods_select_own on public.payment_methods;
create policy payment_methods_select_own
  on public.payment_methods for select to authenticated
  using (user_id = public.self_profile_id());

drop policy if exists payment_methods_insert_own on public.payment_methods;
create policy payment_methods_insert_own
  on public.payment_methods for insert to authenticated
  with check (user_id = public.self_profile_id());

drop policy if exists payment_methods_update_own on public.payment_methods;
create policy payment_methods_update_own
  on public.payment_methods for update to authenticated
  using (user_id = public.self_profile_id())
  with check (user_id = public.self_profile_id());

drop policy if exists payment_methods_delete_own on public.payment_methods;
create policy payment_methods_delete_own
  on public.payment_methods for delete to authenticated
  using (user_id = public.self_profile_id());

-- service_role full access (for Paystack webhook processing)
drop policy if exists payment_methods_all_service_role on public.payment_methods;
create policy payment_methods_all_service_role
  on public.payment_methods for all to service_role
  using (true) with check (true);

grant select, insert, update, delete on public.payment_methods to authenticated;
grant all on public.payment_methods to service_role;

-- ---------------------------------------------------------------------------
-- 2. bank_accounts — structured, verified bank account details for payouts
-- ---------------------------------------------------------------------------

create table if not exists public.bank_accounts (
  id                    uuid primary key default extensions.uuid_generate_v4(),
  user_id               uuid not null references public.profiles(id) on delete cascade,
  account_name          text not null,
  account_number        text not null,
  bank_code             text not null,          -- CBN bank code (e.g. '044' for Access Bank)
  bank_name             text not null,
  is_verified           boolean not null default false,
  verification_reference text,                  -- Paystack transfer recipient code
  is_default            boolean not null default false,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint bank_accounts_unique_account unique (user_id, account_number, bank_code),
  constraint bank_accounts_account_number_format check (account_number ~ '^[0-9]{10}$')
);

create index if not exists bank_accounts_user_idx on public.bank_accounts (user_id);
create index if not exists bank_accounts_verified_idx on public.bank_accounts (user_id) where is_verified = true;

alter table public.bank_accounts enable row level security;

-- Users can manage their own bank accounts
drop policy if exists bank_accounts_select_own on public.bank_accounts;
create policy bank_accounts_select_own
  on public.bank_accounts for select to authenticated
  using (user_id = public.self_profile_id());

drop policy if exists bank_accounts_insert_own on public.bank_accounts;
create policy bank_accounts_insert_own
  on public.bank_accounts for insert to authenticated
  with check (user_id = public.self_profile_id());

drop policy if exists bank_accounts_update_own on public.bank_accounts;
create policy bank_accounts_update_own
  on public.bank_accounts for update to authenticated
  using (user_id = public.self_profile_id())
  with check (user_id = public.self_profile_id());

drop policy if exists bank_accounts_delete_own on public.bank_accounts;
create policy bank_accounts_delete_own
  on public.bank_accounts for delete to authenticated
  using (user_id = public.self_profile_id());

-- service_role full access (for payout processing + verification)
drop policy if exists bank_accounts_all_service_role on public.bank_accounts;
create policy bank_accounts_all_service_role
  on public.bank_accounts for all to service_role
  using (true) with check (true);

grant select, insert, update, delete on public.bank_accounts to authenticated;
grant all on public.bank_accounts to service_role;

-- ---------------------------------------------------------------------------
-- 3. notification_templates — centralized template store
-- ---------------------------------------------------------------------------

create table if not exists public.notification_templates (
  id              uuid primary key default extensions.uuid_generate_v4(),
  code            text not null,           -- e.g. 'booking.created', 'payment.confirmed'
  channel         text not null check (channel in ('email', 'sms', 'in_app')),
  subject         text,                    -- email subject / SMS first line
  body_template   text not null,           -- template with {{variable}} placeholders
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint notification_templates_code_channel_unique unique (code, channel)
);

create index if not exists notification_templates_code_idx on public.notification_templates (code);
create index if not exists notification_templates_active_idx on public.notification_templates (code, channel) where is_active = true;

alter table public.notification_templates enable row level security;

-- Everyone can SELECT active templates (needed by notification dispatcher)
drop policy if exists notification_templates_select_active on public.notification_templates;
create policy notification_templates_select_active
  on public.notification_templates for select to authenticated
  using (is_active = true);

-- Only admins with admin.platform.settings.manage can INSERT/UPDATE
drop policy if exists notification_templates_insert_admin on public.notification_templates;
create policy notification_templates_insert_admin
  on public.notification_templates for insert to authenticated
  with check (public.has_permission(auth.uid(), 'admin.platform.settings.manage'));

drop policy if exists notification_templates_update_admin on public.notification_templates;
create policy notification_templates_update_admin
  on public.notification_templates for update to authenticated
  using (public.has_permission(auth.uid(), 'admin.platform.settings.manage'))
  with check (public.has_permission(auth.uid(), 'admin.platform.settings.manage'));

-- service_role full access (for seed + bulk operations)
drop policy if exists notification_templates_all_service_role on public.notification_templates;
create policy notification_templates_all_service_role
  on public.notification_templates for all to service_role
  using (true) with check (true);

grant select on public.notification_templates to authenticated;
grant all on public.notification_templates to service_role;

-- ---------------------------------------------------------------------------
-- 4. Seed notification templates for common event types
-- ---------------------------------------------------------------------------
-- These are the most common notification events from the blueprint
-- (section 16). Each has an in_app + email variant. Templates use
-- {{variable}} syntax for runtime substitution.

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

-- Done.
