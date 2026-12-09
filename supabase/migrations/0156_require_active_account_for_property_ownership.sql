-- NetLodge migration 0156: suspended property owners lose direct RLS access.
BEGIN;

CREATE OR REPLACE FUNCTION public.owns_property(
  p_user uuid,
  p_property_id uuid
)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = pg_catalog, public, auth
AS $$
  SELECT public.is_account_active(p_user)
     AND EXISTS (
       SELECT 1
       FROM public.property_ownerships po
       WHERE po.landlord_user_id = p_user
         AND po.property_id = p_property_id
     );
$$;

COMMIT;
