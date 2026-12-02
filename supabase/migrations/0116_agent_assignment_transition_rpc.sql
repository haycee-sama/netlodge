-- ===========================================================================
-- NetLodge — Migration 0116: Atomic agent assignment accept/reject RPC
-- ===========================================================================
-- API-3 Agent Assignment Accept/Reject Remediation (Option B, Chief-Engineer-
-- approved design: docs/api/AGENT_ASSIGNMENT_ACCEPT_REJECT_DEFECT_ANALYSIS.md
-- §13–§15).
--
-- BACKGROUND (root cause, confirmed in commit b8ab9df against current source +
-- live TEST DB, read-only):
--   POST /api/v1/agent/assignments/[id]/{accept,reject} returned HTTP 200
--   while updating 0 rows. property_agent_assignments had only
--   assignments_update_landlord (no agent-self UPDATE policy), so the agent's
--   RLS-bound .update(...) matched no rows; the route checked `if (error)`
--   only (no affected-row count) and returned ok(...). Compounding: the
--   log_audit_event RPC failed (assignment.accepted/rejected are NOT members
--   of audit_event_type) and the error was swallowed -> no audit row.
--
-- DESIGN (Option B):
--   Two narrowly-scoped SECURITY DEFINER functions that do their OWN
--   authorization (agent_user_id = self_profile_id()) and perform the state
--   transition + audit insert ATOMICALLY in one transaction. RLS is NOT
--   modified — no broad agent UPDATE policy is added, no service-role bypass.
--   The functions run as their owner (postgres) and re-validate identity
--   explicitly inside the body because they execute with elevated privileges.
--
-- AUDIT CONVENTION (mirrors approve_verification_case_atomic /
--   reject_verification_case, migration 0103):
--   - audit_logs.action is a free-text `text` column (NO CHECK constraint
--     enforces audit_event_type on the column; the enum cast lives only inside
--     log_audit_event). So the function INSERTs the literal action strings
--     'assignment.accepted' / 'assignment.rejected' DIRECTLY into audit_logs.
--   - log_audit_event is NOT used (its enum does not include these values and
--     extending it would widen the authenticated-caller audit surface).
--   - audit_logs is append-only (triggers audit_logs_no_update/_no_delete +
--     REVOKE UPDATE,DELETE from authenticated/service_role + FORCE RLS,
--     migration 0105). A direct INSERT by the SECURITY DEFINER function
--     (running as owner postgres) is permitted — same path as 0103.
--   - The INSERT is in the SAME transaction as the UPDATE; an audit failure
--     rolls back the state change.
--
-- SECURITY DEFINER HARDENING (per implementation directive §2):
--   - Owner: postgres (this migration is applied by the postgres role).
--   - search_path: fixed to 'public', 'auth' AND every security-sensitive
--     reference is schema-qualified (public.<table>, public.<function>,
--     auth.uid()). pg_catalog is always searched first by PostgreSQL for
--     built-ins (now(), jsonb_build_object, operators), so untrusted schemas
--     cannot shadow dependencies. auth.uid() is schema-qualified.
--   - No dynamic SQL (no EXECUTE, no string interpolation) -> no injection.
--   - Single-purpose & non-reusable: accepts only p_assignment_id (+ optional
--     p_reason). No client-supplied actor id, target status, or ownership
--     claim. Hardcoded terminal status. Cannot be repurposed.
--   - Grants: EXECUTE only to authenticated; REVOKE from PUBLIC and anon.
--     service_role is NOT granted (it already bypasses RLS and does not need
--     this function).
--
-- CONCEALMENT: missing rows and unauthorized rows both raise and are mapped by
--   the route to the SAME 404 not_found response (no existence leak).
--
-- NON-DESTRUCTIVE: no existing policy / column / constraint / trigger /
--   function is modified. The four property_agent_assignments RLS policies
--   (select_landlord_or_agent, insert_landlord, update_landlord,
--   delete_admin) are UNCHANGED. No broad agent UPDATE policy is added.
--
-- ROLLBACK: see 0116_rollback.sql (drops the two functions; no data change;
--   append-only audit rows preserved; existing RLS untouched).
-- ===========================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. accept_assignment(p_assignment_id uuid) -> uuid
-- ---------------------------------------------------------------------------
-- The assigned agent accepts a pending invitation. Transitions
-- pending -> approved, sets approved_at/approved_by to the agent, and writes
-- an atomic audit row. Returns the assignment id on success; raises on any
-- failure (the route maps every raise to a non-200 response — never HTTP 200
-- unless both the UPDATE and the audit INSERT committed).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.accept_assignment(p_assignment_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'auth'
AS $$
declare
  v_actor uuid;
  v_row   public.property_agent_assignments;
begin
  -- 1. Identity from the authenticated DB session — NEVER client-supplied.
  --    self_profile_id() is itself SECURITY DEFINER (search_path public,auth)
  --    and maps auth.uid() -> profiles.id. agent_user_id references
  --    profiles.id, so this is the correct identity to compare against.
  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception 'Not authenticated' using ERRCODE = '42501';
  end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active' using ERRCODE = '42501';
  end if;

  -- 2. Lock the target row FOR UPDATE for the duration of this transaction.
  --    Runs as owner postgres (bypasses RLS) — the explicit ownership check
  --    below is the authorization. not found -> raise (route maps to 404).
  select * into v_row
    from public.property_agent_assignments
    where id = p_assignment_id
    for update;
  if not found then
    raise exception 'Assignment not found' using ERRCODE = 'P0002';
  end if;

  -- 3. DB-enforced identity: only the assigned agent may transition this row.
  --    Concealment: same response shape as 'not found' (route -> 404).
  if v_row.agent_user_id <> v_actor then
    raise exception 'Not your assignment' using ERRCODE = '42501';
  end if;

  -- 4. Explicit current-state validation: only pending -> approved is legal.
  if v_row.status <> 'pending' then
    raise exception 'Assignment is not pending (status: %)', v_row.status
      using ERRCODE = '55006';
  end if;

  -- 5. The transition. approved_by/approved_at record the agent accepted.
  update public.property_agent_assignments
    set status      = 'approved',
        approved_at = now(),
        approved_by = v_actor,
        updated_at  = now()
    where id = p_assignment_id;

  -- 6. Atomic audit insert. action is free-text (no enum). Same transaction
  --    as the UPDATE -> an audit failure rolls back the state change.
  --    previous_value/new_value capture the transition for the audit trail.
  insert into public.audit_logs
    (action, actor_user_id, resource_type, resource_id, severity,
     previous_value, new_value)
  values
    ('assignment.accepted', v_actor, 'property_agent_assignment',
     p_assignment_id, 'info',
     jsonb_build_object('status', v_row.status::text),
     jsonb_build_object(
       'status', 'approved',
       'approved_by', v_actor,
       'approved_at', now()
     ));

  return p_assignment_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. reject_assignment(p_assignment_id uuid, p_reason text) -> uuid
-- ---------------------------------------------------------------------------
-- The assigned agent rejects a pending invitation. Transitions
-- pending -> rejected, records the optional reason, writes an atomic audit
-- row.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reject_assignment(
  p_assignment_id uuid,
  p_reason        text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'auth'
AS $$
declare
  v_actor uuid;
  v_row   public.property_agent_assignments;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception 'Not authenticated' using ERRCODE = '42501';
  end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active' using ERRCODE = '42501';
  end if;

  -- Reason length bound (defense-in-depth; the route validates first via zod).
  if p_reason is not null and length(p_reason) > 500 then
    raise exception 'Reason too long (max 500 chars)' using ERRCODE = '22023';
  end if;

  select * into v_row
    from public.property_agent_assignments
    where id = p_assignment_id
    for update;
  if not found then
    raise exception 'Assignment not found' using ERRCODE = 'P0002';
  end if;

  if v_row.agent_user_id <> v_actor then
    raise exception 'Not your assignment' using ERRCODE = '42501';
  end if;

  if v_row.status <> 'pending' then
    raise exception 'Assignment is not pending (status: %)', v_row.status
      using ERRCODE = '55006';
  end if;

  update public.property_agent_assignments
    set status           = 'rejected',
        rejection_reason = p_reason,
        updated_at       = now()
    where id = p_assignment_id;

  insert into public.audit_logs
    (action, actor_user_id, resource_type, resource_id, severity,
     previous_value, new_value)
  values
    ('assignment.rejected', v_actor, 'property_agent_assignment',
     p_assignment_id, 'info',
     jsonb_build_object('status', v_row.status::text),
     jsonb_build_object(
       'status', 'rejected',
       'reason', p_reason
     ));

  return p_assignment_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Grants — authenticated only; revoke PUBLIC/anon (defense-in-depth)
-- ---------------------------------------------------------------------------
-- SECURITY DEFINER functions are executable by PUBLIC by default. Restrict to
-- authenticated (the role held by cookie-session API callers). service_role
-- is intentionally NOT granted: it already bypasses RLS and does not need
-- this function; granting it would be unnecessary surface.
GRANT EXECUTE ON FUNCTION public.accept_assignment(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reject_assignment(uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION public.accept_assignment(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.accept_assignment(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.reject_assignment(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reject_assignment(uuid, text) FROM anon;

-- ---------------------------------------------------------------------------
-- 4. Post-condition verification (visible in the apply log; CI may gate)
-- ---------------------------------------------------------------------------
-- Assert the two functions exist, are SECURITY DEFINER, have a fixed
-- search_path, and that NO new RLS policy was added to
-- property_agent_assignments (the four pre-existing policies must remain).
-- proconfig is text[] (e.g. {'search_path=public,auth'}); cast to text for LIKE.
select
  '0116: accept_assignment exists (SECURITY DEFINER, fixed search_path)' as check,
  exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'accept_assignment'
      and p.prosecdef = true            -- SECURITY DEFINER
      and array_to_string(coalesce(p.proconfig, Array[]::text[]), ',')
          like '%search_path%public%'
  ) as ok;

select
  '0116: reject_assignment exists (SECURITY DEFINER, fixed search_path)' as check,
  exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'reject_assignment'
      and p.prosecdef = true
      and array_to_string(coalesce(p.proconfig, Array[]::text[]), ',')
          like '%search_path%public%'
  ) as ok;

select
  '0116: property_agent_assignments still has exactly 4 RLS policies (no broad agent UPDATE added)' as check,
  (select count(*)::int from pg_policy
    where polrelid = 'public.property_agent_assignments'::regclass) = 4 as ok;

COMMIT;
