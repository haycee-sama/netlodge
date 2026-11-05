-- ===========================================================================
-- 0080_agent_profiles_insert_policy.sql
-- ===========================================================================
-- BUG FIX: Agent profile page cannot save agency_name/display_name because
-- the upsert on agent_profiles fails with RLS error.
--
-- Root cause: Migration 0003 created SELECT and UPDATE policies on
-- agent_profiles but never created an INSERT policy. PostgREST's upsert
-- (Prefer: resolution=merge-duplicates) checks the INSERT policy BEFORE
-- conflict resolution, so even if the row exists, the INSERT policy must
-- allow the operation.
--
-- Fix: Add an INSERT policy allowing agents to insert their own profile
-- row (user_id = auth.uid()). This enables self-service onboarding where
-- an agent can create their profile if it doesn't exist yet.
--
-- Also grants INSERT to 'authenticated' (matching the existing UPDATE grant).
-- ===========================================================================

-- Add INSERT policy for agent_profiles
drop policy if exists "Users insert own agent profile" on public.agent_profiles;
create policy "Users insert own agent profile"
  on public.agent_profiles for insert to authenticated
  with check (auth.uid() = user_id);

-- Ensure INSERT privilege is granted to authenticated (matching SELECT/UPDATE)
GRANT INSERT, UPDATE, SELECT ON public.agent_profiles TO authenticated;

-- Refresh PostgREST schema cache
NOTIFY pgrst, 'reload schema';
