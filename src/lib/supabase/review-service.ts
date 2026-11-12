/**
 * Reviews service — student submits reviews, landlord responds.
 * Migration 0024_property_reviews.sql already created the table.
 *
 * This module is server-only — it uses the SSR cookie-aware client
 * from @/lib/supabase/server so that auth.getUser() can read the
 * session cookie when called from API route handlers.
 */

import { createClient } from "@/lib/supabase/server";

export interface Review {
  id: string;
  booking_id: string;
  property_id: string;
  student_id: string;
  landlord_id: string;
  overall_rating: number;
  cleanliness_rating: number | null;
  location_rating: number | null;
  value_rating: number | null;
  title: string;
  body: string | null;
  landlord_response: string | null;
  landlord_response_at: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface SubmitReviewInput {
  bookingId: string;
  overallRating: number;
  cleanlinessRating?: number;
  locationRating?: number;
  valueRating?: number;
  title: string;
  body?: string;
}

export async function submitReview(input: SubmitReviewInput): Promise<{ success: boolean; error?: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Not authenticated" };

  if (input.overallRating < 1 || input.overallRating > 5) {
    return { success: false, error: "Overall rating must be 1-5" };
  }
  if (!input.title || input.title.trim().length < 3 || input.title.trim().length > 200) {
    return { success: false, error: "Title must be 3-200 characters" };
  }

  // Load booking to get property_id + landlord_id + verify ownership
  const { data: booking, error: bookingError } = await supabase
    .from("bookings")
    .select(`
      id, student_id, status,
      rentable_units!inner ( property_id ),
      properties!inner ( landlord_id )
    `)
    .eq("id", input.bookingId)
    .single();

  if (bookingError || !booking) {
    return { success: false, error: "Booking not found" };
  }

  if (booking.student_id !== user.id) {
    return { success: false, error: "You can only review your own bookings" };
  }

  if (!["completed", "active"].includes(booking.status)) {
    return { success: false, error: "You can only review completed or active bookings" };
  }

  // Check for existing review
  const { data: existing } = await supabase
    .from("reviews")
    .select("id")
    .eq("booking_id", input.bookingId)
    .eq("student_id", user.id)
    .limit(1);

  if (existing && existing.length > 0) {
    return { success: false, error: "You have already reviewed this booking" };
  }

  const propertyId = (booking.rentable_units as any)?.property_id;
  const landlordId = (booking.properties as any)?.landlord_id;

  if (!propertyId || !landlordId) {
    return { success: false, error: "Could not resolve property/landlord" };
  }

  const { error } = await supabase.from("reviews").insert({
    booking_id: input.bookingId,
    property_id: propertyId,
    student_id: user.id,
    landlord_id: landlordId,
    overall_rating: input.overallRating,
    cleanliness_rating: input.cleanlinessRating ?? null,
    location_rating: input.locationRating ?? null,
    value_rating: input.valueRating ?? null,
    title: input.title.trim(),
    body: input.body?.trim() || null,
    status: "published",
  });

  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function respondToReview(reviewId: string, response: string): Promise<{ success: boolean; error?: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Not authenticated" };

  if (!response || response.trim().length < 10 || response.trim().length > 2000) {
    return { success: false, error: "Response must be 10-2000 characters" };
  }

  // Verify the caller is the landlord of the reviewed property
  const { data: review, error: reviewError } = await supabase
    .from("reviews")
    .select("landlord_id, landlord_response")
    .eq("id", reviewId)
    .single();

  if (reviewError || !review) {
    return { success: false, error: "Review not found" };
  }

  if (review.landlord_id !== user.id) {
    return { success: false, error: "Only the property owner can respond" };
  }

  if (review.landlord_response) {
    return { success: false, error: "You have already responded to this review" };
  }

  const { error } = await supabase
    .from("reviews")
    .update({
      landlord_response: response.trim(),
      landlord_response_at: new Date().toISOString(),
    })
    .eq("id", reviewId);

  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function fetchReviewsForProperty(propertyId: string): Promise<Review[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("reviews")
    .select("*")
    .eq("property_id", propertyId)
    .eq("status", "published")
    .order("created_at", { ascending: false });

  if (error) return [];
  return (data ?? []) as Review[];
}

export async function fetchReviewForBooking(bookingId: string): Promise<Review | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("reviews")
    .select("*")
    .eq("booking_id", bookingId)
    .limit(1)
    .maybeSingle();

  if (error || !data) return null;
  return data as Review;
}
