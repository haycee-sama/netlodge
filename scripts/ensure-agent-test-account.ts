import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
try { config(); } catch {}

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SECRET_KEY!,
  { auth: { persistSession: false } },
);

const TEST_EMAIL = "agent.test@netlodge.test";
const TEST_PASSWORD = "TestPass123!";

async function main() {
  // Try to find existing user
  const { data: existing } = await supabase.from("profiles").select("id").eq("email", TEST_EMAIL).maybeSingle();
  let userId: string;
  
  if (existing?.id) {
    userId = existing.id;
    console.log(`[${TEST_EMAIL}] already exists (${userId})`);
  } else {
    const { data, error } = await supabase.auth.admin.createUser({
      email: TEST_EMAIL,
      password: TEST_PASSWORD,
      email_confirm: true,
      user_metadata: { first_name: "Agent", last_name: "Test" },
    });
    if (error) {
      console.error(`Failed to create user:`, error.message);
      process.exit(1);
    }
    userId = data.user!.id;
    console.log(`[${TEST_EMAIL}] created (${userId})`);
  }
  
  // Ensure agent role
  const { error: roleErr } = await supabase
    .from("user_roles")
    .upsert({ user_id: userId, role: "agent", reason: "Test setup" }, { onConflict: "user_id,role" });
  if (roleErr) console.error("Role assign failed:", roleErr.message);
  else console.log(`[${TEST_EMAIL}] role 'agent' assigned`);
  
  // Ensure agent_profiles row
  const { error: profileErr } = await supabase
    .from("agent_profiles")
    .upsert({
      user_id: userId,
      agency_name: "NetLodge Test Agency",
      display_name: "Agent Test",
      referral_code: "AGENT-TEST-H7VYYF",
      active: true,
    }, { onConflict: "user_id" });
  if (profileErr) console.error("Profile upsert failed:", profileErr.message);
  else console.log(`[${TEST_EMAIL}] agent profile ready`);
  
  console.log("\nDone. Agent test account is ready.");
}
main();
