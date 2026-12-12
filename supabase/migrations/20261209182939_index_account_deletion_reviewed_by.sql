-- Index the reviewer foreign key so account-deletion review joins and
-- profile deletion/update checks do not require a full table scan.
CREATE INDEX IF NOT EXISTS idx_account_deletion_requests_reviewed_by
  ON public.account_deletion_requests (reviewed_by);

DO $assert$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_index i
    JOIN pg_class t ON t.oid = i.indrelid
    JOIN pg_class x ON x.oid = i.indexrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'account_deletion_requests'
      AND x.relname = 'idx_account_deletion_requests_reviewed_by'
      AND i.indisvalid
      AND i.indisready
  ) THEN
    RAISE EXCEPTION 'account deletion reviewed_by index was not created';
  END IF;
END
$assert$;
