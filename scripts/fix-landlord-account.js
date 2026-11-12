/**
 * Fix: assign landlord role + create test property directly (bypassing RPCs)
 */
const { createClient } = require("@supabase/supabase-js");

const SUPABASE_URL = "https://mmepornkpjfuvsmbzrlg.supabase.co";
const SERVICE_KEY = process.env.SUPABASE_SECRET_KEY;

const EMAIL = "landlord.test@netlodge.com";
const AUTH_USER_ID = "a9b04d02-c2e1-4f12-a83f-3996ece0b666";

async function main() {
  const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Get profile ID
  const { data: profile } = await supabase.from("profiles").select("id").eq("auth_user_id", AUTH_USER_ID).maybeSingle();
  if (!profile) { console.error("Profile not found"); process.exit(1); }
  const profileId = profile.id;
  console.log("Profile ID:", profileId);

  // Get landlord role ID
  const { data: role } = await supabase.from("roles").select("id").eq("name", "landlord").maybeSingle();
  if (!role) { console.error("Landlord role not found"); process.exit(1); }

  // Check if role already assigned
  const { data: existing } = await supabase.from("user_roles").select("id").eq("user_id", profileId).eq("role_id", role.id).maybeSingle();
  if (existing) {
    console.log("Role already assigned, updating to active...");
    await supabase.from("user_roles").update({ status: "active", revoked_at: null }).eq("id", existing.id);
  } else {
    console.log("Inserting role assignment...");
    const { error: insErr } = await supabase.from("user_roles").insert({
      user_id: profileId, role_id: role.id, status: "active", assigned_at: new Date().toISOString(),
    });
    if (insErr) { console.error("Role insert failed:", insErr.message); }
  }
  console.log("Role assignment done.");

  // Create property directly (bypass RPC)
  console.log("Creating test property...");
  const { data: prop, error: propErr } = await supabase.from("properties").insert({
    name: "Test Gardens Lodge",
    property_type: "hostel_block",
    description: "A test property for UI testing. Modern student accommodation near UNILAG with 24/7 security, WiFi, and constant power supply.",
    address: "12 Akoka Road, Yaba, Lagos",
    contact_phone: "+234 801 234 5678",
    status: "published",
    published_at: new Date().toISOString(),
  }).select("id").single();

  if (propErr) { console.error("Property creation failed:", propErr.message); }
  else {
    console.log("Property created:", prop.id);

    // Create ownership
    const { error: ownErr } = await supabase.from("property_ownerships").insert({
      property_id: prop.id, landlord_user_id: profileId, ownership_share: 100, is_primary_owner: true,
    });
    if (ownErr) console.log("Ownership note:", ownErr.message);
    else console.log("Ownership created.");

    // Create a unit
    const { error: unitErr } = await supabase.from("units").insert({
      property_id: prop.id, name: "Room 101", unit_type: "single_room",
      capacity: 1, rent_kobo: 25000000, caution_fee_kobo: 2500000, legal_fee_kobo: 1250000, status: "available",
    });
    if (unitErr) console.log("Unit note:", unitErr.message);
    else console.log("Unit 'Room 101' created.");

    // Add a facility
    await supabase.from("property_facilities").insert({ property_id: prop.id, facility: "WiFi" });
    await supabase.from("property_facilities").insert({ property_id: prop.id, facility: "Security" });
    await supabase.from("property_facilities").insert({ property_id: prop.id, facility: "Constant Power" });
    console.log("Facilities added.");
  }

  console.log("\nDone. Login with:");
  console.log("  Email:    " + EMAIL);
  console.log("  Password: NetLodge2026!");
}

main().catch(err => { console.error("Fatal:", err); process.exit(1); });
