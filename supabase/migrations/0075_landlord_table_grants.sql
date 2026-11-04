-- ===========================================================================
-- 0075_landlord_table_grants.sql
-- ===========================================================================
-- Same issue as 0072 but for landlord-writable tables. The migrations
-- created tables and RLS policies but only granted SELECT to 'authenticated'.
-- INSERT/UPDATE/DELETE are missing — landlords can't create properties,
-- edit rooms, upload images, save profiles, etc.
--
-- This migration grants the minimum required privileges to 'authenticated'
-- for every landlord-writable table. RLS policies still enforce row-level
-- security — a landlord can only modify their own properties/rooms/etc.
-- ===========================================================================

-- Property management
GRANT INSERT, UPDATE, SELECT ON public.properties TO authenticated;
GRANT INSERT, DELETE, SELECT ON public.property_facilities TO authenticated;
GRANT INSERT, DELETE, SELECT ON public.property_rules TO authenticated;
GRANT INSERT, DELETE, SELECT ON public.property_images TO authenticated;

-- Floors
GRANT INSERT, UPDATE, DELETE, SELECT ON public.floors TO authenticated;

-- Rentable units (rooms)
GRANT INSERT, UPDATE, DELETE, SELECT ON public.rentable_units TO authenticated;
GRANT INSERT, DELETE, SELECT ON public.unit_facilities TO authenticated;
GRANT INSERT, DELETE, SELECT ON public.unit_images TO authenticated;
GRANT INSERT, DELETE, SELECT ON public.additional_charges TO authenticated;

-- Verification
GRANT INSERT, SELECT ON public.verification_evidence TO authenticated;
GRANT SELECT ON public.verification_cases TO authenticated;

-- Staff assignments (landlord reads their own, inserts via API)
GRANT SELECT ON public.property_assignments TO authenticated;

-- Landlord profiles (business profile)
GRANT INSERT, UPDATE, SELECT ON public.landlord_profiles TO authenticated;

-- Landlord bank accounts (managed via API with server client, but
-- the payouts page reads directly from the browser client)
GRANT SELECT, INSERT, UPDATE ON public.landlord_bank_accounts TO authenticated;

-- Payouts (landlord reads their own)
GRANT SELECT ON public.payouts TO authenticated;

-- Bookings (landlord reads their own; updates via RPCs)
GRANT SELECT, UPDATE ON public.bookings TO authenticated;

-- Payments (landlord reads payments for their properties)
GRANT SELECT ON public.payments TO authenticated;

-- Reviews (landlord reads reviews for their properties, responds via API)
GRANT SELECT ON public.reviews TO authenticated;

-- Refund components (landlord reads)
GRANT SELECT ON public.refund_components TO authenticated;

-- Booking modifications (landlord reads, approves/rejects via RPC)
GRANT SELECT ON public.booking_modifications TO authenticated;

-- Move-in/out records (landlord reads)
GRANT SELECT ON public.move_in_out_records TO authenticated;

-- Booking status history (landlord reads)
GRANT SELECT ON public.booking_status_history TO authenticated;

-- Agent commissions (landlord reads commissions on their bookings)
GRANT SELECT ON public.agent_commissions TO authenticated;

-- Refresh PostgREST schema cache
NOTIFY pgrst, 'reload schema';
