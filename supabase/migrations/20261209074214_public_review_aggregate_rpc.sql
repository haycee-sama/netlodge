-- Expose only the aggregate of published reviews to anonymous clients.
-- SECURITY INVOKER preserves the reviews table's public RLS predicate.
CREATE OR REPLACE FUNCTION public.get_public_review_aggregate(
  p_property_id uuid DEFAULT NULL
)
RETURNS TABLE(avg_rating numeric, review_count bigint)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO pg_catalog, public, auth
AS $function$
  SELECT
    COALESCE(ROUND(AVG(r.rating)::numeric, 1), 0::numeric) AS avg_rating,
    COUNT(*)::bigint AS review_count
  FROM public.reviews AS r
  WHERE r.status = 'published'
    AND (p_property_id IS NULL OR r.property_id = p_property_id);
$function$;

REVOKE ALL ON FUNCTION public.get_public_review_aggregate(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_review_aggregate(uuid) TO anon, authenticated;
