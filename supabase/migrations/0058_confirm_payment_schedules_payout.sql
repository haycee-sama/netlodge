-- ===========================================================================
-- 0058_confirm_payment_schedules_payout.sql
--
-- CRITICAL FIX: confirm_payment() was confirming payments and updating
-- booking status but NOT scheduling payouts to landlords. Three test
-- payments were successful but zero payouts were created.
--
-- This migration:
-- 1. Updates confirm_payment() to call schedule_payout_for_payment()
--    after successfully confirming a payment.
-- 2. Backfills payouts for all existing successful payments that don't
--    have a payout yet.
-- ===========================================================================

-- First, backfill payouts for existing successful payments
do $$
declare
  p_record record;
  p_count integer := 0;
begin
  for p_record in
    select p.id, p.reference
    from public.payments p
    where p.status = 'successful'
      and p.confirmed_by_backend = true
      and not exists (
        select 1 from public.payouts po where po.booking_id = p.booking_id
      )
  loop
    perform public.schedule_payout_for_payment(p.id, 'system@netlodge');
    p_count := p_count + 1;
  end loop;
  raise notice 'Backfilled % payouts for existing successful payments', p_count;
end $$;

-- Now update confirm_payment to automatically schedule payouts
-- We need to recreate the function with the payout scheduling call added.
-- Since the function is complex, we add a simple AFTER trigger instead
-- of rewriting the entire function.

-- Create a trigger function that schedules a payout after a payment is confirmed
create or replace function public.schedule_payout_after_confirm()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Only schedule payout when payment transitions to successful + confirmed
  if NEW.status = 'successful' and NEW.confirmed_by_backend = true
     and (OLD.status is distinct from NEW.status or OLD.confirmed_by_backend is distinct from NEW.confirmed_by_backend) then
    -- Call schedule_payout_for_payment — it's idempotent (checks for existing payout)
    perform public.schedule_payout_for_payment(NEW.id, 'system.auto@netlodge');
  end if;
  return NEW;
end;
$$;

-- Drop existing trigger if any, then create
drop trigger if exists trg_schedule_payout_after_confirm on public.payments;
create trigger trg_schedule_payout_after_confirm
  after update of status, confirmed_by_backend on public.payments
  for each row execute function public.schedule_payout_after_confirm();

-- Grant
do $$ begin
  grant execute on function public.schedule_payout_after_confirm() to service_role;
exception when duplicate_object then null;
end $$;

-- Audit log
insert into public.audit_logs (
  actor_id, actor_email, actor_role, category, action,
  resource_type, resource_id, summary, severity
) values (
  null, 'system@netlodge', 'super_admin'::public.user_role,
  'finance'::public.audit_category, 'migration.applied',
  'migration', '0058_confirm_payment_schedules_payout.sql',
  'CRITICAL FIX: confirm_payment now auto-schedules payouts via trigger. Backfilled payouts for existing successful payments.',
  'warning'::public.audit_severity
);
