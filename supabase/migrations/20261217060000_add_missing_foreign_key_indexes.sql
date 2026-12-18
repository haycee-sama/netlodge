-- Phase 3 database certification: cover every remaining public FK.
-- These indexes support FK enforcement, parent-row updates/deletes and joins.
-- They are additive and do not change row visibility or business semantics.

create index if not exists units_floor_property_fk_idx
  on public.units (floor_id, property_id);

create index if not exists verification_documents_reviewed_by_fk_idx
  on public.verification_documents (reviewed_by)
  where reviewed_by is not null;

create index if not exists payout_requests_executed_by_fk_idx
  on public.payout_requests (executed_by)
  where executed_by is not null;

create index if not exists refunds_processing_started_by_fk_idx
  on public.refunds (processing_started_by)
  where processing_started_by is not null;

create index if not exists property_promotions_approved_by_fk_idx
  on public.property_promotions (approved_by)
  where approved_by is not null;

create index if not exists property_promotions_created_by_fk_idx
  on public.property_promotions (created_by)
  where created_by is not null;

create index if not exists verification_document_decisions_decided_by_fk_idx
  on public.verification_document_decisions (decided_by);

create index if not exists verification_document_decisions_case_fk_idx
  on public.verification_document_decisions (verification_case_id);

create index if not exists payout_transfer_attempts_requested_by_fk_idx
  on public.payout_transfer_attempts (requested_by)
  where requested_by is not null;
