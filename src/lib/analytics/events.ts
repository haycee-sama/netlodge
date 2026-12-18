/**
 * Analytics events service — track user behavior for the conversion funnel.
 *
 * Events are anonymous (no PII). The funnel stages are:
 *   search_performed → room_viewed → hold_placed → payment_initiated → booking_confirmed
 *
 * Server-only.
 */

import { createClient as createServerClient } from "@/lib/supabase/server";

export interface TrackEventInput {
  eventName: string;
  userId?: string;
  sessionId?: string;
  properties?: Record<string, unknown>;
  userAgent?: string;
}

export async function trackEvent(input: TrackEventInput): Promise<{ success: boolean; error?: string }> {
  const supabase = await createServerClient();

  if (!input.eventName || input.eventName.length > 100) {
    return { success: false, error: "eventName is required and must be under 100 characters" };
  }

  const { error } = await supabase.from("analytics_events").insert({
    event_name: input.eventName,
    user_id: input.userId ?? null,
    session_id: input.sessionId ?? null,
    properties: input.properties ?? {},
    user_agent: input.userAgent ?? null,
  });

  if (error) return { success: false, error: "Could not record the activity right now." };
  return { success: true };
}

const FUNNEL_STAGES = [
  "search_performed",
  "room_viewed",
  "hold_placed",
  "payment_initiated",
  "booking_confirmed",
];

export interface FunnelStage {
  stage: string;
  count: number;
  conversionRate: number;
}

export interface FunnelData {
  dateRange: { from: string; to: string };
  stages: FunnelStage[];
  totalAtTop: number;
  totalAtBottom: number;
  overallConversionRate: number;
}

export async function getFunnelData(dateFrom: string, dateTo: string): Promise<FunnelData> {
  const supabase = await createServerClient();

  const stages: FunnelStage[] = [];
  let topCount = 0;

  for (let i = 0; i < FUNNEL_STAGES.length; i++) {
    const stage = FUNNEL_STAGES[i]!;
    const { count, error } = await supabase
      .from("analytics_events")
      .select("user_id, session_id", { count: "exact", head: true })
      .eq("event_name", stage)
      .gte("occurred_at", dateFrom)
      .lte("occurred_at", dateTo + "T23:59:59");

    if (error) {
      stages.push({ stage: stage.replace(/_/g, " "), count: 0, conversionRate: 0 });
      continue;
    }

    const stageCount = count ?? 0;
    if (i === 0) topCount = stageCount;
    const conversionRate = topCount > 0 ? (stageCount / topCount) * 100 : 0;

    stages.push({
      stage: stage.replace(/_/g, " "),
      count: stageCount,
      conversionRate: Math.round(conversionRate * 100) / 100,
    });
  }

  const bottomCount = stages[stages.length - 1]?.count ?? 0;
  const overallConversionRate = topCount > 0 ? Math.round((bottomCount / topCount) * 10000) / 100 : 0;

  return {
    dateRange: { from: dateFrom, to: dateTo },
    stages,
    totalAtTop: topCount,
    totalAtBottom: bottomCount,
    overallConversionRate,
  };
}

// ---------------------------------------------------------------------------
// Landlord performance benchmarking
// ---------------------------------------------------------------------------

export interface LandlordPerformanceRow {
  landlord_id: string;
  landlord_name: string;
  property_count: number;
  total_bookings: number;
  confirmed_bookings: number;
  cancelled_bookings: number;
  completed_bookings: number;
  acceptance_rate: number;
  avg_response_time_hours: number | null;
  dispute_count: number;
  dispute_rate: number;
  total_revenue_kobo: number;
  avg_rating: number | null;
}

export interface LandlordPerformanceData {
  dateRange: { from: string; to: string };
  landlords: LandlordPerformanceRow[];
  totalLandlords: number;
}

export async function getLandlordPerformance(
  dateFrom: string,
  dateTo: string,
): Promise<LandlordPerformanceData> {
  const supabase = await createServerClient();

  const { data: landlordRoles } = await supabase
    .from("user_roles")
    .select("user_id")
    .eq("role", "landlord");

  const landlordIds = landlordRoles?.map(r => r.user_id) ?? [];
  if (landlordIds.length === 0) {
    return { dateRange: { from: dateFrom, to: dateTo }, landlords: [], totalLandlords: 0 };
  }

  const { data: landlords } = await supabase
    .from("profiles")
    .select("id, first_name, last_name, email")
    .in("id", landlordIds)
    .order("first_name", { ascending: true });

  if (!landlords) {
    return { dateRange: { from: dateFrom, to: dateTo }, landlords: [], totalLandlords: 0 };
  }

  const rows: LandlordPerformanceRow[] = [];

  for (const landlord of landlords) {
    const { data: properties } = await supabase
      .from("properties")
      .select("id")
      .eq("landlord_id", landlord.id);

    const propertyIds = properties?.map(p => p.id) ?? [];
    if (propertyIds.length === 0) continue;

    const { data: bookings } = await supabase
      .from("bookings")
      .select("id, status, total_kobo, created_at")
      .in("property_id", propertyIds)
      .gte("created_at", dateFrom)
      .lte("created_at", dateTo + "T23:59:59");

    const totalBookings = bookings?.length ?? 0;
    const confirmedBookings = bookings?.filter(b =>
      ["confirmed", "active", "completed"].includes(b.status)
    ).length ?? 0;
    const cancelledBookings = bookings?.filter(b =>
      ["cancelled_by_student", "cancelled_by_landlord", "cancelled_by_admin"].includes(b.status)
    ).length ?? 0;
    const completedBookings = bookings?.filter(b => b.status === "completed").length ?? 0;
    const totalRevenue = bookings?.filter(b =>
      ["confirmed", "active", "completed"].includes(b.status)
    ).reduce((sum, b) => sum + (b.total_kobo ?? 0), 0) ?? 0;

    const { count: disputeCount } = await supabase
      .from("disputes")
      .select("id", { count: "exact", head: true })
      .eq("landlord_id", landlord.id)
      .gte("created_at", dateFrom)
      .lte("created_at", dateTo + "T23:59:59");

    const { data: reviews } = await supabase
      .from("reviews")
      .select("rating")
      .in("property_id", propertyIds)
      .eq("status", "published");

    const avgRating = reviews && reviews.length > 0
      ? reviews.reduce((sum, r) => sum + (r.rating ?? 0), 0) / reviews.length
      : null;

    rows.push({
      landlord_id: landlord.id,
      landlord_name: `${landlord.first_name} ${landlord.last_name}`.trim() || landlord.email,
      property_count: propertyIds.length,
      total_bookings: totalBookings,
      confirmed_bookings: confirmedBookings,
      cancelled_bookings: cancelledBookings,
      completed_bookings: completedBookings,
      acceptance_rate: totalBookings > 0 ? Math.round((confirmedBookings / totalBookings) * 10000) / 100 : 0,
      avg_response_time_hours: null,
      dispute_count: disputeCount ?? 0,
      dispute_rate: confirmedBookings > 0 ? Math.round(((disputeCount ?? 0) / confirmedBookings) * 10000) / 100 : 0,
      total_revenue_kobo: totalRevenue,
      avg_rating: avgRating ? Math.round(avgRating * 100) / 100 : null,
    });
  }

  rows.sort((a, b) => b.total_revenue_kobo - a.total_revenue_kobo);

  return {
    dateRange: { from: dateFrom, to: dateTo },
    landlords: rows,
    totalLandlords: rows.length,
  };
}
