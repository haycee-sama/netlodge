import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * POST /api/landlord/properties/[id]/bulk-pricing
 *
 * Bulk-updates room pricing for an entire property or a single floor.
 *
 * Body:
 *   mode: "all" | "floor"
 *   floorId?: string (required when mode = "floor")
 *   rentNaira?: number (annual rent in naira — converted to kobo ×100)
 *   cautionDepositNaira?: number (caution deposit in naira)
 *   cautionDepositRatePct?: number (caution deposit as % of rent)
 *   legalFeeRatePct?: number (legal fee as % of rent)
 *
 * Notes:
 * - Caution deposit and legal fee are the SAME for all rooms in a property
 * - Rent can be set for the whole property or per floor
 * - Property must not be structure_locked
 * - Only the property owner can update
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const sec = await securityCheck(request, "bulk-pricing", { capacity: 5, refillPerSecond: 0.5 });
  if (sec) return sec;

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const { id: propertyId } = await params;
  if (!propertyId) return NextResponse.json({ error: "Property ID is required" }, { status: 400 });

  // Verify ownership
  const { data: property, error: propError } = await supabase
    .from("properties")
    .select("id, landlord_id, structure_locked")
    .eq("id", propertyId)
    .single();

  if (propError || !property) return NextResponse.json({ error: "Property not found" }, { status: 404 });
  if (property.landlord_id !== user.id) return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  if (property.structure_locked) return NextResponse.json({ error: "Property structure is locked. Pricing changes require unlock by verification." }, { status: 403 });

  let body: {
    mode?: "all" | "floor";
    floorId?: string;
    rentNaira?: number;
    cautionDepositNaira?: number;
    cautionDepositRatePct?: number;
    legalFeeRatePct?: number;
  };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  if (!body.mode || !["all", "floor"].includes(body.mode)) {
    return NextResponse.json({ error: "mode must be 'all' or 'floor'" }, { status: 400 });
  }
  if (body.mode === "floor" && !body.floorId) {
    return NextResponse.json({ error: "floorId is required when mode is 'floor'" }, { status: 400 });
  }

  // Build the update object — only include fields that were provided
  const update: Record<string, any> = {};
  if (body.rentNaira !== undefined && body.rentNaira > 0) {
    const rentKobo = Math.round(body.rentNaira * 100);
    update.period_rent_kobo = rentKobo;
    update.annual_rent_kobo = rentKobo;
  }
  if (body.cautionDepositNaira !== undefined && body.cautionDepositNaira >= 0) {
    update.caution_deposit_kobo = Math.round(body.cautionDepositNaira * 100);
    update.caution_deposit_rate_pct = 0; // absolute amount, not rate-based
  }
  if (body.cautionDepositRatePct !== undefined && body.cautionDepositRatePct >= 0) {
    update.caution_deposit_rate_pct = body.cautionDepositRatePct;
  }
  if (body.legalFeeRatePct !== undefined && body.legalFeeRatePct >= 0) {
    update.legal_fee_rate_pct = body.legalFeeRatePct;
  }

  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: "No pricing fields provided to update" }, { status: 400 });
  }

  // Build the query
  let query = supabase.from("rentable_units").update(update).eq("property_id", propertyId);
  if (body.mode === "floor" && body.floorId) {
    query = query.eq("floor_id", body.floorId);
  }

  const { data: updated, error: updateError } = await query.select("id");

  if (updateError) return NextResponse.json({ error: sanitizeMessage(updateError.message) }, { status: 500 });

  // Refresh property counters so price_from_kobo / price_to_kobo update
  await supabase.rpc("refresh_property_counters", { p_property_id: propertyId });

  return NextResponse.json({
    success: true,
    updatedCount: updated?.length ?? 0,
    message: body.mode === "floor"
      ? `Updated ${updated?.length ?? 0} rooms on the selected floor.`
      : `Updated ${updated?.length ?? 0} rooms across the entire property.`,
  });
}
