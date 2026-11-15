"use client";

import { createClient } from "@/lib/supabase/client";
import type { PaymentStatus } from "@/lib/types";

export interface PaymentWithBooking {
  id: string;
  reference: string;
  gateway_reference: string | null;
  booking_id: string;
  student_id: string;
  amount_kobo: number;
  fee_kobo: number;
  net_kobo: number;
  currency: string;
  channel: string;
  /**
   * Payment status as returned by the database `payment_attempts.status`
   * enum: "initialized" | "pending" | "processing" | "success" | "failed"
   * | "abandoned" | "reversed". Typed as string because the legacy
   * PaymentStatus union in lib/types doesn't match the DB enum exactly
   * (e.g., DB uses "success", TS type uses "successful").
   */
  status: string;
  confirmed_by_backend: boolean;
  initiated_at: string;
  confirmed_at: string | null;
  failure_reason: string | null;
  receipt_url: string | null;
  bookings?: {
    id: string;
    reference: string;
    property_id: string;
    check_in: string | null;
    check_out: string | null;
    base_rent_kobo: number | null;
    caution_deposit_kobo: number | null;
    service_fee_kobo: number | null;
    total_kobo: number | null;
    rentable_units?: {
      id: string;
      identifier: string;
    };
    properties?: {
      id: string;
      name: string;
      slug: string;
      public_address_line: string | null;
      landlord_id?: string;
    };
  };
}

export interface LandlordPaymentWithRelations extends PaymentWithBooking {
  // Inherits bookings type from PaymentWithBooking (includes all fields).
  // Landlord queries also include landlord_id on properties.
}

export interface ServiceResult<T> {
  data: T | null;
  error: string | null;
}

/**
 * List payments for the currently authenticated student.
 *
 * The underlying table is `payment_attempts` (NOT `payments` — that table
 * doesn't exist in the schema). RLS restricts to rows where
 * `payment_attempts.student_id = auth.uid()`. Fields not present on the
 * table (`fee_kobo`, `net_kobo`, `gateway_reference`, `channel`,
 * `confirmed_at`) are synthesised from provider_response or defaulted.
 */
export async function fetchStudentPayments(): Promise<ServiceResult<PaymentWithBooking[]>> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("payment_attempts")
      .select(`
        id, reference, status, amount_kobo, currency,
        provider_response, provider_verified_at, failure_reason,
        created_at, updated_at, booking_id, student_id,
        bookings (
          id, reference,
          check_in_date, check_out_date,
          booking_cost_breakdowns ( rent_kobo, caution_fee_kobo, service_fee_kobo, total_kobo ),
          booking_items ( unit_id, unit_name_snapshot ),
          properties ( id, name, slug, public_address_line, address, city )
        )
      `)
      .order("created_at", { ascending: false });

    if (error) {
      return { data: null, error: error.message };
    }

    const mapped: PaymentWithBooking[] = (data ?? []).map(mapPaymentAttemptRow);
    return { data: mapped, error: null };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : "Failed to fetch payments",
    };
  }
}

/**
 * Fetch a single payment attempt by id, scoped to the currently authenticated
 * student via RLS (payment_attempts has a `student_id` column and an RLS
 * policy that restricts reads to the owning student).
 *
 * Used by the per-payment receipt endpoint so a student can regenerate a
 * receipt for a specific past payment without reloading the whole list.
 */
export async function fetchStudentPaymentById(
  paymentId: string,
): Promise<ServiceResult<PaymentWithBooking>> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("payment_attempts")
      .select(`
        id, reference, status, amount_kobo, currency,
        provider_response, provider_verified_at, failure_reason,
        created_at, updated_at, booking_id, student_id,
        bookings (
          id, reference,
          check_in_date, check_out_date,
          booking_cost_breakdowns ( rent_kobo, caution_fee_kobo, service_fee_kobo, total_kobo ),
          booking_items ( unit_id, unit_name_snapshot ),
          properties ( id, name, slug, public_address_line, address, city )
        )
      `)
      .eq("id", paymentId)
      .maybeSingle();

    if (error) return { data: null, error: error.message };
    if (!data) return { data: null, error: "Payment not found" };

    return { data: mapPaymentAttemptRow(data), error: null };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : "Failed to fetch payment",
    };
  }
}

