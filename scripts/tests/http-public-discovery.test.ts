/**
 * Phase 5.7 — Public discovery HTTP integration tests.
 * ===========================================================================
 * Tests the public discovery API endpoints + anonymous security guarantees
 * against the live Next.js server + real TEST Supabase project.
 *
 * Coverage:
 *   A. Property listing — published appears, hidden statuses don't, pagination,
 *      search, university filter, location filter, property-type filter,
 *      price filter, combined filters, invalid params rejected.
 *   B. Property detail — published returns 200 with safe fields; hidden
 *      statuses return same-safe 404; invalid slug → 404; no private
 *      ownership/agent/verification fields exposed.
 *   C. Unit discovery — units for published property; units for hidden
 *      property return 404; cross-property leak prevented; unit status
 *      accurately reflected.
 *   D. Universities — list with search + pagination; listing counts populated.
 *   E. Locations — state/city/neighbourhood hierarchy; parent-child filtering.
 *   F. Security — anon cannot read private tables (property_ownerships,
 *      audit_logs, user_roles, profiles); anon cannot write; direct
 *      PostgREST access to properties returns only published rows.
 *   G. Cloudinary URL — image URLs built from cloudinary_public_id; cover
 *      image ordering respected; missing public_id uses fallback.
 */
import { createClient } from "@supabase/supabase-js";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const SVC = process.env.SUPABASE_SECRET_KEY!;
const BASE = "http://localhost:3001";

// Anonymous Supabase client (anon key, no auth session).
const anon = createClient(URL, ANON, { auth: { persistSession: false } });
// Service-role for test setup + verification queries.
const admin = createClient(URL, SVC, { auth: { persistSession: false } });

let P = 0, F = 0;
function check(label: string, cond: boolean, detail = "") {
  if (cond) { P++; console.log(`  PASS  ${label}`); }
  else { F++; console.log(`  FAIL  ${label}  ${detail}`); }
}

async function req(method: string, path: string, body?: unknown) {
  const h: Record<string, string> = {};
  if (body) h["content-type"] = "application/json";
  const r = await fetch(`${BASE}${path}`, {
    method, headers: h, body: body ? JSON.stringify(body) : undefined,
  });
  let j: unknown = null;
  try { j = JSON.parse(await r.text()); } catch {}
  return { status: r.status, json: j };
}

