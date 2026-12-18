-- Enforce delegated read permissions at the database boundary.
-- Active assignment alone must not grant an Agent access to booking or tenant data.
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
  OR public.has_agent_assignment_permission(
    public.self_profile_id(), property_id, 'agent.bookings.coordinate_assigned'
  )
  OR public.has_permission(public.self_profile_id(), 'operations.properties.read_all')
);

DROP POLICY IF EXISTS conversations_select_participant ON public.conversations;
CREATE POLICY conversations_select_participant
ON public.conversations
FOR SELECT TO authenticated
USING (
  student_id = public.self_profile_id()
  OR landlord_id = public.self_profile_id()
  OR (
    agent_id = public.self_profile_id()
    AND public.has_agent_assignment_permission(
      public.self_profile_id(), property_id, 'agent.tenants.read_assigned'
    )
  )
  OR public.owns_property(public.self_profile_id(), property_id)
  OR public.has_permission(public.self_profile_id(), 'operations.properties.read_all')
);

DROP POLICY IF EXISTS messages_select_participant ON public.messages;
CREATE POLICY messages_select_participant
ON public.messages
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.conversations c
    WHERE c.id = messages.conversation_id
      AND (
        c.student_id = public.self_profile_id()
        OR c.landlord_id = public.self_profile_id()
        OR (
          c.agent_id = public.self_profile_id()
          AND public.has_agent_assignment_permission(
            public.self_profile_id(), c.property_id, 'agent.tenants.read_assigned'
          )
        )
        OR public.owns_property(public.self_profile_id(), c.property_id)
        OR public.has_permission(public.self_profile_id(), 'operations.properties.read_all')
      )
  )
);

DROP POLICY IF EXISTS message_attachments_select_participant ON public.message_attachments;
CREATE POLICY message_attachments_select_participant
ON public.message_attachments
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.messages m
    JOIN public.conversations c ON c.id = m.conversation_id
    WHERE m.id = message_attachments.message_id
      AND (
        c.student_id = public.self_profile_id()
        OR c.landlord_id = public.self_profile_id()
        OR (
          c.agent_id = public.self_profile_id()
          AND public.has_agent_assignment_permission(
            public.self_profile_id(), c.property_id, 'agent.tenants.read_assigned'
          )
        )
        OR public.owns_property(public.self_profile_id(), c.property_id)
        OR public.has_permission(public.self_profile_id(), 'operations.properties.read_all')
      )
  )
);

DO $assert$
DECLARE
  v_booking text;
  v_conversation text;
  v_message text;
  v_attachment text;
BEGIN
  SELECT qual INTO v_booking FROM pg_policies
    WHERE schemaname='public' AND tablename='bookings'
      AND policyname='bookings_select_own_or_manager';
  SELECT qual INTO v_conversation FROM pg_policies
    WHERE schemaname='public' AND tablename='conversations'
      AND policyname='conversations_select_participant';
  SELECT qual INTO v_message FROM pg_policies
    WHERE schemaname='public' AND tablename='messages'
      AND policyname='messages_select_participant';
  SELECT qual INTO v_attachment FROM pg_policies
    WHERE schemaname='public' AND tablename='message_attachments'
      AND policyname='message_attachments_select_participant';

  IF v_booking IS NULL OR
     position('agent.bookings.read_assigned' in v_booking)=0 OR
     position('agent.bookings.coordinate_assigned' in v_booking)=0 THEN
    RAISE EXCEPTION 'Booking SELECT policy is missing delegated Agent read permissions';
  END IF;
  IF v_conversation IS NULL OR position('agent.tenants.read_assigned' in v_conversation)=0 THEN
    RAISE EXCEPTION 'Conversation SELECT policy is missing delegated Agent tenant-read permission';
  END IF;
  IF v_message IS NULL OR position('agent.tenants.read_assigned' in v_message)=0 THEN
    RAISE EXCEPTION 'Message SELECT policy is missing delegated Agent tenant-read permission';
  END IF;
  IF v_attachment IS NULL OR position('agent.tenants.read_assigned' in v_attachment)=0 THEN
    RAISE EXCEPTION 'Message attachment SELECT policy is missing delegated Agent tenant-read permission';
  END IF;
END;
$assert$;

COMMIT;
