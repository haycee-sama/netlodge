-- Add immutable audit-log events for sensitive system and property operations.
-- Existing maintenance work updates remain the domain history; this migration
-- additionally makes assignment and automatic risk-flag creation visible in
-- the central security audit stream without recording message/evidence contents.

BEGIN;

CREATE OR REPLACE FUNCTION public.audit_maintenance_assignment_created()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
BEGIN
  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  ) VALUES (
    'assignment.created',
    NEW.assigned_by_profile_id,
    'maintenance_assignment',
    NEW.id,
    'info'::public.audit_severity,
    jsonb_build_object(
      'request_id', NEW.request_id,
      'assigned_agent_profile_id', NEW.assigned_agent_profile_id
    )
  );
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.audit_maintenance_assignment_created() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS maintenance_assignment_central_audit ON public.maintenance_assignments;
CREATE TRIGGER maintenance_assignment_central_audit
AFTER INSERT ON public.maintenance_assignments
FOR EACH ROW EXECUTE FUNCTION public.audit_maintenance_assignment_created();

CREATE OR REPLACE FUNCTION public.audit_automatic_risk_flag_created()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
BEGIN
  IF NEW.reference LIKE 'NL-RISK-AUTO-%' THEN
    INSERT INTO public.audit_logs (
      action, actor_user_id, resource_type, resource_id, severity, new_value
    ) VALUES (
      'risk.flag.created',
      NULL,
      'risk_flag',
      NEW.id,
      CASE NEW.severity::text
        WHEN 'critical' THEN 'critical'::public.audit_severity
        WHEN 'high' THEN 'warning'::public.audit_severity
        ELSE 'info'::public.audit_severity
      END,
      jsonb_build_object(
        'reference', NEW.reference,
        'category', NEW.category::text,
        'severity', NEW.severity::text,
        'subject_type', NEW.subject_type,
        'auto_detected', true
      )
    );
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.audit_automatic_risk_flag_created() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS risk_flag_automatic_central_audit ON public.risk_flags;
CREATE TRIGGER risk_flag_automatic_central_audit
AFTER INSERT ON public.risk_flags
FOR EACH ROW EXECUTE FUNCTION public.audit_automatic_risk_flag_created();


CREATE OR REPLACE FUNCTION public.audit_payout_transfer_attempt_created()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
BEGIN
  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  ) VALUES (
    'finance.payout_transfer_initiated',
    NEW.requested_by,
    'payout_transfer_attempt',
    NEW.id,
    'warning'::public.audit_severity,
    jsonb_build_object(
      'payout_id', NEW.payout_id,
      'attempt_number', NEW.attempt_number,
      'amount_kobo', NEW.amount_kobo,
      'currency', NEW.currency
    )
  );
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.audit_payout_transfer_attempt_created() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS payout_transfer_attempt_central_audit ON public.payout_transfer_attempts;
CREATE TRIGGER payout_transfer_attempt_central_audit
AFTER INSERT ON public.payout_transfer_attempts
FOR EACH ROW EXECUTE FUNCTION public.audit_payout_transfer_attempt_created();

COMMIT;