/**
 * Shared mapper from a raw payment_attempts row (with nested bookings +
 * booking_cost_breakdowns + booking_items + properties) to the
 * PaymentWithBooking shape consumed by the client-side receipt generator.
 */
function mapPaymentAttemptRow(row: any): PaymentWithBooking {
  const booking = row.bookings;
  const cost = booking?.booking_cost_breakdowns?.[0];
  const unit = booking?.booking_items?.[0];
  const property = booking?.properties;
  const providerResponse = row.provider_response as any;
  return {
    id: row.id,
    reference: row.reference,
    gateway_reference: providerResponse?.data?.reference ?? providerResponse?.reference ?? null,
    booking_id: row.booking_id,
    student_id: row.student_id,
    amount_kobo: row.amount_kobo,
    fee_kobo: 0,
    net_kobo: row.amount_kobo,
    currency: row.currency ?? "NGN",
    channel: providerResponse?.data?.channel ?? providerResponse?.channel ?? "card",
    status: row.status,
    confirmed_by_backend: row.provider_verified_at != null,
    initiated_at: row.created_at,
    confirmed_at: row.provider_verified_at,
    failure_reason: row.failure_reason,
    receipt_url: null,
    bookings: booking
      ? {
          id: booking.id,
          reference: booking.reference,
          property_id: property?.id ?? "",
          check_in: booking.check_in_date,
          check_out: booking.check_out_date,
          base_rent_kobo: cost?.rent_kobo ?? null,
          caution_deposit_kobo: cost?.caution_fee_kobo ?? null,
          service_fee_kobo: cost?.service_fee_kobo ?? null,
          total_kobo: cost?.total_kobo ?? null,
          rentable_units: unit ? { id: unit.unit_id, identifier: unit.unit_name_snapshot } : undefined,
          properties: property
            ? {
                id: property.id,
                name: property.name,
                slug: property.slug,
                public_address_line: property.public_address_line ?? property.address ?? property.city ?? null,
              }
            : undefined,
        }
      : undefined,
  };
}

/**
 * List payments across all properties owned by the currently authenticated landlord.
 * RLS allows landlords to read payment_attempts where the booking's property is owned by auth.uid().
 */
export async function fetchLandlordPayments(): Promise<ServiceResult<LandlordPaymentWithRelations[]>> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("payment_attempts")
      .select(`
        id, reference, status, amount_kobo, currency,
        provider_response, provider_verified_at, failure_reason,
        created_at, updated_at, booking_id,
        bookings (
          id, reference,
          properties ( id, name, slug )
        )
      `)
      .order("created_at", { ascending: false });

    if (error) {
      return { data: null, error: error.message };
    }

    const mapped: LandlordPaymentWithRelations[] = (data ?? []).map((row: any) => {
      const booking = row.bookings;
      const property = booking?.properties;
      const providerResponse = row.provider_response as any;
      return {
        id: row.id,
        reference: row.reference,
        gateway_reference: providerResponse?.data?.reference ?? providerResponse?.reference ?? null,
        booking_id: row.booking_id,
        student_id: row.student_id ?? "",
        amount_kobo: row.amount_kobo,
        fee_kobo: 0,
        net_kobo: row.amount_kobo,
        currency: row.currency ?? "NGN",
        channel: providerResponse?.data?.channel ?? providerResponse?.channel ?? "card",
        status: row.status,
        confirmed_by_backend: row.provider_verified_at != null,
        initiated_at: row.created_at,
        confirmed_at: row.provider_verified_at,
        failure_reason: row.failure_reason,
        receipt_url: null,
        bookings: booking
          ? {
              id: booking.id,
              reference: booking.reference,
              property_id: property?.id ?? "",
              check_in: null,
              check_out: null,
              base_rent_kobo: null,
              caution_deposit_kobo: null,
              service_fee_kobo: null,
              total_kobo: null,
              properties: property
                ? { id: property.id, name: property.name, slug: property.slug, public_address_line: null, landlord_id: property.landlord_id }
                : undefined,
            }
          : undefined,
      };
    });

    return { data: mapped, error: null };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : "Failed to fetch landlord payments",
    };
  }
}
