BEGIN;
ALTER TABLE public.webhook_events
  ADD COLUMN IF NOT EXISTS processing_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS processing_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_processing_error text;

CREATE OR REPLACE FUNCTION public.claim_paystack_webhook(
  p_event_type text,
  p_reference text,
  p_raw_payload jsonb
) RETURNS TABLE(event_id uuid, claimed boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_id uuid;
  v_claimed boolean := false;
BEGIN
  IF p_event_type NOT IN ('charge.success','charge.failed')
     OR p_reference IS NULL
     OR length(btrim(p_reference)) NOT BETWEEN 1 AND 200
     OR p_raw_payload IS NULL
     OR octet_length(p_raw_payload::text) > 262144 THEN
    RAISE EXCEPTION USING errcode='22023', message='Invalid Paystack webhook claim';
  END IF;

  INSERT INTO public.webhook_events (
    event_type, reference, raw_payload, signature_valid,
    processing_result, processing_started_at, processing_attempts
  ) VALUES (
    p_event_type, p_reference, p_raw_payload, true,
    'processing', now(), 1
  )
  ON CONFLICT (event_type, reference) DO UPDATE
    SET raw_payload = EXCLUDED.raw_payload,
        signature_valid = true,
        processing_result = 'processing',
        processing_started_at = now(),
        processing_attempts = public.webhook_events.processing_attempts + 1,
        processed_at = NULL,
        last_processing_error = NULL
    WHERE (
      public.webhook_events.processed_at IS NULL
      AND (
        public.webhook_events.processing_started_at IS NULL
        OR public.webhook_events.processing_started_at < now() - interval '5 minutes'
      )
    ) OR (
      public.webhook_events.processing_result IN ('error','verification_failed')
      AND (
        public.webhook_events.processing_started_at IS NULL
        OR public.webhook_events.processing_started_at < now() - interval '5 minutes'
      )
    )
  RETURNING id INTO v_id;

  IF v_id IS NOT NULL THEN
    v_claimed := true;
  ELSE
    SELECT w.id INTO v_id
    FROM public.webhook_events w
    WHERE w.event_type = p_event_type AND w.reference = p_reference;
  END IF;

  RETURN QUERY SELECT v_id, v_claimed;
END;
$function$;

REVOKE ALL ON FUNCTION public.claim_paystack_webhook(text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_paystack_webhook(text,text,jsonb) TO service_role;

DO $assert$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='webhook_events'
      AND column_name='processing_started_at'
  ) THEN RAISE EXCEPTION 'Webhook lease column missing'; END IF;
  IF (SELECT prosecdef FROM pg_proc
      WHERE oid='public.claim_paystack_webhook(text,text,jsonb)'::regprocedure) IS DISTINCT FROM true
  THEN RAISE EXCEPTION 'Webhook claim RPC must be SECURITY DEFINER'; END IF;
  IF has_function_privilege('authenticated','public.claim_paystack_webhook(text,text,jsonb)','EXECUTE')
  THEN RAISE EXCEPTION 'Authenticated must not execute webhook claim RPC'; END IF;
END
$assert$;
COMMIT;