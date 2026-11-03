import { createClient } from "@supabase/supabase-js";
import { Client } from "pg";

const url = "process.env.NEXT_PUBLIC_SUPABASE_URL!";
const key = "process.env.SUPABASE_SECRET_KEY!";
const sb = createClient(url, key, { auth: { persistSession: false }});
const CONN = "process.env.DATABASE_URL!";

async function main() {
  const pg = new Client({ connectionString: CONN });
  await pg.connect();
  
  // Get full enum values
  const { rows: enumVals } = await pg.query(`
    select e.enumlabel from pg_type t join pg_enum e on t.oid = e.enumtypid 
    where t.typname = 'user_role' order by e.enumsortorder;
  `);
  console.log("user_role enum values:", enumVals.map(r => r.enumlabel).join(", "));
  
  // The manager.test user was created but role insert failed. Fix it.
  const managerId = "87629afd-37ab-4f50-a099-d0fa8bb47fe7";
  const agentId = "f07e3f29-9c53-475e-8f92-a670c64a1165";
  
  // Find the correct manager role name
  const managerRole = enumVals.find(r => r.enumlabel.includes("manager"))?.enumlabel;
  console.log("Manager role name:", managerRole);
  
  if (managerRole) {
    // Assign manager role
    const { error } = await sb.from("user_roles").insert({ user_id: managerId, role: managerRole });
    if (error && !error.message.includes("duplicate")) {
      console.error("Manager role error:", error.message);
    } else {
      console.log("✅ Manager role assigned:", managerRole);
    }
  }
  
  // Get landlord.test ID
  const { data: { users } } = await sb.auth.admin.listUsers();
  const landlord = users.find(u => u.email === "landlord.test@netlodge.test");
  
  // Get Akoka Heights property
  const { data: prop } = await sb.from("properties")
    .select("id, name")
    .eq("landlord_id", landlord?.id)
    .ilike("name", "%Akoka Heights%")
    .single();
  
  if (prop && managerRole) {
    // Create property assignment with correct columns
    const { error: assignError } = await sb.from("property_assignments").insert({
      property_id: prop.id,
      user_id: managerId,
      role: managerRole,
      assigned_by: landlord?.id,
    });
    if (assignError) {
      console.error("Assignment error:", assignError.message);
    } else {
      console.log("✅ Manager assigned to", prop.name);
    }
    
    // Create manager profile with correct columns
    const { error: profileError } = await sb.from("manager_profiles").upsert({
      user_id: managerId,
      employer_user_id: landlord?.id,
      display_name: "Manager Test",
      active: true,
    });
    if (profileError && !profileError.message.includes("duplicate")) {
      console.error("Manager profile error:", profileError.message);
    } else {
      console.log("✅ Manager profile created");
    }
  }
  
  // Create agent profile with correct columns
  const referralCode = "AGENT-TEST-" + Math.random().toString(36).slice(2, 8).toUpperCase();
  const { error: agentProfileError } = await sb.from("agent_profiles").upsert({
    user_id: agentId,
    agency_name: "NetLodge Test Agency",
    display_name: "Agent Test",
    referral_code: referralCode,
    active: true,
  });
  if (agentProfileError && !agentProfileError.message.includes("duplicate")) {
    console.error("Agent profile error:", agentProfileError.message);
  } else {
    console.log("✅ Agent profile created with referral code:", referralCode);
  }
  
  await pg.end();
}
main().catch(e => console.error(e.message));
