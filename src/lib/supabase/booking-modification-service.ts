/**
 * Booking modification service — request date changes on confirmed bookings.
 *
 * Server-only. All functions require authenticated Supabase session.
 */

import { createClient as createServerClient } from "@/lib/supabase/server";

export type ModificationStatus =
  | "pending_landlord_approval"
  | "approved"
  | "rejected"
  | "expired"
  | "applied";

export interface BookingModification {
  id: string;
  booking_id: string;
  student_id: string;
  original_check_in: string;
  original_check_out: string;
  requested_check_in: string;
  requested_check_out: string;
  original_amount_kobo: number;
  new_amount_kobo: number;
  price_difference_kobo: number;
  reason: string;
  status: ModificationStatus;
  submitted_at: string;
  expires_at: string;
  responded_at: string | null;
  responded_by: string | null;
  response_notes: string | null;
  applied_at: string | null;
}

export async function requestBookingModification(
  bookingId: string,
  requestedCheckIn: string,
  requestedCheckOut: string,
  reason: string,
): Promise<{ success: boolean; modificationId?: string; error?: string }> {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Not authenticated" };

  if (!reason || reason.trim().length < 10) {
    return { success: false, error: "Reason must be at least 10 characters" };
  }

  const { data, error } = await supabase.rpc("request_booking_modification", {
    p_booking_id: bookingId,
    p_requested_check_in: requestedCheckIn,
    p_requested_check_out: requestedCheckOut,
    p_reason: reason.trim(),
  });

  if (error) return { success: false, error: error.message };
  return { success: true, modificationId: data as string };
}

export async function approveBookingModification(
  modificationId: string,
  notes?: string,
): Promise<{ success: boolean; error?: string }> {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Not authenticated" };

  const { error } = await supabase.rpc("approve_booking_modification", {
    p_modification_id: modificationId,
    p_notes: notes ?? null,
  });

  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function rejectBookingModification(
  modificationId: string,
  notes: string,
): Promise<{ success: boolean; error?: string }> {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Not authenticated" };

  if (!notes || !notes.trim()) {
    return { success: false, error: "Rejection notes are required" };
  }

  const { error } = await supabase.rpc("reject_booking_modification", {
    p_modification_id: modificationId,
    p_notes: notes.trim(),
  });

  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function fetchBookingModifications(
  bookingId: string,
): Promise<BookingModification[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("booking_modifications")
    .select("*")
    .eq("booking_id", bookingId)
    .order("submitted_at", { ascending: false });

  if (error) return [];
  return (data ?? []) as BookingModification[];
}
