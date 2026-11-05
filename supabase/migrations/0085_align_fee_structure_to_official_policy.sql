-- ===========================================================================
-- 0085_align_fee_structure_to_official_policy.sql
-- ===========================================================================
-- Aligns platform_settings to EXACTLY match the official NetLodge fee
-- structure and payment policy.
--
-- Removes duplicate keys and keys not in the official policy.
-- Renames keys for clarity.
-- Updates descriptions to match the policy document.
--
-- Official fee structure (6 fees only — no others):
--   1. Student service fee: 5.5% of rent → NetLodge (set by super_admin)
--   2. Agent fee: 10% of rent → referrer or NetLodge (set by super_admin)
--   3. Legal fee: landlord-set per property → landlord
--   4. Caution fee: landlord-set per property → landlord (refundable)
--   5. Landlord service fee: TBD → NetLodge (set by super_admin, deducted from payout)
--   6. Payout holding: 24 hours (set by super_admin)
-- ===========================================================================

-- ─── 1. Remove duplicate: booking.service_fee_rate (same as service_fee.rate) ─
delete from public.platform_settings where key = 'booking.service_fee_rate';

-- ─── 2. Remove duplicate: commission.default_rate (same as service_fee.rate) ─
delete from public.platform_settings where key = 'commission.default_rate';

-- ─── 3. Remove: acquisition_fee.rate (same as agent fee — when no referrer,
--        NetLodge gets the 10%. Same rate, beneficiary logic is in code.) ────
delete from public.platform_settings where key = 'acquisition_fee.rate';

-- ─── 4. Rename: payout.fee_percentage → landlord_service_fee.rate ──────────
delete from public.platform_settings where key = 'payout.fee_percentage';
insert into public.platform_settings (key, label, description, type, value, unit, category)
values (
  'landlord_service_fee.rate',
  'Landlord service fee rate',
  'Percentage deducted from landlord payout. To be determined. Set by super admin.',
  'number'::public.setting_type,
  '0', '%', 'commission'
) on conflict (key) do nothing;

-- ─── 5. Update descriptions to match official policy ───────────────────────
update public.platform_settings set
  label = 'Student service fee rate',
  description = '5.5% of base rent ONLY — charged to student, goes to NetLodge. Set by super admin.'
where key = 'service_fee.rate';

update public.platform_settings set
  label = 'Agent fee rate',
  description = '10% of base rent ONLY — charged to student. Goes to referrer (any user who referred the student) or NetLodge if no referrer. Renewal within same property is exempt. Set by super admin.'
where key = 'agent_commission.rate';

update public.platform_settings set
  label = 'Agent commission cooling-off period',
  description = 'Days after commission is earned before it becomes eligible for payout. Chargeback protection. Set by super admin.'
where key = 'agent_commission.cooling_off_days';

update public.platform_settings set
  label = 'Agent commission payout threshold',
  description = 'Minimum commission balance (in kobo) required before monthly payout is processed. Set by super admin.'
where key = 'agent_commission.payout_threshold_kobo';

update public.platform_settings set
  label = 'Payout holding period',
  description = 'Hours NetLodge holds funds after student payment before transferring rent to landlord. Set by super admin.'
where key = 'payout.delay_hours';

-- ─── 6. Verify: legal fee and caution fee are per-property (already on
--        rentable_units table — legal_fee_kobo, legal_fee_rate_pct,
--        caution_deposit_kobo — set by landlord, not in platform_settings) ──

NOTIFY pgrst, 'reload schema';
