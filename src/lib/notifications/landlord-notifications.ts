/**
 * Landlord notification helpers — sends in-app + email notifications
 * to the landlord when booking-related events occur.
 *
 * Used by:
 *   - /api/paystack/webhook/route.ts (on charge.success)
 *   - /api/payments/verify/route.ts (on manual verification)
 *   - /api/paystack/chargeback-webhook/route.ts (on chargeback)
 *
 * Server-only.
 */

import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmailNotification } from "@/lib/notifications/email";
import { sendCriticalSmsToUser } from "@/lib/notifications/sms";
import { SmsTemplates } from "@/lib/notifications/sms-categories";

/**
 * Resolve the landlord for a given booking.
 * Booking → rentable_unit → property → landlord.
 */
export async function resolveLandlordForBooking(bookingId: string) {
  const adminClient = createAdminClient();
  const { data, error } = await adminClient
    .from("bookings")
    .select(`
      id,
      reference,
      student_id,
      check_in,
      check_out,
      total_kobo,
      rentable_units!inner (
        id,
        identifier,
        properties!inner (
          id,
          name,
          slug,
          landlord_id
        )
      )
    `)
    .eq("id", bookingId)
    .single();

  if (error || !data) return null;

  // Get landlord profile
  const landlordId = (data.rentable_units as any)?.properties?.landlord_id;
  if (!landlordId) return null;

  const { data: landlordProfile } = await adminClient
    .from("profiles")
    .select("id, first_name, last_name, email, phone")
    .eq("id", landlordId)
    .single();

  if (!landlordProfile) return null;

  // Get student profile (for the landlord's context)
  const { data: studentProfile } = await adminClient
    .from("profiles")
    .select("first_name, last_name, email")
    .eq("id", data.student_id)
    .single();

  return {
    landlord: landlordProfile,
    student: studentProfile,
    booking: {
      id: data.id,
      reference: data.reference,
      checkIn: data.check_in,
      checkOut: data.check_out,
      totalKobo: data.total_kobo,
    },
    property: {
      id: (data.rentable_units as any)?.properties?.id,
      name: (data.rentable_units as any)?.properties?.name,
      slug: (data.rentable_units as any)?.properties?.slug,
    },
    room: {
      id: (data.rentable_units as any)?.id,
      identifier: (data.rentable_units as any)?.identifier,
    },
  };
}

/**
 * Notify the landlord when a booking is confirmed (payment received).
 * Sends:
 *   - In-app notification (via create_notification RPC)
 *   - Email notification
 *   - SMS (critical — landlord needs to prepare the room)
 */
export async function notifyLandlordOfBookingConfirmation(bookingId: string): Promise<void> {
  try {
    const ctx = await resolveLandlordForBooking(bookingId);
    if (!ctx) {
      console.warn(`[notifyLandlord] Could not resolve landlord for booking ${bookingId}`);
      return;
    }

    const adminClient = createAdminClient();
    const amountNgn = (ctx.booking.totalKobo / 100).toLocaleString("en-NG", {
      style: "currency",
      currency: "NGN",
    });

    const checkInDate = new Date(ctx.booking.checkIn).toLocaleDateString("en-NG", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });

    const studentName = `${ctx.student?.first_name ?? ""} ${ctx.student?.last_name ?? ""}`.trim()
      || ctx.student?.email
      || "A student";

    // 1. In-app notification
    await adminClient.rpc("create_notification", {
      p_user_id: ctx.landlord.id,
      p_type: "booking_update",
      p_title: "New booking confirmed",
      p_body: `${studentName} booked ${ctx.room.identifier} at ${ctx.property.name}. Check-in: ${checkInDate}. Amount: ${amountNgn}.`,
      p_href: `/landlord/bookings/${ctx.booking.id}`,
    });

    // 2. Email notification (fire-and-forget)
    sendEmailNotification({
      userId: ctx.landlord.id,
      type: "booking_update",
      title: "New booking confirmed",
      body: `${studentName} has booked ${ctx.room.identifier} at ${ctx.property.name}.

Booking reference: ${ctx.booking.reference}
Check-in: ${checkInDate}
Check-out: ${new Date(ctx.booking.checkOut).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })}
Amount: ${amountNgn}

View booking details: /landlord/bookings/${ctx.booking.id}

Please ensure the room is prepared and ready for the student's check-in date.`,
      href: `/landlord/bookings/${ctx.booking.id}`,
    });

    // 3. SMS (critical — landlord needs to know)
    if (ctx.landlord.phone) {
      const smsResult = await sendCriticalSmsToUser(
        ctx.landlord.id,
        SmsTemplates.bookingConfirmation(
          ctx.booking.reference,
          ctx.property.name,
          amountNgn,
        ),
        "booking_confirmation",
        { bookingId: ctx.booking.id, propertyId: ctx.property.id },
      );
      if (smsResult.error) {
        console.warn(`[notifyLandlord] SMS failed for ${ctx.landlord.id}: ${smsResult.error}`);
      }
    }
  } catch (err) {
    console.error("[notifyLandlord] Error notifying landlord:", err);
    // Non-blocking — the payment is already confirmed; notification failure
    // shouldn't roll back the transaction
  }
}

