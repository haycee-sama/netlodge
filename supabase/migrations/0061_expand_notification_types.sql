-- ===========================================================================
-- 0061_expand_notification_types.sql
--
-- Expands the notification_type enum to support all event types used by
-- the centralized notify() service. Without this migration, calling
-- create_notification with types like 'payout_update' or 'security_alert'
-- would fail with "invalid input value for enum notification_type".
--
-- Also adds columns for richer notification metadata.
-- ===========================================================================

-- Step 1: Add missing enum values
-- PostgreSQL allows adding values to an existing enum with ALTER TYPE ADD VALUE
-- These are safe, backward-compatible additions — existing values are preserved.
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'payout_update';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'dispute_update';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'security_alert';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'maintenance_update';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'delegation_update';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'property_update';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'review_update';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'support_update';

-- Step 2: Add columns for richer notification metadata
ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS actor_user_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS category text DEFAULT 'informational',
  ADD COLUMN IF NOT EXISTS entity_type text,
  ADD COLUMN IF NOT EXISTS entity_id text,
  ADD COLUMN IF NOT EXISTS metadata jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS read_at timestamptz,
  ADD COLUMN IF NOT EXISTS expires_at timestamptz;

-- Step 3: Indexes for new columns
CREATE INDEX IF NOT EXISTS idx_notifications_entity
  ON notifications(entity_type, entity_id);

CREATE INDEX IF NOT EXISTS idx_notifications_expires
  ON notifications(expires_at) WHERE expires_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_actor
  ON notifications(actor_user_id);

CREATE INDEX IF NOT EXISTS idx_notifications_category
  ON notifications(category);

-- Step 4: Expand notification_preferences
ALTER TABLE notification_preferences
  ADD COLUMN IF NOT EXISTS booking_notifications boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS payment_notifications boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS verification_notifications boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS property_notifications boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS messaging_notifications boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS marketing_notifications boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS digest_frequency text DEFAULT 'instant';

-- Step 5: Update create_notification RPC to accept the new columns
-- The existing RPC signature doesn't change — it still accepts
-- (p_user_id, p_type, p_title, p_body, p_href) — the new columns
-- default to NULL/'informational'/NULL/NULL/'{}'/NULL which is fine.
-- The notify() service in TypeScript creates notifications via this RPC
-- and doesn't pass the new columns (they're set via direct insert if needed).
-- This preserves backward compatibility.

-- Step 6: RLS on new columns (notifications table already has RLS)
-- The new columns inherit the existing RLS policies — no additional policies needed.
-- actor_user_id references profiles(id), which is already accessible.
-- metadata is jsonb — ensure it doesn't store private data (enforced in app code).

-- Audit log
INSERT INTO public.audit_logs (
  actor_id, actor_email, actor_role, category, action,
  resource_type, resource_id, summary, severity
) VALUES (
  NULL, 'system@netlodge', 'super_admin'::public.user_role,
  'security'::public.audit_category, 'migration.applied',
  'migration', '0061_expand_notification_types.sql',
  'Expanded notification_type enum with 8 new values (payout_update, dispute_update, security_alert, maintenance_update, delegation_update, property_update, review_update, support_update). Added columns: actor_user_id, category, entity_type, entity_id, metadata, read_at, expires_at. Expanded notification_preferences with per-category toggles.',
  'warning'::public.audit_severity
);
