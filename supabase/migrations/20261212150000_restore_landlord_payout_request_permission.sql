-- Restore the landlord's own payout-request capability after the payout
-- permission split. This is requester authority only; approval remains a
-- separate finance.payouts.approve capability and is never granted here.

BEGIN;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code = 'landlord.finance.payout.request'
WHERE r.name = 'landlord'
ON CONFLICT DO NOTHING;

DO $assert$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.role_permissions rp
    JOIN public.roles r ON r.id = rp.role_id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE r.name = 'landlord'
      AND p.code = 'landlord.finance.payout.request'
  ) THEN
    RAISE EXCEPTION 'Landlord payout-request permission was not restored';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.role_permissions rp
    JOIN public.roles r ON r.id = rp.role_id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE r.name = 'landlord'
      AND p.code = 'finance.payouts.approve'
  ) THEN
    RAISE EXCEPTION 'Landlord must not receive payout approval authority';
  END IF;
END
$assert$;

COMMIT;
