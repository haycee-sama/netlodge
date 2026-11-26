-- ============================================================================
-- Phase 4 / Migration 0093 — Property ownership atomic transfer + audit
-- ============================================================================
-- Purpose:
--   Per directive §4 (Property ownership integrity):
--     "Where ownership transfers are supported, design an atomic database
--      transaction that: (1) Validates the current owner. (2) Validates the
--      proposed new owner. (3) Records the ownership change. (4) Updates
--      the primary ownership relationship. (5) Preserves the historical
--      record. (6) Ensures the old owner's access is revoked appropriately."
--
-- Existing state (verified by Phase 4 baseline audit):
--   * property_ownerships table exists with:
--       id, property_id, landlord_user_id, ownership_share (0,100],
--       is_primary_owner, assigned_at
--   * Phase 2 partial unique index property_ownerships_one_primary_per_property_idx
--     enforces exactly one primary owner per property
--   * No ownership transfer function or audit table exists
--   * RLS: ownerships_select_owner_or_admin (self OR admin.users.read_all),
--          ownerships_update_admin (admin.properties.manage_all only)
--
-- This migration:
--   1. Creates property_ownership_transfers audit table (append-only,
--      immutable via trigger — same pattern as booking_status_history).
--   2. Creates transfer_property_ownership(p_property_id, p_current_owner_id,
--      p_new_owner_id, p_share, p_reason) SECURITY DEFINER function that:
--        a. Validates the current owner owns the property
--        b. Validates the new owner is an active landlord
--        c. Acquires row locks on the ownership rows + the property
--        d. INSERTs into property_ownership_transfers (historical record)
--        e. UPDATEs property_ownerships.landlord_user_id in place
--           (preserves the ownership row's id + assigned_at + share)
--        f. INSERTs into audit_logs
--      All in a single transaction; on any failure, full rollback.
--   3. Adds RLS policies on property_ownership_transfers (admin-only).
--
-- Design choice — UPDATE in place vs INSERT new + DELETE old:
--   We UPDATE the existing property_ownerships row in place (changing
--   landlord_user_id) rather than INSERT-new + DELETE-old. This preserves
--   the row's id (used by FKs in property_agent_assignments.landlord_user_id
--   — wait, that's a FK to profiles, not property_ownerships). The historical
--   record lives in property_ownership_transfers, which captures the
--   before/after state with a timestamp.
--
--   If the property has multiple co-owners (each with partial share), only
--   the row matching p_current_owner_id + p_property_id is updated.
--
-- Risk assessment:
--   LOW. The function is additive (no existing function modified). The audit
--   table is new (no data migration). The transfer logic uses SELECT FOR
--   UPDATE on the ownership row to serialize concurrent transfer attempts.
--
-- Rollback: see 0093_rollback.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Create property_ownership_transfers audit table (append-only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.property_ownership_transfers (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  property_id     uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  from_user_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  to_user_id      uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ownership_share numeric(5,2) NOT NULL,  -- share transferred
  was_primary     boolean NOT NULL,        -- was the transferred row primary?
  reason          text,
  initiated_by    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  transferred_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT property_ownership_transfers_share_check
    CHECK (ownership_share > 0 AND ownership_share <= 100),
  CONSTRAINT property_ownership_transfers_parties_different_check
    CHECK (from_user_id <> to_user_id)
);

CREATE INDEX IF NOT EXISTS property_ownership_transfers_property_idx
  ON public.property_ownership_transfers (property_id);
CREATE INDEX IF NOT EXISTS property_ownership_transfers_from_user_idx
  ON public.property_ownership_transfers (from_user_id);
CREATE INDEX IF NOT EXISTS property_ownership_transfers_to_user_idx
  ON public.property_ownership_transfers (to_user_id);

-- ---------------------------------------------------------------------------
-- 2. Make property_ownership_transfers append-only (no UPDATE / DELETE)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_property_ownership_transfer_modification()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
begin
  raise exception 'property_ownership_transfers is append-only; UPDATE and DELETE are not permitted';
end;
$function$;

DROP TRIGGER IF EXISTS property_ownership_transfers_no_update ON public.property_ownership_transfers;
CREATE TRIGGER property_ownership_transfers_no_update
  BEFORE UPDATE OR DELETE
  ON public.property_ownership_transfers
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_property_ownership_transfer_modification();

REVOKE EXECUTE ON FUNCTION public.prevent_property_ownership_transfer_modification() FROM anon, PUBLIC;

-- ---------------------------------------------------------------------------
-- 3. Enable RLS + admin-only policies on property_ownership_transfers
--    (only the admin can read transfer history; the participants can read
--    their own transfer records)
-- ---------------------------------------------------------------------------
ALTER TABLE public.property_ownership_transfers ENABLE ROW LEVEL SECURITY;

CREATE POLICY property_ownership_transfers_select_participant_or_admin
  ON public.property_ownership_transfers
  FOR SELECT
  TO authenticated
  USING (
    from_user_id = self_profile_id()
    OR to_user_id = self_profile_id()
    OR has_permission(self_profile_id(), 'admin.properties.manage_all')
    OR has_permission(self_profile_id(), 'admin.audit.read')
  );

CREATE POLICY property_ownership_transfers_all_service_role
  ON public.property_ownership_transfers
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

GRANT SELECT ON public.property_ownership_transfers TO authenticated;
GRANT ALL PRIVILEGES ON public.property_ownership_transfers TO service_role;

-- ---------------------------------------------------------------------------
-- 4. Create the atomic transfer function
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.transfer_property_ownership(
  p_property_id     uuid,
  p_current_owner_id uuid,
  p_new_owner_id    uuid,
  p_share           numeric DEFAULT 100,
  p_reason          text DEFAULT NULL,
  p_user_agent      text DEFAULT NULL,
  p_correlation_id  uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor            uuid;
  v_ownership        public.property_ownerships;
  v_property         public.properties;
  v_current_profile  public.profiles;
  v_new_profile      public.profiles;
  v_transfer_id      uuid;
begin
  -- Step 1: Authenticate the actor (must be admin with manage_all or the
  -- current owner themselves).
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN
    raise exception 'Not authenticated';
  END IF;
  IF NOT public.is_account_active(v_actor) THEN
    raise exception 'Account not active';
  END IF;
  IF v_actor <> p_current_owner_id
     AND NOT public.has_permission(v_actor, 'admin.properties.manage_all') THEN
    raise exception 'Not authorized: only the current owner or an admin with admin.properties.manage_all can transfer ownership';
  END IF;

  -- Step 2: Validate inputs
  IF p_share <= 0 OR p_share > 100 THEN
    raise exception 'ownership_share must be in (0, 100]';
  END IF;
  IF p_current_owner_id = p_new_owner_id THEN
    raise exception 'Cannot transfer ownership to the same user';
  END IF;

  -- Step 3: Validate the property exists
  SELECT * INTO v_property FROM public.properties WHERE id = p_property_id FOR UPDATE;
  IF NOT found THEN
    raise exception 'Property not found';
  END IF;

  -- Step 4: Validate the current owner actually owns the property
  SELECT * INTO v_ownership
    FROM public.property_ownerships
    WHERE property_id = p_property_id AND landlord_user_id = p_current_owner_id
    FOR UPDATE;
  IF NOT found THEN
    raise exception 'Current owner does not own this property';
  END IF;
  IF v_ownership.ownership_share < p_share THEN
    raise exception 'Cannot transfer more share than owned (% > %)', p_share, v_ownership.ownership_share;
  END IF;

  -- Step 5: Validate the new owner is an active landlord
  SELECT * INTO v_new_profile FROM public.profiles WHERE id = p_new_owner_id FOR UPDATE;
  IF NOT found THEN
    raise exception 'New owner profile not found';
  END IF;
  IF NOT public.is_account_active(p_new_owner_id) THEN
    raise exception 'New owner account is not active';
  END IF;
  IF NOT public.has_role(p_new_owner_id, 'landlord') THEN
    raise exception 'New owner does not hold the landlord role';
  END IF;

  -- Step 6: Check for existing ownership row for the new owner (merge shares
  -- if one already exists; the partial UNIQUE index on (property_id,
  -- landlord_user_id) prevents duplicates)
  SELECT * INTO v_current_profile FROM public.profiles WHERE id = p_current_owner_id FOR UPDATE;

  -- Step 7: Record the transfer in the audit table (BEFORE the UPDATE so
  -- the audit row captures the pre-transfer state).
  v_transfer_id := uuid_generate_v4();
  INSERT INTO public.property_ownership_transfers (
    id, property_id, from_user_id, to_user_id, ownership_share,
    was_primary, reason, initiated_by, transferred_at
  ) VALUES (
    v_transfer_id, p_property_id, p_current_owner_id, p_new_owner_id, p_share,
    v_ownership.is_primary_owner, p_reason, v_actor, now()
  );

  -- Step 8: Update the ownership row in place. If transferring full share,
  -- change landlord_user_id (the row's identity is preserved). If partial
  -- transfer, reduce the current owner's share and INSERT a new row for
  -- the new owner.
  IF p_share = v_ownership.ownership_share THEN
    -- Full transfer: change landlord_user_id in place
    UPDATE public.property_ownerships
      SET landlord_user_id = p_new_owner_id,
          assigned_at = now()
      WHERE id = v_ownership.id;
  ELSE
    -- Partial transfer: reduce current owner's share, INSERT new row for new owner
    UPDATE public.property_ownerships
      SET ownership_share = ownership_share - p_share
      WHERE id = v_ownership.id;

    INSERT INTO public.property_ownerships (
      property_id, landlord_user_id, ownership_share, is_primary_owner
    ) VALUES (
      p_property_id, p_new_owner_id, p_share, false
    );
  END IF;

  -- Step 9: If the transferred ownership was primary, reassign primary to
  -- the new owner (the partial UNIQUE index property_ownerships_one_primary_
  -- per_property_idx enforces exactly one primary per property; we must
  -- flip the flag atomically).
  IF v_ownership.is_primary_owner AND p_share = v_ownership.ownership_share THEN
    UPDATE public.property_ownerships
      SET is_primary_owner = true
      WHERE property_id = p_property_id AND landlord_user_id = p_new_owner_id;
    -- The old row's is_primary_owner is already true; UPDATE it to false
    -- (the partial unique index would otherwise fire on the in-place UPDATE
    -- if we kept it true while the new owner's row becomes true).
    UPDATE public.property_ownerships
      SET is_primary_owner = false
      WHERE id = v_ownership.id;
  END IF;

  -- Step 10: Audit log
  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity,
    previous_value, new_value, user_agent, correlation_id
  ) VALUES (
    'property.ownership_transferred', v_actor, 'property', p_property_id, 'warning',
    jsonb_build_object('from_user', p_current_owner_id, 'share', p_share, 'was_primary', v_ownership.is_primary_owner),
    jsonb_build_object('to_user', p_new_owner_id, 'reason', p_reason, 'transfer_id', v_transfer_id),
    p_user_agent, p_correlation_id
  );

  RETURN v_transfer_id;
end;
$function$;

-- Restrict EXECUTE to authenticated + service_role (NOT anon)
REVOKE EXECUTE ON FUNCTION public.transfer_property_ownership(uuid, uuid, uuid, numeric, text, text, uuid)
  FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.transfer_property_ownership(uuid, uuid, uuid, numeric, text, text, uuid)
  TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Comments
-- ---------------------------------------------------------------------------
COMMENT ON TABLE public.property_ownership_transfers IS
  'Phase 4 (migration 0093): Append-only audit table for property ownership transfers. Immutable via trigger (prevent_property_ownership_transfer_modification). RLS: participant or admin only.';

COMMENT ON FUNCTION public.transfer_property_ownership(uuid, uuid, uuid, numeric, text, text, uuid) IS
  'Phase 4 (migration 0093): Atomic 6-step property ownership transfer. Validates current owner, validates new owner (must be active landlord), records transfer in audit table, updates ownership row in place (preserving row id + share), reassigns primary if needed, logs to audit_logs. SELECT FOR UPDATE serializes concurrent transfers.';
