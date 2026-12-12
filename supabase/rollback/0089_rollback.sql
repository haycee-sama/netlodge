-- ============================================================================
-- Phase 3 / Migration 0089 — ROLLBACK
-- ============================================================================
-- Restores the original (no-limit) state of avatars and message-attachments
-- buckets.
-- ============================================================================

UPDATE storage.buckets
  SET file_size_limit = NULL, allowed_mime_types = NULL
  WHERE id = 'avatars';

UPDATE storage.buckets
  SET file_size_limit = NULL, allowed_mime_types = NULL
  WHERE id = 'message-attachments';
