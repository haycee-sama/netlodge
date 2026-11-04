-- ===========================================================================
-- 0072_fix_student_table_grants.sql
-- ===========================================================================
-- When the production database was rebuilt from scratch, the migrations
-- created tables and RLS policies but did not GRANT INSERT/UPDATE/DELETE
-- to the `authenticated` role. Only SELECT was granted.
--
-- This caused "permission denied for table X" errors for every student
-- write operation: onboarding (student_profiles), mark-as-read
-- (notifications), save property (saved_properties), send message
-- (messages), file maintenance request (maintenance_requests), etc.
--
-- This migration grants the minimum required privileges to `authenticated`
-- for every student-writable table. RLS policies still enforce row-level
-- security — these grants only allow the operation to be attempted; the
-- RLS policy decides whether the specific row is accessible.
-- ===========================================================================

-- Student profile (onboarding)
GRANT INSERT, UPDATE, SELECT ON public.student_profiles TO authenticated;

-- Notifications (mark as read)
GRANT UPDATE, SELECT, DELETE ON public.notifications TO authenticated;

-- Saved properties (save/remove favourites)
GRANT INSERT, DELETE, SELECT ON public.saved_properties TO authenticated;

-- Saved searches (save/delete searches)
GRANT INSERT, DELETE, SELECT ON public.saved_searches TO authenticated;

-- Maintenance requests (create/update)
GRANT INSERT, UPDATE, SELECT ON public.maintenance_requests TO authenticated;

-- Messages (send/read messages)
GRANT INSERT, UPDATE, SELECT ON public.messages TO authenticated;

-- Conversations (update last_message_at when sending)
GRANT UPDATE, SELECT, INSERT ON public.conversations TO authenticated;

-- Reviews (submit reviews)
GRANT INSERT, SELECT ON public.reviews TO authenticated;

-- KYC verifications (upload verification docs)
GRANT INSERT, UPDATE, SELECT ON public.kyc_verifications TO authenticated;

-- Notification preferences (push/SMS/email opt-in)
GRANT INSERT, UPDATE, SELECT ON public.notification_preferences TO authenticated;

-- Move-in/out records (record move-in/out with photos)
GRANT INSERT, SELECT ON public.move_in_out_records TO authenticated;

-- Booking modifications (request date changes — restricted to super_admin
-- via API, but the table grant is needed for the RPC to work)
GRANT INSERT, SELECT ON public.booking_modifications TO authenticated;

-- Disputes (file dispute — goes through admin API but uses user session)
GRANT INSERT, SELECT ON public.disputes TO authenticated;

-- Consent records (NDPA consent — through RPC but RPC uses SECURITY DEFINER)
-- These are accessed via grant_consent/withdraw_consent RPCs which run as
-- postgres, so authenticated doesn't need direct grants. But the settings
-- page reads consent_records directly via the server client.
GRANT SELECT ON public.consent_records TO authenticated;

-- DSAR requests (read own DSAR history)
GRANT SELECT ON public.dsar_requests TO authenticated;

-- Account deletion requests (read own deletion status)
GRANT SELECT ON public.account_deletion_requests TO authenticated;

-- Support tickets (create/reply/close — through RPCs but also direct reads)
GRANT SELECT, INSERT, UPDATE ON public.support_tickets TO authenticated;

-- Ticket messages (student reads messages)
GRANT SELECT ON public.ticket_messages TO authenticated;

-- Bookings (students read their own bookings; INSERT is via create_booking RPC
-- which is SECURITY DEFINER, but students need SELECT for the bookings list)
GRANT SELECT, UPDATE ON public.bookings TO authenticated;

-- Payments (students read their own payments; INSERT is via API route)
GRANT SELECT ON public.payments TO authenticated;

-- Properties (students read verified properties via public_properties view,
-- but also need SELECT on the base table for some joins)
GRANT SELECT ON public.properties TO authenticated;

-- Rentable units (students read available rooms)
GRANT SELECT ON public.rentable_units TO authenticated;

-- Floors (students read floors when viewing properties)
GRANT SELECT ON public.floors TO authenticated;

-- Property images (students view property images)
GRANT SELECT ON public.property_images TO authenticated;

-- Property facilities (students view facilities)
GRANT SELECT ON public.property_facilities TO authenticated;

-- Universities (students select university during onboarding)
GRANT SELECT ON public.universities TO authenticated;

-- Neighbourhoods (students view neighbourhoods in search)
GRANT SELECT ON public.neighbourhoods TO authenticated;

-- Profiles (students read/update their own profile)
GRANT SELECT, UPDATE ON public.profiles TO authenticated;

-- User roles (students read their own roles)
GRANT SELECT ON public.user_roles TO authenticated;

-- Booking status history (students read booking history)
GRANT SELECT ON public.booking_status_history TO authenticated;

-- Platform settings (students read fee config for pricing display)
GRANT SELECT ON public.platform_settings TO authenticated;

-- Landlord bank accounts (students don't access this directly, but the
-- schedule_payout_for_payment RPC uses SECURITY DEFINER so no grant needed)
-- No grant needed here.

-- Push subscriptions (students manage their own push subscriptions)
GRANT INSERT, DELETE, SELECT ON public.push_subscriptions TO authenticated;

-- Login events (students read their own login history)
GRANT SELECT ON public.login_events TO authenticated;

-- Analytics events (fire-and-forget tracking — anon also needs INSERT)
GRANT INSERT ON public.analytics_events TO authenticated;
GRANT INSERT ON public.analytics_events TO anon;

-- Referral clicks (anonymous users record clicks)
GRANT INSERT ON public.referral_clicks TO authenticated;
GRANT INSERT ON public.referral_clicks TO anon;

-- Refresh PostgREST schema cache so the new grants take effect immediately
NOTIFY pgrst, 'reload schema';
