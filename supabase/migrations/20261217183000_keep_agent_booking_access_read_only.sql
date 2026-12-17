-- Keep Agent booking visibility strictly read-only and tied to the
-- explicitly delegated read capability. Booking coordination mutations are
-- not exposed to Agents; a coordination grant must not independently expose
-- booking records.
BEGIN;

DROP POLICY IF EXISTS bookings_select_own_or_manager ON public.bookings;
CREATE POLICY bookings_select_own_or_manager
ON public.bookings
FOR SELECT TO authenticated
USING (
  student_id = public.self_profile_id()
  OR public.owns_property(public.self_profile_id(), property_id)
  OR public.has_agent_assignment_permission(
    public.self_profile_id(), property_id, 'agent.bookings.read_assigned'
  )
  OR public.has_permission(public.self_profile_id(), 'operations.properties.read_all')
);

DO $assert$
DECLARE v_policy text;
BEGIN
  SELECT qual INTO v_policy FROM pg_policies
  WHERE schemaname='public' AND tablename='bookings'
    AND policyname='bookings_select_own_or_manager';
  IF v_policy IS NULL
     OR position('agent.bookings.read_assigned' in v_policy)=0
     OR position('agent.bookings.coordinate_assigned' in v_policy)>0 THEN
    RAISE EXCEPTION 'Booking RLS must grant Agent reads only through agent.bookings.read_assigned';
  END IF;
END;
$assert$;

COMMIT;