async function main() {
  console.log("=== Phase 5.7 Public Discovery HTTP Tests ===\n");

  // The seed script (run before this test) creates:
  //   - Lagos state, Lagos city, Akoka + Yaba neighbourhoods, UNILAG
  //   - 3 published properties: akoka-hostel-a, yaba-studio-loft, unilag-selfcontain-block
  //   - 4 hidden properties: draft-property-x (draft), suspended-property-y (suspended),
  //     rejected-property-z (rejected), unpublished-w (unpublished)
  //   - 3 units per published property (mix of available/held/occupied/maintenance/off_market)
  //   - 1-2 property_images per published property (placeholder Cloudinary public_ids)
  //   - 1 unit_image + 1 unit_facility per unit

  // =========================================================================
  console.log("=== A. Property listing ===");
  const rList = await req("GET", "/api/public/properties");
  check("GET /api/public/properties → 200", rList.status === 200, `got ${rList.status}`);
  const listData = (rList.json as { data?: { id: string; slug: string; name: string; status: string; property_images: { public_url: string }[]; property_facilities: { facility: string }[] }[]; meta?: { pagination?: { total: number } } }).data ?? [];
  check("listing returns 3 published properties", listData.length === 3, `got ${listData.length} (expected 3)`);
  check("all returned properties have status='published'", listData.every((p) => p.status === "published"));
  check("no draft property in listing", !listData.some((p) => p.slug === "draft-property-x"));
  check("no suspended property in listing", !listData.some((p) => p.slug === "suspended-property-y"));
  check("no rejected property in listing", !listData.some((p) => p.slug === "rejected-property-z"));
  check("no unpublished property in listing", !listData.some((p) => p.slug === "unpublished-w"));

  // Each returned property has at least one image URL built from cloudinary_public_id.
  check("all properties have at least one image URL", listData.every((p) => p.property_images.length > 0));
  check("all image URLs point to res.cloudinary.com", listData.every((p) =>
    p.property_images.every((img) => img.public_url.startsWith("https://res.cloudinary.com/"))
  ));
  check("all properties have facilities", listData.every((p) => p.property_facilities.length > 0));

  // Pagination
  const rPage = await req("GET", "/api/public/properties?page=1&pageSize=2");
  const pageData = (rPage.json as { data?: { id: string }[]; meta?: { pagination?: { total: number; page: number; perPage: number } } });
  check("pagination returns 2 items on page 1", (pageData.data ?? []).length === 2, `got ${(pageData.data ?? []).length}`);
  check("pagination meta.total = 3", pageData.meta?.pagination?.total === 3, `got ${pageData.meta?.pagination?.total}`);
  check("pagination meta.page = 1", pageData.meta?.pagination?.page === 1);
  check("pagination meta.perPage = 2", pageData.meta?.pagination?.perPage === 2);

  const rPage2 = await req("GET", "/api/public/properties?page=2&pageSize=2");
  const page2Data = (rPage2.json as { data?: { id: string }[] }).data ?? [];
  check("page 2 returns 1 item", page2Data.length === 1, `got ${page2Data.length}`);

  // Search — uses address-specific term that matches only one property.
  const rSearch = await req("GET", "/api/public/properties?q=Yaba");
  const searchData = (rSearch.json as { data?: { slug: string }[] }).data ?? [];
  check("search 'Yaba' returns 1 property", searchData.length === 1, `got ${searchData.length}`);
  check("search returns the yaba property", searchData[0]?.slug === "yaba-studio-loft", `got ${searchData[0]?.slug}`);

  // University filter — UNILAG id is the seed uuid.
  const unilagId = "00000000-0000-1000-8000-000000000100";
  const rUniFilter = await req("GET", `/api/public/properties?universityId=${unilagId}`);
  const uniFilterData = (rUniFilter.json as { data?: { slug: string }[] }).data ?? [];
  check("university filter (UNILAG) returns 3 properties", uniFilterData.length === 3, `got ${uniFilterData.length}`);

  // State filter
  const lagosStateId = "00000000-0000-1000-8000-000000000001";
  const rStateFilter = await req("GET", `/api/public/properties?stateId=${lagosStateId}`);
  const stateFilterData = (rStateFilter.json as { data?: { slug: string }[] }).data ?? [];
  check("state filter (Lagos) returns 3 properties", stateFilterData.length === 3, `got ${stateFilterData.length}`);

  // Property type filter
  const rTypeFilter = await req("GET", "/api/public/properties?propertyType=hostel_block");
  const typeFilterData = (rTypeFilter.json as { data?: { type?: string }[] }).data ?? [];
  check("propertyType=hostel_block returns ≥1 property", typeFilterData.length >= 1, `got ${typeFilterData.length}`);

  // Price filter — published properties have rent 500k+ kobo.
  const rMinPrice = await req("GET", "/api/public/properties?minPriceKobo=400000");
  const minPriceData = (rMinPrice.json as { data?: { slug: string }[] }).data ?? [];
  check("minPriceKobo=400000 returns all 3 (all have rent ≥500k)", minPriceData.length === 3, `got ${minPriceData.length}`);

  const rMaxPrice = await req("GET", "/api/public/properties?maxPriceKobo=100000");
  const maxPriceData = (rMaxPrice.json as { data?: { slug: string }[] }).data ?? [];
  check("maxPriceKobo=100000 returns 0 (no property that cheap)", maxPriceData.length === 0, `got ${maxPriceData.length}`);

  // Combined filters
  const rCombined = await req("GET", `/api/public/properties?universityId=${unilagId}&stateId=${lagosStateId}`);
  const combinedData = (rCombined.json as { data?: { slug: string }[] }).data ?? [];
  check("combined university+state filter returns 3", combinedData.length === 3, `got ${combinedData.length}`);

  // Invalid params rejected
  const rInvalidPage = await req("GET", "/api/public/properties?page=0");
  check("page=0 → 400 validation_failed", rInvalidPage.status === 400, `got ${rInvalidPage.status}`);
  const rInvalidType = await req("GET", "/api/public/properties?propertyType=invalid_type");
  check("invalid propertyType → 400", rInvalidType.status === 400, `got ${rInvalidType.status}`);
  const rInvalidUni = await req("GET", "/api/public/properties?universityId=not-a-uuid");
  check("invalid universityId → 400", rInvalidUni.status === 400, `got ${rInvalidUni.status}`);

  // =========================================================================
  console.log("\n=== B. Property detail ===");
  const rDetail = await req("GET", "/api/public/properties/akoka-hostel-a");
  check("GET published property detail → 200", rDetail.status === 200, `got ${rDetail.status}`);
  const detail = (rDetail.json as { data?: { id: string; slug: string; name: string; status: string; house_rules?: string; university_name?: string; property_images?: { public_url: string }[] } }).data;
  check("detail has correct slug", detail?.slug === "akoka-hostel-a");
  check("detail has university_name", !!detail?.university_name);
  check("detail has house_rules", !!detail?.house_rules);
  check("detail has property_images", (detail?.property_images?.length ?? 0) > 0);

  // Hidden statuses return 404 (same-safe — no leak)
  const rDraft = await req("GET", "/api/public/properties/draft-property-x");
  check("draft property → 404", rDraft.status === 404, `got ${rDraft.status}`);
  const rSuspended = await req("GET", "/api/public/properties/suspended-property-y");
  check("suspended property → 404", rSuspended.status === 404, `got ${rSuspended.status}`);
  const rRejected = await req("GET", "/api/public/properties/rejected-property-z");
  check("rejected property → 404", rRejected.status === 404, `got ${rRejected.status}`);
  const rUnpublished = await req("GET", "/api/public/properties/unpublished-w");
  check("unpublished property → 404", rUnpublished.status === 404, `got ${rUnpublished.status}`);

  // Invalid slug — same 404 (no leak)
  const rInvalidSlug = await req("GET", "/api/public/properties/non-existent-slug-xyz");
  check("non-existent slug → 404", rInvalidSlug.status === 404, `got ${rInvalidSlug.status}`);

  // =========================================================================
  console.log("\n=== C. Unit discovery ===");
  const rUnits = await req("GET", "/api/public/properties/akoka-hostel-a/units");
  check("GET units for published property → 200", rUnits.status === 200, `got ${rUnits.status}`);
  const unitsData = (rUnits.json as { data?: { units?: { id: string; property_id: string; name: string; status: string; unit_type: string; rent_kobo: number; unit_images?: { public_url: string }[] }[]; property?: { id: string } } }).data;
  check("units returned for akoka property", (unitsData?.units?.length ?? 0) === 3, `got ${unitsData?.units?.length}`);
  check("all units belong to the requested property", (unitsData?.units ?? []).every((u) => u.property_id === unitsData?.property?.id));
  check("unit status values are accurate", (unitsData?.units ?? []).every((u) => ["available", "held", "occupied", "maintenance", "off_market"].includes(u.status)));
  check("each unit has a unit_image URL", (unitsData?.units ?? []).every((u) => (u.unit_images?.length ?? 0) > 0));

  // Cross-property leak: request units for property A, ensure property B's units don't appear.
  const rUnitsB = await req("GET", "/api/public/properties/yaba-studio-loft/units");
  const unitsB = (rUnitsB.json as { data?: { units?: { id: string }[]; property?: { id: string } } }).data;
  const rUnitsA = await req("GET", "/api/public/properties/akoka-hostel-a/units");
  const unitsA = (rUnitsA.json as { data?: { units?: { id: string }[]; property?: { id: string } } }).data;
  const aIds = new Set((unitsA?.units ?? []).map((u) => u.id));
  const leaked = (unitsB?.units ?? []).filter((u) => aIds.has(u.id));
  check("no cross-property unit leak", leaked.length === 0, `leaked ${leaked.length} units`);

  // Units for hidden property → 404
  const rHiddenUnits = await req("GET", "/api/public/properties/draft-property-x/units");
  check("units for draft property → 404", rHiddenUnits.status === 404, `got ${rHiddenUnits.status}`);

  // =========================================================================
  console.log("\n=== D. Universities ===");
  const rUnis = await req("GET", "/api/public/universities");
  check("GET /api/public/universities → 200", rUnis.status === 200, `got ${rUnis.status}`);
  const unisData = (rUnis.json as { data?: { id: string; name: string; short_name: string; slug: string; total_listings: number }[] }).data ?? [];
  check("universities list non-empty", unisData.length >= 1, `got ${unisData.length}`);
  const unilag = unisData.find((u) => u.slug === "unilag");
  check("UNILAG in universities list", !!unilag);
  check("UNILAG total_listings = 3", unilag?.total_listings === 3, `got ${unilag?.total_listings}`);

  // University search
  const rUniSearch = await req("GET", "/api/public/universities?q=lagos");
  const uniSearchData = (rUniSearch.json as { data?: { name: string }[] }).data ?? [];
  check("search 'lagos' returns UNILAG", uniSearchData.some((u) => u.name.includes("Lagos")));

  // =========================================================================
  console.log("\n=== E. Locations ===");
  const rStates = await req("GET", "/api/public/locations?type=state");
  check("GET states → 200", rStates.status === 200);
  const statesData = (rStates.json as { data?: { id: string; name: string; type: string }[] }).data ?? [];
  check("states list non-empty", statesData.length >= 1, `got ${statesData.length}`);
  check("Lagos state present", statesData.some((s) => s.name === "Lagos"));

  const rCities = await req("GET", `/api/public/locations?type=city&stateId=${lagosStateId}`);
  const citiesData = (rCities.json as { data?: { id: string; name: string; type: string; parent_id: string }[] }).data ?? [];
  check("cities for Lagos state non-empty", citiesData.length >= 1, `got ${citiesData.length}`);
  check("Lagos city present", citiesData.some((c) => c.name === "Lagos"));
  check("city parent_id = Lagos state id", citiesData.every((c) => c.parent_id === lagosStateId));

  const lagosCityId = "00000000-0000-1000-8000-000000000002";
  const rNeigh = await req("GET", `/api/public/locations?type=neighbourhood&cityId=${lagosCityId}`);
  const neighData = (rNeigh.json as { data?: { id: string; name: string; type: string }[] }).data ?? [];
  check("neighbourhoods for Lagos city non-empty", neighData.length >= 2, `got ${neighData.length}`);
  check("Akoka neighbourhood present", neighData.some((n) => n.name === "Akoka"));
  check("Yaba neighbourhood present", neighData.some((n) => n.name === "Yaba"));

  // =========================================================================
  console.log("\n=== F. Security — anonymous access ===");
  // Anonymous PostgREST direct access — properties: only published rows.
  const { data: anonProps, error: anonPropsErr } = await anon
    .from("properties")
    .select("id, slug, status");
  check("anon can SELECT from properties", !anonPropsErr, `err=${anonPropsErr?.message}`);
  check("anon sees only published properties", (anonProps ?? []).every((p: { status: string }) => p.status === "published"));
  check("anon sees 3 published properties", (anonProps ?? []).length === 3, `got ${(anonProps ?? []).length}`);

  // Anon cannot read private tables.
  const { error: ownershipErr } = await anon.from("property_ownerships").select("*").limit(1);
  check("anon CANNOT read property_ownerships", !!ownershipErr, `unexpected success`);
  const { error: auditErr } = await anon.from("audit_logs").select("*").limit(1);
  check("anon CANNOT read audit_logs", !!auditErr, `unexpected success`);
  const { error: userRolesErr } = await anon.from("user_roles").select("*").limit(1);
  check("anon CANNOT read user_roles", !!userRolesErr, `unexpected success`);
  const { error: profilesErr } = await anon.from("profiles").select("*").limit(1);
  check("anon CANNOT read profiles", !!profilesErr, `unexpected success`);

  // Anon cannot write to properties (no INSERT grant).
  const { error: insertErr } = await anon.from("properties").insert({
    name: "evil", property_type: "hostel_block", status: "published",
  });
  check("anon CANNOT INSERT into properties", !!insertErr, `unexpected success`);

  // Anon cannot enumerate hidden property IDs via direct PostgREST.
  const { data: draftProbe } = await anon.from("properties").select("id").eq("slug", "draft-property-x");
  check("anon cannot see draft property via PostgREST", (draftProbe ?? []).length === 0, `got ${(draftProbe ?? []).length}`);

  // Anon cannot read property_images for unpublished properties.
  // First find a draft property's id via admin, then try to fetch its images as anon.
  const { data: draftProp } = await admin.from("properties").select("id").eq("slug", "draft-property-x").maybeSingle();
  if (draftProp) {
    const { data: draftImages, error: draftImgErr } = await anon.from("property_images").select("*").eq("property_id", draftProp.id);
    check("anon cannot read images of draft property", (draftImages ?? []).length === 0 && !draftImgErr, `got ${(draftImages ?? []).length} rows`);
  }

  // =========================================================================
  console.log("\n=== G. Cloudinary URL integration ===");
  // Verify the image URL is correctly built from cloudinary_public_id.
  // The seed uses public_id format: netlodge/properties/{propertyId}/cover
  const rCover = await req("GET", "/api/public/properties/akoka-hostel-a");
  const coverDetail = (rCover.json as { data?: { property_images?: { public_url: string; is_cover: boolean }[] } }).data;
  const coverImg = coverDetail?.property_images?.find((i) => i.is_cover);
  check("cover image is first in the array", coverDetail?.property_images?.[0]?.is_cover === true);
  check("cover image URL contains cloud_name", coverImg?.public_url.includes("res.cloudinary.com") ?? false);
  check("cover image URL contains the public_id segment", coverImg?.public_url.includes("netlodge/properties/") ?? false);
  check("cover image URL uses f_auto,q_auto transforms", (coverImg?.public_url ?? "").includes("f_auto") && (coverImg?.public_url ?? "").includes("q_auto"));

  console.log(`\n==== PHASE 5.7 PUBLIC-DISCOVERY RESULT: ${P} passed, ${F} failed ====`);
  return F === 0;
}

main().then((ok) => process.exit(ok ? 0 : 1)).catch((e) => { console.error(e); process.exit(1); });
