-- ============================================================================
-- Phase 2 / Migration 0084 — property ownership & delegation constraints
-- ============================================================================
-- Purpose:
--   Add DB-level constraint backstops for ownership/delegation rules that
--   are currently enforced only at the application layer. The directive
--   requires:
--     * A landlord's ownership rights must not automatically transfer to an
--       agent. (Currently enforced by separate tables + RLS — preserved.)
--     * Support explicit ownership relationships and enforce their validity.
--     * Agents must receive access only through approved property-specific
--       assignments. (Enforced by has_active_assignment; backstop here.)
--     * Revoked or expired assignments must no longer authorize access.
--       (Enforced by has_active_assignment; backstop here.)
--
-- Existing state (verified by Phase 2 identity audit):
--   property_ownerships:
--     * UNIQUE (property_id, landlord_user_id) — prevents duplicate ownership
--     * CHECK ownership_share > 0 AND <= 100 — share is valid
--     * NO constraint ensuring exactly one primary_owner per property
--       (multiple is_primary_owner=true rows are currently possible)
--     * NO constraint ensuring total ownership_share sums to 100
--       (the application enforces this in create_property_with_ownership)
--   property_agent_assignments:
--     * CHECK agent_user_id <> landlord_user_id — prevents self-delegation
--     * NO constraint preventing overlapping active assignments for the
--       same (property_id, agent_user_id) pair
--     * Status enum + starts_at + expires_at columns exist; the
--       has_active_assignment function correctly checks all of these
--
-- This migration is ADDITIVE ONLY:
--   * Adds one partial unique index per table
--   * Does NOT modify any existing column, constraint, or RLS policy
--   * Does NOT modify any existing function
--
-- Rollback: see 0084_rollback.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. property_ownerships — at most one primary owner per property
-- ---------------------------------------------------------------------------
-- A partial unique index allows multiple rows where is_primary_owner=false
-- (co-owners) but exactly zero or one row where is_primary_owner=true.
CREATE UNIQUE INDEX IF NOT EXISTS property_ownerships_one_primary_per_property_idx
  ON public.property_ownerships (property_id)
  WHERE is_primary_owner = true;

-- ---------------------------------------------------------------------------
-- 2. property_agent_assignments — at most one active assignment per
--    (property_id, agent_user_id) pair
-- ---------------------------------------------------------------------------
-- "Active" means status IN ('approved','pending') AND not yet revoked
-- AND (expires_at is null or expires_at >= current_date).
-- We use the simpler definition: status IN ('pending','approved') (the
-- lifecycle states where the agent may eventually have access).
CREATE UNIQUE INDEX IF NOT EXISTS property_agent_assignments_one_active_per_agent_idx
  ON public.property_agent_assignments (property_id, agent_user_id)
  WHERE status IN ('pending', 'approved');

-- ---------------------------------------------------------------------------
-- 3. Comments documenting the intent
-- ---------------------------------------------------------------------------
COMMENT ON INDEX public.property_ownerships_one_primary_per_property_idx IS
  'DB-level backstop ensuring at most one is_primary_owner=true row per property. The application layer also enforces this; the index catches direct INSERT/UPDATE bypasses.';
COMMENT ON INDEX public.property_agent_assignments_one_active_per_agent_idx IS
  'DB-level backstop preventing two concurrent active (pending or approved) assignments of the same agent to the same property. Revoked/rejected/expired assignments do not block future re-assignment.';
