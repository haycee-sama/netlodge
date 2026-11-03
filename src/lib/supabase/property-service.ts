"use client";

import { createClient } from "@/lib/supabase/client";
import type { Database } from "@/lib/supabase/database.types";

type SupabaseClient = ReturnType<typeof createClient>;

export interface PropertyWithRelations {
  id: string;
  slug: string;
  landlord_id?: string;
  name: string;
  description: string;
  type: string;
  status: string;
  verification_status: string;
  city: string;
  state: string;
  neighbourhood_id: string | null;
  university_id: string | null;
  public_address_line: string;
  private_address_line?: string;
  latitude?: number | null;
  longitude?: number | null;
  total_floors: number;
  total_units: number;
  available_units?: number;
  occupied_units?: number;
  held_units?: number;
  price_from_kobo: number;
  /**
   * Maximum room price in kobo. Populated by the refresh_property_counters
   * trigger (migration 0055/0056). When equal to price_from_kobo, all rooms
   * are the same price and the UI shows a singular price. When different,
   * the UI shows a range "₦min – ₦max".
   */
  price_to_kobo?: number;
  created_at: string;
  updated_at: string;
  property_images?: { id: string; public_url: string | null; storage_path: string; alt_text: string; position: number }[];
  property_facilities?: { facility: string }[];
  universities?: { id: string; name: string; short_name: string; slug: string } | null;
  neighbourhoods?: { id: string; name: string; slug: string } | null;
}

export interface RentableUnitWithRelations {
  id: string;
  identifier: string;
  slug: string | null;
  property_id: string;
  floor_id: string | null;
  unit_type: string;
  status: string;
  capacity: number;
  bedrooms: number;
  bathrooms: number;
  has_balcony: boolean;
  has_window: boolean;
  size_sqm: number | null;
  furnishing: string;
  representative_images_only: boolean;
  annual_rent_kobo: number;
  rental_period: string;
  caution_deposit_kobo: number | null;
  available_from: string | null;
  available_to: string | null;
  booking_terms: string | null;
  created_at: string;
  updated_at: string;
  unit_facilities?: { facility: string }[];
  unit_images?: { id: string; public_url: string | null; storage_path: string; alt_text: string; position: number }[];
  additional_charges?: { id: string; label: string; amount_kobo: number; frequency: string }[];
  floors?: { id: string; label: string; level: number } | null;
}

export interface FloorWithCounts {
  id: string;
  property_id: string;
  label: string;
  level: number;
  description: string | null;
  default_price_kobo: number | null;
  position: number;
  created_at: string;
  updated_at: string;
  room_count?: number;
  available_count?: number;
}

export interface ServiceResult<T> {
  data: T | null;
  error: string | null;
}

/**
 * Fetch published/verified properties with images, facilities, university and neighbourhood.
 * Supports search, university filter, neighbourhood filter, price range, and pagination.
 */
