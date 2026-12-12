BEGIN;

-- Keep a single source of truth for homepage advertising: property_promotions.
-- Remove the redundant property-level flags introduced in the preceding
-- remediation migration.
DROP POLICY IF EXISTS properties_update_admin_premium ON public.properties;
DROP TRIGGER IF EXISTS trg_guard_property_premium_placement ON public.properties;
DROP FUNCTION IF EXISTS public.guard_property_premium_placement();
DROP INDEX IF EXISTS public.idx_properties_active_premium_placements;
ALTER TABLE public.properties
  DROP CONSTRAINT IF EXISTS properties_premium_placement_window_check,
  DROP COLUMN IF EXISTS is_premium,
  DROP COLUMN IF EXISTS premium_placement_starts_at,
  DROP COLUMN IF EXISTS premium_placement_ends_at;

-- Atomically create/activate or pause a homepage-sponsored placement.
-- Only administrators with admin.properties.manage_all can do this. Every
-- activation re-checks that the property is both published and approved.
CREATE OR REPLACE FUNCTION public.set_property_homepage_promotion(
  p_property_id uuid,
  p_enabled boolean,
  p_starts_at timestamptz DEFAULT NULL,
  p_ends_at timestamptz DEFAULT NULL,
  p_priority integer DEFAULT 100
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_property public.properties;
  v_promotion_id uuid;
BEGIN
  IF v_actor IS NULL OR NOT public.is_account_active(v_actor)
     OR NOT public.has_permission(v_actor, 'admin.properties.manage_all'::text)
  THEN
    RAISE EXCEPTION 'Not authorized to manage homepage promotions'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_property
  FROM public.properties
  WHERE id = p_property_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Property not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_enabled THEN
    IF v_property.status <> 'published'::public.property_status
       OR v_property.verification_status IS DISTINCT FROM 'approved'
    THEN
      RAISE EXCEPTION 'Only published, approved properties can be promoted'
        USING ERRCODE = '23514';
    END IF;
    IF p_starts_at IS NULL OR p_ends_at IS NULL
       OR p_ends_at <= p_starts_at OR p_ends_at <= now()
       OR p_priority < 0 OR p_priority > 1000
    THEN
      RAISE EXCEPTION 'Invalid promotion schedule or priority'
        USING ERRCODE = '22023';
    END IF;

    UPDATE public.property_promotions
       SET status = 'paused', updated_at = now()
     WHERE property_id = p_property_id
       AND placement = 'homepage_sponsored'
       AND status = 'active';

    INSERT INTO public.property_promotions (
      property_id, placement, status, priority, starts_at, ends_at,
      created_by, approved_by, approved_at, updated_at
    )
    VALUES (
      p_property_id, 'homepage_sponsored', 'active', p_priority,
      p_starts_at, p_ends_at, v_actor, v_actor, now(), now()
    )
    RETURNING id INTO v_promotion_id;

    RETURN v_promotion_id;
  END IF;

  UPDATE public.property_promotions
     SET status = 'paused', updated_at = now()
   WHERE property_id = p_property_id
     AND placement = 'homepage_sponsored'
     AND status = 'active';

  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_property_homepage_promotion(uuid, boolean, timestamptz, timestamptz, integer)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_property_homepage_promotion(uuid, boolean, timestamptz, timestamptz, integer)
  TO authenticated;

COMMIT;
