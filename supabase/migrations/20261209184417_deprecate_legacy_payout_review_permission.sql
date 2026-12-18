-- Retire the combined legacy payout permission after splitting read and
-- approval authority into finance.payouts.read and finance.payouts.approve.
DELETE FROM public.role_permissions rp
USING public.permissions p
WHERE rp.permission_id=p.id
  AND p.code='finance.payout.review';

UPDATE public.permissions
SET description='Deprecated; no role grants. Use finance.payouts.read for queue access and finance.payouts.approve for approval/rejection.'
WHERE code='finance.payout.review';

DO $assert$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.role_permissions rp
    JOIN public.permissions p ON p.id=rp.permission_id
    WHERE p.code='finance.payout.review'
  ) THEN
    RAISE EXCEPTION 'Legacy combined payout permission still has role grants';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.role_permissions rp
    JOIN public.permissions p ON p.id=rp.permission_id
    JOIN public.roles r ON r.id=rp.role_id
    WHERE p.code='finance.payouts.read' AND r.name='finance_admin'
  ) THEN
    RAISE EXCEPTION 'finance_admin must retain read-only payout queue access';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.role_permissions rp
    JOIN public.permissions p ON p.id=rp.permission_id
    JOIN public.roles r ON r.id=rp.role_id
    WHERE p.code='finance.payouts.approve' AND r.name='finance_admin'
  ) THEN
    RAISE EXCEPTION 'finance_admin must not receive payout approval authority';
  END IF;
END
$assert$;