export async function fetchProperties(params: {
  q?: string;
  universityId?: string;
  neighbourhoodId?: string;
  minPriceKobo?: number;
  maxPriceKobo?: number;
  unitTypes?: string[];
  facilities?: string[];
  sortBy?: string;
  page?: number;
  pageSize?: number;
}): Promise<ServiceResult<{ items: PropertyWithRelations[]; total: number }>> {
  try {
    const supabase = createClient();
    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 12;
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    let query = supabase
      .from("public_properties")
      .select(`id, slug, name, description, type, status, verification_status, city, state, neighbourhood_id, university_id, public_address_line, price_from_kobo, total_floors, total_units, created_at, updated_at, property_images(id, storage_path, public_url, alt_text, position), property_facilities(facility), universities(id, name, short_name, slug), neighbourhoods(id, name, slug)`, { count: "exact" })
      .eq("status", "verified")
      .eq("verification_status", "approved");

    if (params.q) {
      query = query.or(`name.ilike.%${params.q}%,description.ilike.%${params.q}%,public_address_line.ilike.%${params.q}%,city.ilike.%${params.q}%`);
    }
    if (params.universityId) {
      query = query.eq("university_id", params.universityId);
    }
    if (params.neighbourhoodId) {
      query = query.eq("neighbourhood_id", params.neighbourhoodId);
    }
    if (params.minPriceKobo !== undefined) {
      query = query.gte("price_from_kobo", params.minPriceKobo);
    }
    if (params.maxPriceKobo !== undefined) {
      query = query.lte("price_from_kobo", params.maxPriceKobo);
    }
    if (params.unitTypes && params.unitTypes.length > 0) {
      query = query.in("type", params.unitTypes);
    }

    // Apply sorting before pagination
    if (params.sortBy === "price_asc") {
      query = query.order("price_from_kobo", { ascending: true });
    } else if (params.sortBy === "price_desc") {
      query = query.order("price_from_kobo", { ascending: false });
    } else if (params.sortBy === "newest") {
      query = query.order("created_at", { ascending: false });
    } else {
      query = query.order("created_at", { ascending: false });
    }

    query = query.range(from, to);

    const { data, error, count } = await query;

    if (error) {
      return { data: null, error: error.message };
    }

    // Client-side facility filtering (Supabase doesn't support filtering
    // on nested array columns directly). This is a temporary approach —
    // for production, use an RPC or a filter on property_facilities.
    let items = data as unknown as PropertyWithRelations[];
    if (params.facilities && params.facilities.length > 0) {
      items = items.filter((p) => {
        const propFacilities = (p.property_facilities ?? []).map((f: any) => f.facility);
        return params.facilities!.every((f) => propFacilities.includes(f));
      });
    }

    return { data: { items, total: count ?? 0 }, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch properties" };
  }
}

/**
 * Fetch a single property by slug with full details.
 */
export async function fetchPropertyBySlug(slug: string): Promise<ServiceResult<PropertyWithRelations>> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("public_properties")
      .select(`id, slug, name, description, type, status, verification_status, city, state, neighbourhood_id, university_id, public_address_line, price_from_kobo, total_floors, total_units, created_at, updated_at, property_images(id, storage_path, public_url, alt_text, position), property_facilities(facility), universities(id, name, short_name, slug), neighbourhoods(id, name, slug)`)
      .eq("slug", slug)
      .single();

    if (error) {
      return { data: null, error: error.message };
    }

    return { data: data as unknown as PropertyWithRelations, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch property" };
  }
}

/**
 * Fetch floors for a property.
 */
export async function fetchFloors(propertyId: string): Promise<ServiceResult<FloorWithCounts[]>> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("floors")
      .select("*")
      .eq("property_id", propertyId)
      .order("level", { ascending: true });

    if (error) {
      return { data: null, error: error.message };
    }

    // Get room counts per floor
    const floors = data as FloorWithCounts[];
    for (const floor of floors) {
      const { count: total } = await supabase
        .from("rentable_units")
        .select("*", { count: "exact", head: true })
        .eq("floor_id", floor.id);
      const { count: available } = await supabase
        .from("rentable_units")
        .select("*", { count: "exact", head: true })
        .eq("floor_id", floor.id)
        .eq("status", "available");
      floor.room_count = total ?? 0;
      floor.available_count = available ?? 0;
    }

    return { data: floors, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch floors" };
  }
}

/**
 * Fetch rentable units for a property (optionally filtered by floor).
 */
export async function fetchRentableUnits(params: {
  propertyId: string;
  floorId?: string;
  status?: string;
}): Promise<ServiceResult<RentableUnitWithRelations[]>> {
  try {
    const supabase = createClient();
    let query = supabase
      .from("rentable_units")
      .select(`
        *,
        unit_facilities(facility),
        unit_images(*),
        additional_charges(*),
        floors(id, label, level)
      `)
      .eq("property_id", params.propertyId)
      .order("identifier", { ascending: true });

    if (params.floorId) {
      query = query.eq("floor_id", params.floorId);
    }
    if (params.status) {
      query = query.eq("status", params.status);
    }

    const { data, error } = await query;

    if (error) {
      return { data: null, error: error.message };
    }

    return { data: data as RentableUnitWithRelations[], error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch rooms" };
  }
}

/**
 * Fetch a single rentable unit by ID with full details.
 */
export async function fetchRentableUnitById(id: string): Promise<ServiceResult<RentableUnitWithRelations>> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("rentable_units")
      .select(`
        *,
        unit_facilities(facility),
        unit_images(*),
        additional_charges(*),
        floors(id, label, level)
      `)
      .eq("id", id)
      .single();

    if (error) {
      return { data: null, error: error.message };
    }

    return { data: data as RentableUnitWithRelations, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch room" };
  }
}

/**
 * Fetch universities for dropdowns/filters.
 */
export async function fetchUniversities(): Promise<ServiceResult<{ id: string; name: string; short_name: string; slug: string; city: string; state: string }[]>> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("universities")
      .select("id, name, short_name, slug, city, state")
      .eq("active", true)
      .order("name");

    if (error) {
      return { data: null, error: error.message };
    }

    return { data, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch universities" };
  }
}

/**
 * Fetch neighbourhoods for a university.
 */
