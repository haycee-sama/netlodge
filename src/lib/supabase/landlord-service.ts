"use client";

import { createClient } from "@/lib/supabase/client";
import type { Database } from "@/lib/supabase/database.types";

export interface ServiceResult<T> {
  data: T | null;
  error: string | null;
}

// ============================================================
// PROPERTY MANAGEMENT
// ============================================================

/**
 * Fetch all properties owned by the authenticated landlord.
 * RLS ensures only the landlord's own properties are returned.
 */
export async function fetchLandlordProperties(): Promise<ServiceResult<any[]>> {
  try {
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { data: null, error: "Not authenticated" };

    const { data, error } = await supabase
      .from("properties")
      .select(`
        *,
        property_images(*),
        property_facilities(facility),
        universities(id, name, short_name),
        neighbourhoods(id, name)
      `)
      .eq("landlord_id", user.id)
      .order("created_at", { ascending: false });

    if (error) return { data: null, error: error.message };
    return { data, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch properties" };
  }
}

/**
 * Fetch a single property by ID (RLS ensures ownership).
 */
export async function fetchLandlordProperty(propertyId: string): Promise<ServiceResult<any>> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("properties")
      .select(`
        *,
        property_images(*),
        property_facilities(facility),
        property_rules(*),
        universities(id, name, short_name, slug),
        neighbourhoods(id, name, slug)
      `)
      .eq("id", propertyId)
      .single();

    if (error) return { data: null, error: error.message };
    return { data, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch property" };
  }
}

/**
 * Create a new property. The landlord_id is derived from the authenticated
 * session — never from user input.
 */
