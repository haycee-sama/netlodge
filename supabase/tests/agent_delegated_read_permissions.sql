-- Regression assertions for Agent delegated read access.
-- Run after migrations; confirms RLS policy predicates use explicit grants,
-- not assignment existence alone.
DO $test$
DECLARE
  v_policy text;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_index i
    JOIN pg_class t ON t.oid = i.indrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(i.indkey)
    WHERE n.nspname = 'public'
      AND t.relname = 'booking_financial_allocations'
      AND i.indisunique
      AND i.indnkeyatts = 1
      AND a.attname = 'booking_id'
  ) THEN
    RAISE EXCEPTION 'FAIL: booking_financial_allocations must have a unique index on booking_id';
  END IF;

  SELECT qual INTO v_policy FROM pg_policies
   WHERE schemaname='public' AND tablename='bookings'
     AND policyname='bookings_select_own_or_manager';
  IF v_policy IS NULL
     OR position('agent.bookings.read_assigned' in v_policy)=0
     OR position('agent.bookings.coordinate_assigned' in v_policy)>0 THEN
    RAISE EXCEPTION 'FAIL: Agent booking visibility must remain read-only';
  END IF;

  v_policy := pg_get_functiondef('public.replace_agent_assignment_permissions(uuid,text[])'::regprocedure);
  IF position('agent.bookings.read_assigned' in v_policy)=0
     OR position('agent.bookings.coordinate_assigned' in v_policy)>0 THEN
    RAISE EXCEPTION 'FAIL: landlord permission-replacement RPC must allow read but deny coordination';
  END IF;
  SELECT with_check INTO v_policy FROM pg_policies
   WHERE schemaname='public' AND tablename='property_agent_assignment_permissions'
     AND policyname='agent_assignment_permissions_insert_owner';
  IF v_policy IS NULL OR position('agent.bookings.read_assigned' in v_policy)=0
     OR position('agent.bookings.coordinate_assigned' in v_policy)>0 THEN
    RAISE EXCEPTION 'FAIL: assignment grant INSERT policy must allow read but deny coordination';
  END IF;

  v_policy := pg_get_functiondef('public.has_agent_assignment_permission(uuid,uuid,text)'::regprocedure);
  IF position('agent.bookings.read_assigned' in v_policy)=0
     OR position('agent.bookings.coordinate_assigned' in v_policy)>0 THEN
    RAISE EXCEPTION 'FAIL: Agent assignment helper must allow booking reads but deny booking coordination';
  END IF;

  v_policy := pg_get_functiondef('public.create_agent_conversation(uuid,uuid,text)'::regprocedure);
  IF position('agent.tenants.coordinate_assigned' in v_policy)=0
     OR position('has_agent_assignment_permission' in v_policy)=0 THEN
    RAISE EXCEPTION 'FAIL: Agent conversation creation bypasses delegated tenant coordination';
  END IF;
  v_policy := pg_get_functiondef('public.send_message(uuid,text)'::regprocedure);
  IF position('agent.tenants.coordinate_assigned' in v_policy)=0
     OR position('has_agent_assignment_permission' in v_policy)=0 THEN
    RAISE EXCEPTION 'FAIL: Agent message sending bypasses delegated tenant coordination';
  END IF;

  FOREACH v_policy IN ARRAY ARRAY[
    (SELECT qual FROM pg_policies WHERE schemaname='public' AND tablename='conversations' AND policyname='conversations_select_participant'),
    (SELECT qual FROM pg_policies WHERE schemaname='public' AND tablename='messages' AND policyname='messages_select_participant'),
    (SELECT qual FROM pg_policies WHERE schemaname='public' AND tablename='message_attachments' AND policyname='message_attachments_select_participant')
  ] LOOP
    IF v_policy IS NULL OR position('agent.tenants.read_assigned' in v_policy)=0 THEN
      RAISE EXCEPTION 'FAIL: tenant messaging read is not gated by delegated tenant permission';
    END IF;
  END LOOP;
END;
$test$;