export async function fetchNeighbourhoods(universityId?: string): Promise<ServiceResult<{ id: string; name: string; slug: string; average_annual_rent_kobo: number | null }[]>> {
  try {
    const supabase = createClient();
    let query = supabase
      .from("neighbourhoods")
      .select("id, name, slug, average_annual_rent_kobo")
      .eq("active", true)
      .order("name");

    if (universityId) {
      query = query.eq("university_id", universityId);
    }

    const { data, error } = await query;

    if (error) {
      return { data: null, error: error.message };
    }

    return { data, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch neighbourhoods" };
  }
}

/**
 * Booking pricing preview — the authoritative server-side cost breakdown.
 *
 * This calls the get_booking_pricing() SECURITY DEFINER function which reads
 * the unit's annual rent, caution deposit, sums additional charges, and reads
 * the service-fee rate from platform_settings. The booking UI uses this to
 * display the cost summary. The same function is called inside create_booking()
 * to compute the stored amounts, so the displayed summary and the stored
 * booking total can never diverge.
 *
 * The function takes only the unit id. The rental period is read from the
 * unit's configured rental_period column. create_booking() validates that
 * the requested period matches the unit's configured period and supports
 * annual, quarterly, and semester periods.
 *
 * Returns integer kobo amounts (service_fee_rate_pct is a numeric percentage).
 */
export async function getBookingPricing(params: {
  unitId: string;
}): Promise<ServiceResult<{
  baseRentKobo: number;
  additionalChargesKobo: number;
  cautionDepositKobo: number;
  serviceFeeRatePct: number;
  serviceFeeKobo: number;
  totalKobo: number;
  periodDays: number;
  rentalPeriod: string;
}>> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase.rpc("get_booking_pricing", {
      p_unit_id: params.unitId,
    });

    if (error) {
      return { data: null, error: error.message };
    }

    // RPC returns an array of rows (one row expected)
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) {
      return { data: null, error: "Pricing computation returned no result" };
    }

    return {
      data: {
        baseRentKobo: Number(row.base_rent_kobo),
        additionalChargesKobo: Number(row.additional_charges_kobo),
        cautionDepositKobo: Number(row.caution_deposit_kobo),
        serviceFeeRatePct: Number(row.service_fee_rate_pct),
        serviceFeeKobo: Number(row.service_fee_kobo),
        totalKobo: Number(row.total_kobo),
        periodDays: Number(row.period_days),
        rentalPeriod: String(row.rental_period),
      },
      error: null,
    };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch booking pricing" };
  }
}

/**
 * Create a booking using the authoritative create_booking() database function.
 *
 * This calls the SECURITY DEFINER function which:
 * - Verifies auth.uid() = student_id and the caller holds the 'student' role
 *   (CA-012 — enforced at the DB level, cannot be bypassed by direct RPC)
 * - Locks the room row (FOR UPDATE) to prevent concurrent bookings
 * - Checks room availability and overlapping bookings
 * - Computes the authoritative pricing inside the DB via get_booking_pricing()
 *   (CA-010/011 — the client cannot influence base rent, deposit, service
 *   fee, or total; all are derived from rentable_units + platform_settings)
 * - Creates the booking with 'pending_payment' status and a consistent cost
 *   snapshot that subsequent payment processing uses
 * - Marks the room as 'held' and records status history
 *
 * The student_id is passed from the authenticated session — the caller must
 * derive it from the session, not from user input. Pricing parameters are NOT
 * accepted; the server is the sole source of truth for amounts.
 */
