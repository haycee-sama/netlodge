-- ============================================================================
-- Phase 3 / Migration 0087 — ROLLBACK
-- ============================================================================
-- Restores the privileges that 0087 revoked.
--
-- WARNING: this re-introduces the least-privilege violations that 0087 fixed.
-- Only run rollback if 0087 was applied in error.
-- ============================================================================

-- 1. Re-grant TRUNCATE, TRIGGER, REFERENCES to authenticated on all public tables
--    (matches the pre-0087 Supabase default).
DO $$
declare
  r record;
begin
  for r in
    select relname from pg_class c
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relkind='r'
    order by relname
  loop
    execute format('GRANT TRUNCATE, TRIGGER, REFERENCES ON TABLE public.%I TO authenticated', r.relname);
  end loop;
end $$;

-- 2. Re-grant ALL on the 7 sensitive tables to anon (matches pre-0087 state).
GRANT ALL PRIVILEGES ON TABLE public.bank_accounts TO anon;
GRANT ALL PRIVILEGES ON TABLE public.message_attachments TO anon;
GRANT ALL PRIVILEGES ON TABLE public.message_reports TO anon;
GRANT ALL PRIVILEGES ON TABLE public.notification_templates TO anon;
GRANT ALL PRIVILEGES ON TABLE public.payment_methods TO anon;
GRANT ALL PRIVILEGES ON TABLE public.refunds TO anon;
GRANT ALL PRIVILEGES ON TABLE public.review_images TO anon;
