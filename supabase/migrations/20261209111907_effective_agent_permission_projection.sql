-- Return only currently effective delegated grants to Agent and owner APIs.
-- Historical grants from former owners remain visible in immutable history but
-- must not be presented as active capabilities.
BEGIN;

CREATE OR REPLACE FUNCTION private.agent_assignment_is_current(
  p_assignment_id uuid,
  p_property_id uuid,
  p_grantor_user_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
  SELECT
    p_assignment_id IS NOT NULL
    AND p_property_id IS NOT NULL
    AND p_grantor_user_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.property_agent_assignments a
      JOIN public.property_ownerships po
        ON po.property_id = a.property_id
       AND po.landlord_user_id = p_grantor_user_id
      WHERE a.id = p_assignment_id
        AND a.property_id = p_property_id
        AND a.status = 'approved'
        AND a.starts_at <= current_date
        AND (a.expires_at IS NULL OR a.expires_at >= current_date)
    );
$function$;

REVOKE ALL ON FUNCTION private.agent_assignment_is_current(uuid, uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.agent_assignment_is_current(uuid, uuid, uuid)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.get_effective_agent_assignment_permissions(
  p_assignment_ids uuid[]
)
RETURNS TABLE(
  assignment_id uuid,
  permission_code text,
  granted_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public, auth, private
AS $function$
  SELECT a.id, p.code, ap.created_at
  FROM public.property_agent_assignments a
  JOIN public.property_agent_assignment_permissions ap
    ON ap.assignment_id = a.id
  JOIN public.permissions p
    ON p.id = ap.permission_id
  WHERE a.id = ANY(COALESCE(p_assignment_ids, ARRAY[]::uuid[]))
    AND ap.revoked_at IS NULL
    AND private.agent_assignment_is_current(a.id, a.property_id, ap.granted_by)
  ORDER BY a.id, p.code;
$function$;

REVOKE ALL ON FUNCTION public.get_effective_agent_assignment_permissions(uuid[])
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_effective_agent_assignment_permissions(uuid[])
  TO authenticated;

DO $assert$
DECLARE
  v_private_def text;
  v_public_def text;
  v_rpc_def text;
  v_rpc_invoker boolean;
BEGIN
  SELECT pg_get_functiondef('private.agent_assignment_is_current(uuid,uuid,uuid)'::regprocedure)
    INTO v_private_def;
  SELECT pg_get_functiondef('public.has_agent_assignment_permission(uuid,uuid,text)'::regprocedure)
    INTO v_public_def;
  SELECT p.prosecdef = false, pg_get_functiondef(p.oid)
    INTO v_rpc_invoker, v_rpc_def
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'get_effective_agent_assignment_permissions'
    AND pg_get_function_identity_arguments(p.oid) = 'p_assignment_ids uuid[]';

  IF v_private_def IS NULL
     OR v_public_def IS NULL
     OR v_rpc_invoker IS DISTINCT FROM true
     OR v_rpc_def IS NULL
     OR position('private.agent_assignment_is_current' in v_rpc_def) = 0
     OR position('a.agent_user_id = public.self_profile_id()' in v_private_def) > 0
     OR position('a.agent_user_id = public.self_profile_id()' in v_public_def) = 0 THEN
    RAISE EXCEPTION 'Effective Agent permission projection invariants failed';
  END IF;
END;
$assert$;

COMMIT;