export async function createBooking(params: {
  studentId: string;
  unitId: string;
  checkIn: string;
  checkOut: string;
  rentalPeriod: string;
}): Promise<ServiceResult<{ bookingId: string }>> {
  try {
    const supabase = createClient();

    // Defense-in-depth: the DB function enforces the same checks, but
    // performing them here gives the user a friendly error before the round
    // trip and protects against any future caller that forgets.
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return { data: null, error: "Not authenticated" };
    }
    if (user.id !== params.studentId) {
      return { data: null, error: "Student ID must match the authenticated user" };
    }
    const { data: roles } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id);
    const userRoles = (roles ?? []).map((r: any) => r.role as string);
    if (!userRoles.includes("student")) {
      return { data: null, error: "Only students can book accommodation" };
    }

    // Onboarding gate: students must complete their profile before booking.
    // This is a client-side check; the DB-level enforcement is via
    // profile_completed on the profiles table.
    const { data: profile } = await supabase
      .from("profiles")
      .select("profile_completed")
      .eq("id", user.id)
      .single();
    if (!profile?.profile_completed) {
      return { data: null, error: "Please complete your student profile before booking" };
    }

    // KYC is NOT a hard blocker for booking — students can book without
    // verification, but they're guided to complete it. The booking will
    // proceed but the landlord/VO can see the student's verification
    // status and factor it into approval. This removes friction from the
    // initial booking flow while still encouraging verification.
    //
    // The KYC status is surfaced to the student on their dashboard and
    // booking detail page via the verification status card on /student/kyc.

    // Call the database function via RPC. Only legitimate user inputs are
    // sent — no pricing. The DB computes and stores the authoritative total.
    const { data, error } = await supabase.rpc("create_booking", {
      p_student_id: params.studentId,
      p_unit_id: params.unitId,
      p_check_in: params.checkIn,
      p_check_out: params.checkOut,
      p_rental_period: params.rentalPeriod,
    });

    if (error) {
      return { data: null, error: error.message };
    }

    // The function returns the booking UUID
    if (!data) {
      return { data: null, error: "Booking creation returned no result" };
    }

    const bookingId = data as string;

    // ─── Notification: booking created ───
    // Fire-and-forget — notification failures don't affect the booking.
    // Student gets: "Your booking has been created"
    // Landlord gets: "New booking received"
    try {
      const { notify } = await import("@/lib/notifications/notify");
      const { createAdminClient } = await import("@/lib/supabase/admin");
      const admin = createAdminClient();

      // Get booking details for the notification
      const { data: booking } = await admin
        .from("bookings")
        .select(`reference, rentable_units(identifier, properties(name, slug, landlord_id))`)
        .eq("id", bookingId)
        .single();

      if (booking) {
        const ref = booking.reference;
        const room = (booking.rentable_units as any)?.identifier ?? "the room";
        const propName = (booking.rentable_units as any)?.properties?.name ?? "your property";
        const landlordId = (booking.rentable_units as any)?.properties?.landlord_id;

        // Notify student
        notify({
          recipientIds: [params.studentId],
          type: "booking_update",
          title: "Booking created",
          body: `Your booking ${ref} for ${room} at ${propName} has been created. Complete payment to confirm.`,
          href: `/student/bookings/${bookingId}`,
          category: "action_required",
          actorUserId: params.studentId,
          entityType: "booking",
          entityId: bookingId,
        });

        // Notify landlord
        if (landlordId) {
          notify({
            recipientIds: [landlordId],
            type: "booking_update",
            title: "New booking received",
            body: `A student booked ${room} at ${propName}. Booking ref: ${ref}.`,
            href: `/landlord/bookings/${bookingId}`,
            category: "action_required",
            actorUserId: params.studentId,
            entityType: "booking",
            entityId: bookingId,
          });
        }
      }
    } catch {
      // Non-fatal — booking is already created
    }

    return { data: { bookingId }, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to create booking" };
  }
}

/**
 * Fetch bookings for the current authenticated student.
 */
export async function fetchStudentBookings(studentId: string): Promise<ServiceResult<any[]>> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("bookings")
      .select(`
        *,
        rentable_units(id, identifier, unit_type, annual_rent_kobo),
        properties(id, name, slug, public_address_line)
      `)
      .eq("student_id", studentId)
      .order("created_at", { ascending: false });

    if (error) {
      return { data: null, error: error.message };
    }

    return { data, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch bookings" };
  }
}

/**
 * Cancel a booking using the cancel_booking() database function.
 * Only allowed for bookings in 'pending_payment' or 'payment_initiated' status.
 */
export async function cancelBooking(bookingId: string, reason: string): Promise<ServiceResult<null>> {
  try {
    const supabase = createClient();
    const { error } = await supabase.rpc("cancel_booking", {
      p_booking_id: bookingId,
      p_reason: reason,
    });

    if (error) {
      return { data: null, error: error.message };
    }

    // Booking cancelled — notify the student
    try {
      const { notify } = await import("@/lib/notifications/notify");
      const { createAdminClient } = await import("@/lib/supabase/admin");
      const admin = createAdminClient();
      const { data: booking } = await admin
        .from("bookings")
        .select("student_id, reference")
        .eq("id", bookingId)
        .single();
      if (booking) {
        notify({
          recipientIds: [booking.student_id],
          type: "booking_update",
          title: "Booking cancelled",
          body: `Your booking ${booking.reference} has been cancelled. The room hold has been released.`,
          href: "/student/bookings",
          category: "critical",
          entityType: "booking",
          entityId: bookingId,
        });
      }
    } catch { /* Non-fatal */ }

    return { data: null, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to cancel booking" };
  }
}
