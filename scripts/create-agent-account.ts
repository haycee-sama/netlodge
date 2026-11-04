import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
try { config(); } catch {}

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SECRET_KEY!,
  { auth: { persistSession: false } },
);

async function main() {
  // List existing @netlodge.test emails to see naming pattern
  const { data: { users }, error } = await supabase.auth.admin.listUsers();
  if (error) { console.error(error.message); return; }
  
  // Filter to netlodge.test emails
  const netlodgeUsers = users.filter(u => u.email?.endsWith("@netlodge.test"));
  console.log(`Existing @netlodge.test users: ${netlodgeUsers.length}`);
  netlodgeUsers.slice(0, 15).forEach(u => console.log(`  ${u.email}`));
  
  // Check if agent.test already exists
  const agentUser = users.find(u => u.email === "agent.test@netlodge.test");
  if (agentUser) {
    console.log("\nagent.test@netlodge.test already exists:", agentUser.id);
    // Assign agent role
    const { error: re } = await supabase.from("user_roles").upsert({
      user_id: agentUser.id, role: "agent", reason: "Test setup"
    }, { onConflict: "user_id,role" });
    if (re) console.error("Role error:", re.message);
    else console.log("Agent role assigned");
    
    // Create agent_profiles
    const { error: pe } = await supabase.from("agent_profiles").upsert({
      user_id: agentUser.id,
      agency_name: "NetLodge Test Agency",
      display_name: "Agent Test",
      referral_code: "AGENT-TEST-H7VYYF",
      active: true,
    }, { onConflict: "user_id" });
    if (pe) console.error("Profile error:", pe.message);
    else console.log("Agent profile ready");
    return;
  }
  
  // Try creating with different params
  console.log("\nAttempting to create agent.test@netlodge.test...");
  const { data, error: ce } = await supabase.auth.admin.createUser({
    email: "agent.test@netlodge.test",
    password: "TestPass123!",
    email_confirm: true,
    user_metadata: { first_name: "Agent", last_name: "Test" },
  });
  if (ce) {
    console.error("Create error:", ce.message);
    console.error("Code:", ce.code ?? "(none)");
    return;
  }
  const userId = data.user!.id;
  console.log("Created:", userId);
  
  const { error: re } = await supabase.from("user_roles").upsert({
    user_id: userId, role: "agent", reason: "Test setup"
  }, { onConflict: "user_id,role" });
  if (re) console.error("Role error:", re.message);
  
  const { error: pe } = await supabase.from("agent_profiles").upsert({
    user_id: userId,
    agency_name: "NetLodge Test Agency",
    display_name: "Agent Test",
    referral_code: "AGENT-TEST-H7VYYF",
    active: true,
  }, { onConflict: "user_id" });
  if (pe) console.error("Profile error:", pe.message);
  
  console.log("Done.");
}
main();
