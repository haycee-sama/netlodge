-- ===========================================================================
-- 0082_restrict_chart_of_accounts_rls.sql
-- ===========================================================================
-- SECURITY FIX: chart_of_accounts had SELECT using(true) which allowed ANY
-- authenticated user (including students) to read the entire accounting
-- chart (account codes, names, types, balances).
--
-- The chart of accounts is financial structure data that should only be
-- visible to finance_admin and super_admin.
--
-- Before: create policy "chart_of_accounts read" ... using (true);
-- After:  restricted to finance_admin OR super_admin
-- ===========================================================================

drop policy if exists "chart_of_accounts read" on public.chart_of_accounts;
create policy "chart_of_accounts read"
  on public.chart_of_accounts for select to authenticated
  using (
    public.has_role(auth.uid(), 'finance_admin')
    or public.has_role(auth.uid(), 'super_admin')
  );

-- Refresh PostgREST schema cache
NOTIFY pgrst, 'reload schema';
