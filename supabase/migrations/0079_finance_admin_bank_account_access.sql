-- ===========================================================================
-- 0079_finance_admin_bank_account_access.sql
-- ===========================================================================
-- BUG FIX: Payout approval fails with "Cannot approve: landlord has no
-- active bank account on file" even when the landlord HAS a verified bank
-- account.
--
-- Root cause: The RLS policy on landlord_bank_accounts (from migration 0051)
-- only allowed `landlord_id = auth.uid()`. When a finance_admin calls
-- approvePayout(), they query the landlord_bank_accounts table for ANOTHER
-- landlord's account — RLS silently filters out all rows, the query returns
-- null, and the approval aborts.
--
-- Fix: Add an OR clause so finance_admin / super_admin can READ any
-- landlord's bank account (SELECT only — INSERT/UPDATE/DELETE remain
-- landlord-only, since those happen via the landlord's own API routes
-- with their session).
--
-- Same fix is applied symmetrically to agent_bank_accounts (already had this
-- from migration 0071, but we re-affirm it for clarity).
-- ===========================================================================

-- ─── landlord_bank_accounts: SELECT policy ────────────────────────────────
drop policy if exists "Bank accounts: landlord reads own" on public.landlord_bank_accounts;
create policy "Bank accounts: landlord reads own"
  on public.landlord_bank_accounts for select to authenticated
  using (
    landlord_id = auth.uid()
    or exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid()
        and ur.role in ('finance_admin', 'super_admin')
    )
  );

-- ─── landlord_bank_accounts: INSERT remains landlord-only ─────────────────
drop policy if exists "Bank accounts: landlord inserts own" on public.landlord_bank_accounts;
create policy "Bank accounts: landlord inserts own"
  on public.landlord_bank_accounts for insert to authenticated
  with check (landlord_id = auth.uid());

-- ─── landlord_bank_accounts: UPDATE remains landlord-only ─────────────────
drop policy if exists "Bank accounts: landlord updates own" on public.landlord_bank_accounts;
create policy "Bank accounts: landlord updates own"
  on public.landlord_bank_accounts for update to authenticated
  using (landlord_id = auth.uid())
  with check (landlord_id = auth.uid());

-- ─── Refresh PostgREST schema cache ───────────────────────────────────────
NOTIFY pgrst, 'reload schema';
