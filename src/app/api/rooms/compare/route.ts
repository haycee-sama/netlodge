import { NextRequest, NextResponse } from "next/server";
import { securityCheck } from "@/lib/security/api-security";
import { createClient } from "@/lib/supabase/server";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * GET /api/rooms/compare?ids=id1,id2,id3
 * Fetches up to 3 rooms for side-by-side comparison.
 */
export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "room-compare", { capacity: 30, refillPerSecond: 2 });
  if (sec) return sec;

  const idsParam = request.nextUrl.searchParams.get("ids");
  if (!idsParam) return NextResponse.json({ error: "ids parameter required" }, { status: 400 });

  const ids = idsParam.split(",").map(s => s.trim()).filter(Boolean).slice(0, 3);
  if (ids.length < 2) return NextResponse.json({ error: "At least 2 room IDs required" }, { status: 400 });

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("rentable_units")
    .select(`
      id, identifier, slug, unit_type, status, annual_rent_kobo,
      caution_deposit_kobo, size_sqm, bedrooms, bathrooms, furnishing,
      properties!inner ( id, name, slug, public_address_line, city )
    `)
    .in("id", ids);

  if (error) return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 400 });
  return NextResponse.json({ items: data ?? [] });
}