/**
 * Notify the landlord when a booking is cancelled.
 */
export async function notifyLandlordOfBookingCancellation(
  bookingId: string,
  cancelledBy: "student" | "landlord" | "admin",
  reason?: string,
): Promise<void> {
  try {
    const ctx = await resolveLandlordForBooking(bookingId);
    if (!ctx) return;

    const adminClient = createAdminClient();
    const cancelledByLabel = cancelledBy === "student" ? "the student" : cancelledBy === "admin" ? "an administrator" : "you";

    // In-app notification
    await adminClient.rpc("create_notification", {
      p_user_id: ctx.landlord.id,
      p_type: "booking_update",
      p_title: "Booking cancelled",
      p_body: `Booking ${ctx.booking.reference} was cancelled by ${cancelledByLabel}.${reason ? ` Reason: ${reason}` : ""}`,
      p_href: `/landlord/bookings/${ctx.booking.id}`,
    });

    // Email
    sendEmailNotification({
      userId: ctx.landlord.id,
      type: "booking_update",
      title: "Booking cancelled",
      body: `Booking ${ctx.booking.reference} for ${ctx.room.identifier} at ${ctx.property.name} was cancelled by ${cancelledByLabel}.${reason ? `\n\nReason: ${reason}` : ""}

View booking details: /landlord/bookings/${ctx.booking.id}`,
      href: `/landlord/bookings/${ctx.booking.id}`,
    });
  } catch (err) {
    console.error("[notifyLandlord] Error notifying landlord of cancellation:", err);
  }
}

/**
 * Notify the landlord when a payout is settled.
 */
export async function notifyLandlordOfPayoutSettlement(
  landlordId: string,
  amountKobo: number,
  bankAccountLast4: string,
  payoutId: string,
): Promise<void> {
  try {
    const adminClient = createAdminClient();
    const amountNgn = (amountKobo / 100).toLocaleString("en-NG", {
      style: "currency",
      currency: "NGN",
    });

    // In-app notification
    await adminClient.rpc("create_notification", {
      p_user_id: landlordId,
      p_type: "payout_update",
      p_title: "Payout settled",
      p_body: `${amountNgn} has been settled to your bank account ending ${bankAccountLast4}.`,
      p_href: `/landlord/payouts`,
    });

    // Email
    sendEmailNotification({
      userId: landlordId,
      type: "payout_update",
      title: "Payout settled",
      body: `Your payout of ${amountNgn} has been settled to your bank account ending ${bankAccountLast4}.

View payout details: /landlord/payouts`,
      href: "/landlord/payouts",
    });

    // SMS
    await sendCriticalSmsToUser(
      landlordId,
      SmsTemplates.payoutSettlement(amountNgn, bankAccountLast4),
      "payout_settlement",
      { payoutId },
    );
  } catch (err) {
    console.error("[notifyLandlord] Error notifying landlord of payout:", err);
  }
}
