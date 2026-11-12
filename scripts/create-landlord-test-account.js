/**
 * Create a landlord test account for browser testing.
 * Uses the Supabase service role key to bypass RLS.
 *
 * Creates: auth user → profile (auto via trigger) → user_roles → landlord_profiles
 */
const { createClient } = require("@supabase/supabase-js");

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://mmepornkpjfuvsmbzrlg.supabase.co";
const SERVICE_KEY = process.env.SUPABASE_SECRET_KEY;

const EMAIL = "landlord.test@netlodge.com";
const PASSWORD = "NetLodge2026!";
const FIRST_NAME = "Test";
const LAST_NAME = "Landlord";
const COMPANY_NAME = "Test Landlord Properties Ltd";

async function main() {
  if (!SERVICE_KEY) {
    console.error("SUPABASE_SECRET_KEY not set in environment");
    process.exit(1);
  }

  const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Step 1: Create auth user (email auto-confirmed)
  console.log("Step 1: Creating auth user...");
  const { data: authData, error: authErr } = await supabase.auth.admin.createUser({
    email: EMAIL,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { first_name: FIRST_NAME, last_name: LAST_NAME },
  });

  if (authErr) {
    // If user already exists, fetch the existing one
    if (authErr.message.includes("already registered") || authErr.message.includes("already been registered")) {
      console.log("  User already exists, fetching...");
      const { data: listData, error: listErr } = await supabase.auth.admin.listUsers();
      if (listErr) { console.error("Failed to list users:", listErr.message); process.exit(1); }
      const existing = listData.users.find(u => u.email === EMAIL);
      if (!existing) { console.error("User exists but could not be found"); process.exit(1); }
      authData = { user: existing };
    } else {
      console.error("Failed to create user:", authErr.message);
      process.exit(1);
    }
  }

  const authUserId = authData.user.id;
  console.log("  Auth user ID:", authUserId);

  // Step 2: Wait for trigger to create profile, then fetch it
  console.log("Step 2: Fetching profile (auto-created by trigger)...");
  await new Promise(r => setTimeout(r, 1000)); // give trigger time to fire

  let profileId = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: profile, error: profErr } = await supabase
      .from("profiles")
      .select("id, account_status, email")
      .eq("auth_user_id", authUserId)
      .maybeSingle();
    if (profile) {
      profileId = profile.id;
      console.log("  Profile ID:", profileId, "status:", profile.account_status);
      break;
    }
    await new Promise(r => setTimeout(r, 1000));
  }

  if (!profileId) {
    console.error("  Profile was not auto-created. Creating manually...");
    const { data: newProfile, error: createErr } = await supabase
      .from("profiles")
      .insert({ auth_user_id: authUserId, email: EMAIL, first_name: FIRST_NAME, last_name: LAST_NAME, account_status: "active", email_verified_at: new Date().toISOString() })
      .select("id")
      .single();
    if (createErr) { console.error("  Manual profile creation failed:", createErr.message); process.exit(1); }
    profileId = newProfile.id;
    console.log("  Profile ID (manual):", profileId);
  }

  // Step 3: Activate the profile account_status
  console.log("Step 3: Activating profile...");
  await supabase.from("profiles").update({ account_status: "active", email_verified_at: new Date().toISOString() }).eq("id", profileId);

  // Step 4: Find the landlord role ID
  console.log("Step 4: Finding landlord role...");
  const { data: role, error: roleErr } = await supabase
    .from("roles")
    .select("id, name")
    .eq("name", "landlord")
    .maybeSingle();
  if (roleErr || !role) { console.error("  Landlord role not found:", roleErr?.message); process.exit(1); }
  console.log("  Landlord role ID:", role.id);

  // Step 5: Assign landlord role in user_roles
  console.log("Step 5: Assigning landlord role...");
  const { error: urErr } = await supabase
    .from("user_roles")
    .upsert({ user_id: profileId, role_id: role.id, status: "active", assigned_at: new Date().toISOString() }, { onConflict: "user_id,role_id" });
  if (urErr) console.log("  user_roles upsert note:", urErr.message);
  else console.log("  Role assigned.");

  // Step 6: Create landlord_profiles row (verified, payouts enabled for full testing)
  console.log("Step 6: Creating landlord_profiles row...");
  const { error: lpErr } = await supabase
    .from("landlord_profiles")
    .upsert({
      user_id: profileId,
      company_name: COMPANY_NAME,
      verification_status: "approved",
      verified_at: new Date().toISOString(),
      payouts_enabled: true,
    }, { onConflict: "user_id" });
  if (lpErr) console.log("  landlord_profiles upsert note:", lpErr.message);
  else console.log("  Landlord profile created (verified, payouts enabled).");

  // Step 7: Give the landlord a test property + unit so the UI has data
  console.log("Step 7: Creating test property...");
  const { data: propData, error: propErr } = await supabase.rpc("create_property_with_ownership", {
    p_name: "Test Gardens Lodge",
    p_property_type: "hostel_block",
    p_description: "A test property for UI testing. Modern student accommodation near UNILAG with 24/7 security, WiFi, and constant power supply.",
    p_address: "12 Akoka Road, Yaba, Lagos",
    p_contact_phone: "+234 801 234 5678",
  });
  if (propErr) {
    console.log("  Property creation note:", propErr.message);
  } else {
    const propertyId = propData;
    console.log("  Property created:", propertyId);

    // Add a unit
    const { error: unitErr } = await supabase
      .from("units")
      .insert({
        property_id: propertyId,
        name: "Room 101",
        unit_type: "single_room",
        capacity: 1,
        rent_kobo: 25000000, // ₦250,000
        caution_fee_kobo: 2500000, // ₦25,000
        legal_fee_kobo: 1250000, // ₦12,500
        status: "available",
      });
    if (unitErr) console.log("  Unit creation note:", unitErr.message);
    else console.log("  Unit 'Room 101' created.");

    // Publish the property so it shows up
    const { error: pubErr } = await supabase
      .from("properties")
      .update({ status: "published", published_at: new Date().toISOString() })
      .eq("id", propertyId);
    if (pubErr) console.log("  Publish note:", pubErr.message);
    else console.log("  Property published.");
  }

  console.log("\n========================================");
  console.log("TEST LANDLORD ACCOUNT READY");
  console.log("========================================");
  console.log("Email:    " + EMAIL);
  console.log("Password: " + PASSWORD);
  console.log("Login at: /login");
  console.log("Dashboard: /landlord");
  console.log("========================================");
}

main().catch(err => { console.error("Fatal:", err); process.exit(1); });
