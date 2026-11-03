import { createClient } from "@supabase/supabase-js";
const sb = createClient("https://psmjjypiulliudepiurx.supabase.co", process.env.SUPABASE_SECRET_KEY || "process.env.SUPABASE_SECRET_KEY!", { auth: { persistSession: false }});

async function main() {
  // Check duplicate active verification cases
  const { data: dupCases, error: dupErr } = await sb.from("verification_cases")
    .select("entity_id, status, count")
    .eq("entity_type", "property")
    .in("status", ["pending", "under_review", "info_requested"]);
  
  // Group by entity_id manually
  const grouped: Record<string, number> = {};
  (dupCases ?? []).forEach((c: any) => {
    grouped[c.entity_id] = (grouped[c.entity_id] || 0) + 1;
  });
  const dups = Object.entries(grouped).filter(([_, cnt]) => cnt > 1);
  console.log(`Properties with duplicate active verification cases: ${dups.length}`);
  dups.forEach(([id, cnt]) => console.log(`  ${id}: ${cnt} cases`));

  // Check bookings amount consistency
  const { data: bookings, error: bErr } = await sb.from("bookings")
    .select("reference, total_kobo, paid_kobo, outstanding_kobo, status")
    .limit(20);
  console.log(`\n=== Bookings (${bookings?.length ?? 0} sampled) ===`);
  let discrepancies = 0;
  bookings?.forEach(b => {
    const calc = Number(b.paid_kobo) + Number(b.outstanding_kobo);
    const total = Number(b.total_kobo);
    if (calc !== total) {
      console.log(`  ⚠️ ${b.reference}: total=${total} but paid+outstanding=${calc} (disc=${total - calc})`);
      discrepancies++;
    }
  });
  console.log(`Amount discrepancies: ${discrepancies}`);

  // Check properties with NULL coords
  const { count: nullCoordCount } = await sb.from("properties")
    .select("id", { count: "exact", head: true })
    .is("latitude", null);
  console.log(`\nProperties with NULL latitude: ${nullCoordCount}`);

  // Check properties with 0 units (stale counters)
  const { count: zeroUnitCount } = await sb.from("properties")
    .select("id", { count: "exact", head: true })
    .eq("total_units", 0);
  console.log(`Properties with 0 total_units: ${zeroUnitCount}`);
}
main().catch(e => console.error(e.message));
