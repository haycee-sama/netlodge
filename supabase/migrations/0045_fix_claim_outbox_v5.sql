-- ===========================================================================
-- NetLodge — Migration 0045: Superseded by 0046 (no-op)
-- ===========================================================================
-- This migration attempted to use CREATE OR REPLACE to change the return type
-- of claim_outbox_events, but PostgreSQL does not allow changing return types
-- via CREATE OR REPLACE. Migration 0046 uses DROP + CREATE instead.
-- This file is retained as a no-op for migration history consistency.
-- ===========================================================================
select 1;
