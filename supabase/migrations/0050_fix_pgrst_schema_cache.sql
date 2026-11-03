-- Migration 0050: Fix PostgREST schema cache + ensure all RPCs are accessible
--
-- Root cause of grant_consent error: PostgREST schema cache was stale.
-- The RPC was created by migration 0039 but PostgREST hadn't reloaded its
-- schema cache to discover the new function.
--
-- Fix: explicitly reload the PostgREST schema cache.
-- This is safe to run multiple times — NOTIFY is idempotent.

NOTIFY pgrst, 'reload schema';

-- Also verify the consent_type enum has all expected values
-- (in case migration 0039 was partially applied)
do $$
begin
  -- Ensure enum values exist (idempotent — ALTER TYPE ADD VALUE fails silently if already exists)
  begin
    alter type public.consent_type add value if not exists 'data_processing';
  exception when others then null;
  end;
  begin
    alter type public.consent_type add value if not exists 'marketing';
  exception when others then null;
  end;
  begin
    alter type public.consent_type add value if not exists 'analytics';
  exception when others then null;
  end;
  begin
    alter type public.consent_type add value if not exists 'third_party_sharing';
  exception when others then null;
  end;
end $$;

-- Verify grant_consent exists and is SECURITY DEFINER
do $$
begin
  if not exists (
    select 1 from pg_proc
    where proname = 'grant_consent'
      and pronamespace = 'public'::regnamespace
      and prosecdef = true
  ) then
    raise notice 'WARNING: grant_consent RPC not found or not SECURITY DEFINER';
  end if;
end $$;

-- Final schema reload to ensure everything is picked up
NOTIFY pgrst, 'reload schema';