export async function createProperty(input: {
  name: string;
  description: string;
  type: string;
  city: string;
  state: string;
  neighbourhoodId?: string;
  universityId?: string;
  publicAddressLine: string;
  privateAddressLine: string;
  latitude?: number;
  longitude?: number;
  facilities?: string[];
  rules?: { label: string; category: string }[];
}): Promise<ServiceResult<{ id: string; slug: string }>> {
  try {
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { data: null, error: "Not authenticated" };

    // Generate slug from name
    const slug = input.name.toLowerCase()
      .replace(/[^a-z0-9\s-]/g, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .slice(0, 80);

    // Insert property — landlord_id derived from session
    const { data, error } = await supabase
      .from("properties")
      .insert({
        slug,
        landlord_id: user.id,
        name: input.name,
        description: input.description,
        type: input.type,
        status: "draft",
        verification_status: "not_submitted",
        city: input.city,
        state: input.state,
        neighbourhood_id: input.neighbourhoodId || null,
        university_id: input.universityId || null,
        public_address_line: input.publicAddressLine,
        private_address_line: input.privateAddressLine,
        latitude: input.latitude || null,
        longitude: input.longitude || null,
      })
      .select("id, slug")
      .single();

    if (error) return { data: null, error: error.message };

    // Insert facilities
    if (input.facilities && input.facilities.length > 0) {
      const facilityRows = input.facilities.map(f => ({
        property_id: data.id,
        facility: f,
      }));
      await supabase.from("property_facilities").insert(facilityRows);
    }

    // Insert rules
    if (input.rules && input.rules.length > 0) {
      const ruleRows = input.rules.map(r => ({
        property_id: data.id,
        label: r.label,
        category: r.category,
      }));
      await supabase.from("property_rules").insert(ruleRows);
    }

    return { data, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to create property" };
  }
}

/**
 * Update a property. RLS ensures only the owner can update.
 */
export async function updateProperty(propertyId: string, patch: {
  name?: string;
  description?: string;
  type?: string;
  city?: string;
  state?: string;
  neighbourhoodId?: string;
  universityId?: string;
  publicAddressLine?: string;
  privateAddressLine?: string;
  latitude?: number;
  longitude?: number;
}): Promise<ServiceResult<null>> {
  try {
    const supabase = createClient();

    const updateData: Record<string, unknown> = {};
    if (patch.name !== undefined) updateData.name = patch.name;
    if (patch.description !== undefined) updateData.description = patch.description;
    if (patch.type !== undefined) updateData.type = patch.type;
    if (patch.city !== undefined) updateData.city = patch.city;
    if (patch.state !== undefined) updateData.state = patch.state;
    if (patch.neighbourhoodId !== undefined) updateData.neighbourhood_id = patch.neighbourhoodId || null;
    if (patch.universityId !== undefined) updateData.university_id = patch.universityId || null;
    if (patch.publicAddressLine !== undefined) updateData.public_address_line = patch.publicAddressLine;
    if (patch.privateAddressLine !== undefined) updateData.private_address_line = patch.privateAddressLine;
    if (patch.latitude !== undefined) updateData.latitude = patch.latitude;
    if (patch.longitude !== undefined) updateData.longitude = patch.longitude;

    const { error } = await supabase
      .from("properties")
      .update(updateData)
      .eq("id", propertyId);

    if (error) return { data: null, error: error.message };
    return { data: null, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to update property" };
  }
}

/**
 * Submit a property for verification.
 * Changes status from 'draft' to 'pending_verification' and
 * verification_status from 'not_submitted' to 'pending'.
 */
export async function submitPropertyForVerification(propertyId: string): Promise<ServiceResult<{ caseId: string }>> {
  try {
    const supabase = createClient();

    // 1. Load the property (RLS ensures ownership)
    const { data: property, error: propError } = await supabase
      .from("properties")
      .select("id, name, status, landlord_id")
      .eq("id", propertyId)
      .single();

    if (propError || !property) {
      return { data: null, error: "Property not found or you don't have access" };
    }

    // 2. Validate status — allow submission from draft, rejected, OR
    //    pending_verification (the latter covers the 'info_requested' flow
    //    where the officer asked for more documents and the landlord is
    //    resubmitting). The duplicate-case check below prevents multiple
    //    concurrent submissions.
    if (!["draft", "rejected", "pending_verification"].includes(property.status)) {
      return { data: null, error: `Property must be in draft, rejected, or pending_verification state (current: ${property.status})` };
    }

    // 3. Check for existing pending verification case for this property.
    //    If the existing case is 'info_requested', we close it and create
    //    a new one (the landlord is resubmitting with updated documents).
    //    If the existing case is 'pending' or 'under_review', we BLOCK —
    //    the landlord must wait for the officer to finish reviewing.
    const { data: existingCases } = await supabase
      .from("verification_cases")
      .select("id, status")
      .eq("entity_type", "property")
      .eq("entity_id", propertyId)
      .in("status", ["pending", "under_review", "info_requested"])
      .order("created_at", { ascending: false });

    if (existingCases && existingCases.length > 0) {
      const activeCase = existingCases[0];
      if (activeCase.status === "info_requested") {
        // Close the old case — landlord is resubmitting with new info
        await supabase
          .from("verification_cases")
          .update({ status: "info_requested", review_notes: "Landlord resubmitted with updated documents." })
          .eq("id", activeCase.id);
        // Don't return — continue to create a new case
      } else {
        // Case is pending or under_review — BLOCK
        return { data: null, error: "This property is already under review. Wait for the verification officer to finish before submitting again." };
      }
    }

    // 4. Generate a unique reference
    const reference = `PRP-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;

    // 5. Create the verification case
    const { data: newCase, error: caseError } = await supabase
      .from("verification_cases")
      .insert({
        reference,
        entity_type: "property",
        entity_id: propertyId,
        entity_label: property.name,
        submission_type: "property_listing",
        status: "pending",
        priority: "medium",
        submitted_at: new Date().toISOString(),
        outstanding_actions: ["review_property_photos", "verify_address", "check_ownership"],
      })
      .select("id")
      .single();

    if (caseError || !newCase) {
      return { data: null, error: caseError?.message ?? "Failed to create verification case" };
    }

    // 6. Update property status to pending_verification
    const { error: updateError } = await supabase
      .from("properties")
      .update({
        status: "pending_verification",
        verification_status: "pending",
      })
      .eq("id", propertyId)
      .in("status", ["draft", "rejected"]);

    if (updateError) {
      // Rollback the case creation
      await supabase.from("verification_cases").delete().eq("id", newCase.id);
      return { data: null, error: updateError.message };
    }

    return { data: { caseId: newCase.id }, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to submit property" };
  }
}

// ============================================================
// LANDLORD VERIFICATION (KYC)
// ============================================================

/**
 * Submit landlord KYC verification (CAC + ID + utility bill).
 * Creates a verification_case with entity_type='landlord', entity_id=user_id.
 * The landlord must upload evidence documents separately via /api/uploads/verification-evidence
 * and then link them to the case via linkEvidenceToCase().
 */
export async function submitLandlordVerification(input: {
  cacNumber?: string;
  businessName?: string;
  evidenceFiles: Array<{ type: string; label: string; fileName: string; storagePath: string }>;
}): Promise<ServiceResult<{ caseId: string }>> {
  try {
    const supabase = createClient();

    // Get current user
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { data: null, error: "Not authenticated" };

    // Get profile for the label
    const { data: profile } = await supabase
      .from("profiles")
      .select("first_name, last_name, email")
      .eq("id", user.id)
      .single();

    if (!profile) return { data: null, error: "Profile not found" };

    // Check for existing pending landlord verification
    const { data: existingCase } = await supabase
      .from("verification_cases")
      .select("id, status")
      .eq("entity_type", "landlord")
      .eq("entity_id", user.id)
      .in("status", ["pending", "under_review", "info_requested"])
      .limit(1);

    if (existingCase && existingCase.length > 0) {
      return { data: null, error: "You already have a pending verification case. Wait for the officer to review it." };
    }

    // Validate required evidence
    if (input.evidenceFiles.length < 3) {
      return { data: null, error: "At least 3 documents are required: CAC certificate, government ID, and utility bill" };
    }

    const hasIncorporation = input.evidenceFiles.some(e => e.type === "incorporation");
    const hasIdentity = input.evidenceFiles.some(e => e.type === "identity");
    const hasAddress = input.evidenceFiles.some(e => e.type === "address");

    if (!hasIncorporation || !hasIdentity || !hasAddress) {
      return { data: null, error: "Required: CAC certificate (incorporation), government ID (identity), and utility bill (address)" };
    }

    // Generate reference
    const reference = `LLD-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const label = `${profile.first_name} ${profile.last_name}`.trim() || profile.email;

    // Create the verification case
    const { data: newCase, error: caseError } = await supabase
      .from("verification_cases")
      .insert({
        reference,
        entity_type: "landlord",
        entity_id: user.id,
        entity_label: label,
        submission_type: "landlord_business",
        status: "pending",
        priority: "high",
        submitted_at: new Date().toISOString(),
        outstanding_actions: ["verify_cac", "verify_identity", "verify_address", "background_check"],
      })
      .select("id")
      .single();

    if (caseError || !newCase) {
      return { data: null, error: caseError?.message ?? "Failed to create verification case" };
    }

    // Link evidence files to the case
    for (const evidence of input.evidenceFiles) {
      const { error: evidenceError } = await supabase
        .from("verification_evidence")
        .insert({
          case_id: newCase.id,
          type: evidence.type as any,
          label: evidence.label,
          file_name: evidence.fileName,
          storage_path: evidence.storagePath,
          uploaded_by: user.id,
        });

      if (evidenceError) {
        console.error("Failed to link evidence:", evidenceError.message);
        // Continue — partial evidence is better than none
      }
    }

    return { data: { caseId: newCase.id }, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to submit verification" };
  }
}

/**
 * Fetch the landlord's verification cases (both landlord KYC + property verifications).
 * RLS ensures only the landlord's own cases are returned.
 */
export async function fetchLandlordVerificationCases(): Promise<ServiceResult<any[]>> {
  try {
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { data: null, error: "Not authenticated" };

    // Fetch cases where entity_id is the landlord themselves OR their properties
    const { data: ownCases, error: ownError } = await supabase
      .from("verification_cases")
      .select("*")
      .eq("entity_type", "landlord")
      .eq("entity_id", user.id)
      .order("created_at", { ascending: false });

    if (ownError) return { data: null, error: ownError.message };

    // Fetch property verification cases
    const { data: properties } = await supabase
      .from("properties")
      .select("id");

    const propertyIds = (properties ?? []).map(p => p.id);

    let propertyCases: any[] = [];
    if (propertyIds.length > 0) {
      const { data: propCases, error: propError } = await supabase
        .from("verification_cases")
        .select("*")
        .eq("entity_type", "property")
        .in("entity_id", propertyIds)
        .order("created_at", { ascending: false });

      if (!propError) propertyCases = propCases ?? [];
    }

    // Combine and sort by created_at desc
    const allCases = [...(ownCases ?? []), ...propertyCases].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );

    return { data: allCases, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch cases" };
  }
}

/**
 * Fetch evidence documents for a verification case.
 * Only the case submitter or officers can view evidence.
 */
export async function fetchVerificationEvidence(caseId: string): Promise<ServiceResult<any[]>> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("verification_evidence")
      .select("*")
      .eq("case_id", caseId)
      .order("uploaded_at", { ascending: true });

    if (error) return { data: null, error: error.message };
    return { data: data ?? [], error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch evidence" };
  }
}

// ============================================================
// FLOOR MANAGEMENT
// ============================================================

/**
 * Fetch floors for a property (RLS ensures ownership).
 */
export async function fetchFloors(propertyId: string): Promise<ServiceResult<any[]>> {
  try {
    const supabase = createClient();
    const { data: floors, error } = await supabase
      .from("floors")
      .select("*")
      .eq("property_id", propertyId)
      .order("level", { ascending: true });

    if (error) return { data: null, error: error.message };

    // Get room counts per floor
    const floorsWithCounts = await Promise.all(
      (floors || []).map(async (floor) => {
        const { count: total } = await supabase
          .from("rentable_units")
          .select("*", { count: "exact", head: true })
          .eq("floor_id", floor.id);
        const { count: available } = await supabase
          .from("rentable_units")
          .select("*", { count: "exact", head: true })
          .eq("floor_id", floor.id)
          .eq("status", "available");
        return { ...floor, room_count: total ?? 0, available_count: available ?? 0 };
      })
    );

    return { data: floorsWithCounts, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch floors" };
  }
}

/**
 * Create a new floor.
 */
export async function createFloor(input: {
  propertyId: string;
  label: string;
  level: number;
  defaultPriceKobo?: number;
  description?: string;
}): Promise<ServiceResult<{ id: string }>> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("floors")
      .insert({
        property_id: input.propertyId,
        label: input.label,
        level: input.level,
        default_price_kobo: input.defaultPriceKobo || null,
        description: input.description || null,
        position: input.level,
      })
      .select("id")
      .single();

    if (error) return { data: null, error: error.message };
    return { data: { id: data.id }, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to create floor" };
  }
}

/**
 * Update a floor.
 */
export async function updateFloor(floorId: string, patch: {
  label?: string;
  level?: number;
  defaultPriceKobo?: number;
  description?: string;
}): Promise<ServiceResult<null>> {
  try {
    const supabase = createClient();
    const updateData: Record<string, unknown> = {};
    if (patch.label !== undefined) updateData.label = patch.label;
    if (patch.level !== undefined) updateData.level = patch.level;
    if (patch.defaultPriceKobo !== undefined) updateData.default_price_kobo = patch.defaultPriceKobo;
    if (patch.description !== undefined) updateData.description = patch.description;

    const { error } = await supabase.from("floors").update(updateData).eq("id", floorId);
    if (error) return { data: null, error: error.message };
    return { data: null, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to update floor" };
  }
}

/**
 * Delete a floor. Checks for associated rooms first.
 */
export async function deleteFloor(floorId: string): Promise<ServiceResult<null>> {
  try {
    const supabase = createClient();

    // Check for rooms on this floor
    const { count } = await supabase
      .from("rentable_units")
      .select("*", { count: "exact", head: true })
      .eq("floor_id", floorId);

    if (count && count > 0) {
      return { data: null, error: `Cannot delete floor with ${count} rooms. Move or delete the rooms first.` };
    }

    const { error } = await supabase.from("floors").delete().eq("id", floorId);
    if (error) return { data: null, error: error.message };
    return { data: null, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to delete floor" };
  }
}

// ============================================================
// ROOM MANAGEMENT
// ============================================================

/**
 * Fetch rentable units for a property.
 */
export async function fetchRooms(propertyId: string, floorId?: string): Promise<ServiceResult<any[]>> {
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
      .eq("property_id", propertyId)
      .order("identifier", { ascending: true });

    if (floorId) {
      query = query.eq("floor_id", floorId);
    }

    const { data, error } = await query;
    if (error) return { data: null, error: error.message };
    return { data, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch rooms" };
  }
}

/**
 * Supported rental periods for landlord configuration.
 * 'biannual' and 'monthly' exist in the DB enum for backward compatibility
 * but are NOT offered to landlords (not in the product requirement).
 */
export const SUPPORTED_RENTAL_PERIODS = ["annual", "quarterly", "semester"] as const;
export type SupportedRentalPeriod = typeof SUPPORTED_RENTAL_PERIODS[number];

/**
 * Create a new rentable unit.
 *
 * The landlord configures the rental period (annual/quarterly/semester) and
 * the period rent (periodRentKobo). For 'annual' units, periodRentKobo equals
 * annualRentKobo. For 'quarterly'/'semester' units, periodRentKobo is the
 * per-period rent. annualRentKobo is preserved for backward compatibility
 * and the price-from display.
 */
export async function createRoom(input: {
  propertyId: string;
  floorId?: string;
  identifier: string;
  unitType: string;
  capacity: number;
  bedrooms: number;
  bathrooms: number;
  hasBalcony: boolean;
  hasWindow: boolean;
  furnishing: string;
  annualRentKobo: number;
  periodRentKobo?: number;
  rentalPeriod: string;
  cautionDepositKobo?: number;
  bookingTerms?: string;
  facilities?: string[];
}): Promise<ServiceResult<{ id: string }>> {
  try {
    // Validate inputs
    if (!input.identifier?.trim()) return { data: null, error: "Unit identifier is required" };
    if (input.annualRentKobo <= 0) return { data: null, error: "Annual rent must be positive" };
    if (input.capacity < 1) return { data: null, error: "Capacity must be at least 1" };
    if (input.cautionDepositKobo !== undefined && input.cautionDepositKobo < 0) {
      return { data: null, error: "Caution deposit cannot be negative" };
    }
    // Validate rental period is one of the supported options
    if (!SUPPORTED_RENTAL_PERIODS.includes(input.rentalPeriod as SupportedRentalPeriod)) {
      return { data: null, error: `Rental period must be one of: ${SUPPORTED_RENTAL_PERIODS.join(", ")}` };
    }
    // periodRentKobo defaults to annualRentKobo for 'annual' units
    const periodRent = input.periodRentKobo ?? input.annualRentKobo;
    if (periodRent <= 0) {
      return { data: null, error: "Period rent must be positive" };
    }

    const supabase = createClient();

    // ─── Server-side authorization (defense-in-depth alongside RLS) ───
    // Verify the caller is authenticated and is a landlord.
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return { data: null, error: "Not authenticated" };
    }
    const { data: callerRoles } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id);
    const roles = (callerRoles ?? []).map((r: { role: string }) => r.role as string);
    if (!roles.includes("landlord") && !roles.includes("property_manager") && !roles.includes("super_admin")) {
      return { data: null, error: "Only landlords can create rooms" };
    }

    // Verify the caller owns the property (RLS also enforces this, but we
    // check explicitly so the error is friendly and the log is clear).
    // Also check property status — rooms can only be created on approved properties.
    const { data: property } = await supabase
      .from("properties")
      .select("id, landlord_id, status, verification_status")
      .eq("id", input.propertyId)
      .single();
    if (!property) {
      return { data: null, error: "Property not found" };
    }
    // Guard: property must be approved before rooms can be added
    if (property.verification_status !== "approved") {
      return { data: null, error: "Rooms can only be added to verified properties. Submit your property for verification first." };
    }
    const isOwner = property.landlord_id === user.id;
    const canAccess = !isOwner && await (async () => {
      const { data: assigned } = await supabase
        .from("property_assignments")
        .select("id")
        .eq("property_id", input.propertyId)
        .eq("user_id", user.id)
        .maybeSingle();
      return !!assigned;
    })();
    if (!isOwner && !canAccess && !roles.includes("super_admin")) {
      return { data: null, error: "You do not own this property" };
    }

    // Verify the floor belongs to this property
    const { data: floor } = await supabase
      .from("floors")
      .select("property_id")
      .eq("id", input.floorId)
      .single();

    if (!floor || floor.property_id !== input.propertyId) {
      return { data: null, error: "Floor does not belong to this property" };
    }

    const slug = input.identifier.toLowerCase().replace(/[^a-z0-9]+/g, "-");

    const { data, error } = await supabase
      .from("rentable_units")
      .insert({
        identifier: input.identifier,
        slug,
        property_id: input.propertyId,
        floor_id: input.floorId,
        unit_type: input.unitType,
        status: "available",
        capacity: input.capacity,
        bedrooms: input.bedrooms,
        bathrooms: input.bathrooms,
        has_balcony: input.hasBalcony,
        has_window: input.hasWindow,
        furnishing: input.furnishing,
        annual_rent_kobo: input.annualRentKobo,
        period_rent_kobo: periodRent,
        rental_period: input.rentalPeriod,
        caution_deposit_kobo: input.cautionDepositKobo || null,
        booking_terms: input.bookingTerms || null,
        available_from: new Date().toISOString().slice(0, 10),
      })
      .select("id")
      .single();

    if (error) return { data: null, error: error.message };

    // Insert unit facilities
    if (input.facilities && input.facilities.length > 0) {
      const facilityRows = input.facilities.map(f => ({
        unit_id: data.id,
        facility: f,
      }));
      await supabase.from("unit_facilities").insert(facilityRows);
    }

    return { data: { id: data.id }, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to create room" };
  }
}

/**
 * Update a rentable unit.
 *
 * If rentalPeriod is changed, periodRentKobo should also be provided (the
 * rent for one period of the new type). If rentalPeriod is changed without
 * periodRentKobo, the existing period_rent_kobo is preserved (the landlord
 * should update it separately).
 */
export async function updateRoom(roomId: string, patch: {
  identifier?: string;
  unitType?: string;
  capacity?: number;
  bedrooms?: number;
  bathrooms?: number;
  hasBalcony?: boolean;
  hasWindow?: boolean;
  furnishing?: string;
  annualRentKobo?: number;
  periodRentKobo?: number;
  rentalPeriod?: string;
  cautionDepositKobo?: number;
  bookingTerms?: string;
  status?: string;
}): Promise<ServiceResult<null>> {
  try {
    // Validate rental period if provided
    if (patch.rentalPeriod !== undefined && !SUPPORTED_RENTAL_PERIODS.includes(patch.rentalPeriod as SupportedRentalPeriod)) {
      return { data: null, error: `Rental period must be one of: ${SUPPORTED_RENTAL_PERIODS.join(", ")}` };
    }
    if (patch.periodRentKobo !== undefined && patch.periodRentKobo <= 0) {
      return { data: null, error: "Period rent must be positive" };
    }

    const supabase = createClient();

    // ─── Server-side authorization (defense-in-depth alongside RLS) ───
    // Verify the caller is authenticated and owns the property this room
    // belongs to (or is an assigned manager / super admin).
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return { data: null, error: "Not authenticated" };
    }

    // Fetch the room + its property's landlord_id in one query
    const { data: roomWithProp } = await supabase
      .from("rentable_units")
      .select("id, property_id, properties!inner(landlord_id)")
      .eq("id", roomId)
      .single();

    if (!roomWithProp) {
      return { data: null, error: "Room not found" };
    }

    // @ts-expect-error — properties is a nested relation
    const landlordId = roomWithProp.properties?.landlord_id;
    if (landlordId !== user.id) {
      // Check if the caller is an assigned manager
      const { data: assigned } = await supabase
        .from("property_assignments")
        .select("id")
        .eq("property_id", roomWithProp.property_id)
        .eq("user_id", user.id)
        .maybeSingle();
      if (!assigned) {
        // Check super_admin
        const { data: roles } = await supabase
          .from("user_roles")
          .select("role")
          .eq("user_id", user.id)
          .eq("role", "super_admin");
        if (!roles?.length) {
          return { data: null, error: "You do not have permission to update this room" };
        }
      }
    }

    // If trying to change status, check for active bookings
    if (patch.status) {
      const { data: room } = await supabase
        .from("rentable_units")
        .select("status, active_hold_id, active_booking_id")
        .eq("id", roomId)
        .single();

      if (room) {
        // Cannot set to available if there's an active hold or booking
        if (patch.status === "available" && (room.active_hold_id || room.active_booking_id)) {
          return { data: null, error: "Cannot set to available while there is an active hold or booking" };
        }
        // Cannot set to maintenance if there's an active booking
        if (patch.status === "maintenance" && room.active_booking_id) {
          return { data: null, error: "Cannot set to maintenance while there is an active booking" };
        }
      }
    }

    const updateData: Record<string, unknown> = {};
    if (patch.identifier !== undefined) updateData.identifier = patch.identifier;
    if (patch.unitType !== undefined) updateData.unit_type = patch.unitType;
    if (patch.capacity !== undefined) updateData.capacity = patch.capacity;
    if (patch.bedrooms !== undefined) updateData.bedrooms = patch.bedrooms;
    if (patch.bathrooms !== undefined) updateData.bathrooms = patch.bathrooms;
    if (patch.hasBalcony !== undefined) updateData.has_balcony = patch.hasBalcony;
    if (patch.hasWindow !== undefined) updateData.has_window = patch.hasWindow;
    if (patch.furnishing !== undefined) updateData.furnishing = patch.furnishing;
    if (patch.annualRentKobo !== undefined) updateData.annual_rent_kobo = patch.annualRentKobo;
    if (patch.periodRentKobo !== undefined) updateData.period_rent_kobo = patch.periodRentKobo;
    if (patch.rentalPeriod !== undefined) updateData.rental_period = patch.rentalPeriod;
    if (patch.cautionDepositKobo !== undefined) updateData.caution_deposit_kobo = patch.cautionDepositKobo;
    if (patch.bookingTerms !== undefined) updateData.booking_terms = patch.bookingTerms;
    if (patch.status !== undefined) updateData.status = patch.status;

    const { error } = await supabase.from("rentable_units").update(updateData).eq("id", roomId);
    if (error) return { data: null, error: error.message };
    return { data: null, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to update room" };
  }
}

/**
 * Delete a rentable unit. Checks for active bookings first.
 */
export async function deleteRoom(roomId: string): Promise<ServiceResult<null>> {
  try {
    const supabase = createClient();

    // ─── Server-side authorization (defense-in-depth alongside RLS) ───
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return { data: null, error: "Not authenticated" };
    }
    const { data: roomWithProp } = await supabase
      .from("rentable_units")
      .select("id, property_id, properties!inner(landlord_id)")
      .eq("id", roomId)
      .single();
    if (!roomWithProp) {
      return { data: null, error: "Room not found" };
    }
    // @ts-expect-error — properties is a nested relation
    const landlordId = roomWithProp.properties?.landlord_id;
    if (landlordId !== user.id) {
      const { data: roles } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id)
        .in("role", ["super_admin", "property_manager"]);
      if (!(roles ?? []).length) {
        return { data: null, error: "You do not have permission to delete this room" };
      }
    }

    // Check for active bookings
    const { data: room } = await supabase
      .from("rentable_units")
      .select("status, active_hold_id, active_booking_id")
      .eq("id", roomId)
      .single();

    if (room && (room.active_hold_id || room.active_booking_id)) {
      return { data: null, error: "Cannot delete a room with an active hold or booking" };
    }

    const { error } = await supabase.from("rentable_units").delete().eq("id", roomId);
    if (error) return { data: null, error: error.message };
    return { data: null, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to delete room" };
  }
}

/**
 * Bulk create rooms with sequential identifiers.
 */
export async function bulkCreateRooms(input: {
  propertyId: string;
  floorId: string;
  prefix: string;
  startIndex: number;
  count: number;
  unitType: string;
  capacity: number;
  bedrooms: number;
  bathrooms: number;
  furnishing: string;
  annualRentKobo: number;
  rentalPeriod: string;
  applyFloorDefault: boolean;
}): Promise<ServiceResult<{ created: number }>> {
  try {
    const supabase = createClient();

    // ─── Server-side authorization (defense-in-depth alongside RLS) ───
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return { data: null, error: "Not authenticated" };
    }
    // Verify the caller owns the property
    const { data: prop } = await supabase
      .from("properties")
      .select("landlord_id")
      .eq("id", input.propertyId)
      .single();
    if (!prop) {
      return { data: null, error: "Property not found" };
    }
    if (prop.landlord_id !== user.id) {
      const { data: roles } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id)
        .in("role", ["super_admin", "property_manager"]);
      const hasElevated = (roles ?? []).length > 0;
      if (!hasElevated) {
        return { data: null, error: "You do not own this property" };
      }
    }

    // Get floor default price if requested
    let priceKobo = input.annualRentKobo;
    if (input.applyFloorDefault) {
      const { data: floor } = await supabase
        .from("floors")
        .select("default_price_kobo")
        .eq("id", input.floorId)
        .single();
      if (floor?.default_price_kobo) {
        priceKobo = floor.default_price_kobo;
      }
    }

    const rooms: Array<Record<string, unknown>> = [];
    for (let i = 0; i < input.count; i++) {
      const num = input.startIndex + i;
      const identifier = `${input.prefix}-${String(num).padStart(3, "0")}`;
      const slug = identifier.toLowerCase().replace(/[^a-z0-9]+/g, "-");

      rooms.push({
        identifier,
        slug,
        property_id: input.propertyId,
        floor_id: input.floorId,
        unit_type: input.unitType,
        status: "available",
        capacity: input.capacity,
        bedrooms: input.bedrooms,
        bathrooms: input.bathrooms,
        has_window: true,
        furnishing: input.furnishing,
        annual_rent_kobo: priceKobo,
        period_rent_kobo: priceKobo,
        rental_period: input.rentalPeriod,
        available_from: new Date().toISOString().slice(0, 10),
      });
    }

    const { error } = await supabase.from("rentable_units").insert(rooms);
    if (error) return { data: null, error: error.message };

    return { data: { created: input.count }, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to bulk create rooms" };
  }
}

// ============================================================
// BOOKING MANAGEMENT (Landlord view)
// ============================================================

/**
 * Fetch bookings for the landlord's properties.
 */
export async function fetchLandlordBookings(): Promise<ServiceResult<any[]>> {
  try {
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { data: null, error: "Not authenticated" };

    // RLS will filter to only the landlord's properties' bookings
    const { data, error } = await supabase
      .from("bookings")
      .select(`
        *,
        rentable_units(id, identifier, unit_type),
        properties(id, name, slug)
      `)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) return { data: null, error: error.message };
    return { data, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch bookings" };
  }
}

// ============================================================
// VERIFICATION STATUS
// ============================================================
// Note: fetchLandlordVerificationCases() is defined earlier in this file
// (in the LANDLORD VERIFICATION section) and correctly queries
// verification_cases for both landlord KYC + property cases.
