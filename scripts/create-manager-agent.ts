import { createClient } from "@supabase/supabase-js";
const url = "process.env.NEXT_PUBLIC_SUPABASE_URL!";
const key = "process.env.SUPABASE_SECRET_KEY!";
const sb = createClient(url, key, { auth: { persistSession: false }});

async function createAccount(email: string, role: string) {
  const { data, error } = await sb.auth.admin.createUser({
    email,
    password: "TestPass123!",
    email_confirm: true,
  });
  if (error) {
    console.error(`Error creating ${email}:`, error.message);
    return null;
  }
  console.log(`✅ Created ${email} (id: ${data.user.id})`);
  
  // Assign role
  const { error: roleError } = await sb.from("user_roles").insert({
    user_id: data.user.id,
    role: role,
  });
  if (roleError) {
    console.error(`  Role insert error:`, roleError.message);
  } else {
    console.log(`  ✅ Role '${role}' assigned`);
  }
  
  return data.user.id;
}

async function main() {
  // Create manager
  const managerId = await createAccount("manager.test@netlodge.test", "manager");
  
  // Create agent
  const agentId = await createAccount("agent.test@netlodge.test", "agent");
  
  // For manager: assign to Akoka Heights Hostel (owned by landlord.test)
  if (managerId) {
    // Get landlord.test's user ID
    const { data: { users } } = await sb.auth.admin.listUsers();
    const landlord = users.find(u => u.email === "landlord.test@netlodge.test");
    
    // Get Akoka Heights property
    const { data: prop } = await sb.from("properties")
      .select("id, name")
      .eq("landlord_id", landlord?.id)
      .ilike("name", "%Akoka Heights%")
      .single();
    
    if (prop) {
      console.log(`\nAssigning manager to ${prop.name} (${prop.id})`);
      const { error: assignError } = await sb.from("property_assignments").insert({
        property_id: prop.id,
        manager_id: managerId,
        assigned_by: landlord?.id,
        permissions: ["room:bulk_edit", "room:price_override", "inspection:record", "booking:view_assigned", "availability:manage"],
        status: "active",
      });
      if (assignError) {
        console.error("  Assignment error:", assignError.message);
      } else {
        console.log("  ✅ Manager assigned to Akoka Heights Hostel");
      }
      
      // Create manager profile
      const { error: profileError } = await sb.from("manager_profiles").upsert({
        user_id: managerId,
        phone: null,
        assigned_properties: 1,
      });
      if (profileError && !profileError.message.includes("duplicate")) {
        console.error("  Profile error:", profileError.message);
      }
    }
  }
  
  // For agent: create agent profile + referral code
  if (agentId) {
    const referralCode = "AGENT-TEST-" + Math.random().toString(36).slice(2, 8).toUpperCase();
    const { error: profileError } = await sb.from("agent_profiles").upsert({
      user_id: agentId,
      referral_code: referralCode,
      commission_rate: 0.05, // 5%
    });
    if (profileError && !profileError.message.includes("duplicate")) {
      console.error("  Agent profile error:", profileError.message);
    } else {
      console.log(`\n✅ Agent profile created with referral code: ${referralCode}`);
    }
    
    // Create referral record
    const { error: refError } = await sb.from("referrals").upsert({
      agent_id: agentId,
      referral_code: referralCode,
      status: "active",
    });
    if (refError && !refError.message.includes("duplicate")) {
      console.error("  Referral error:", refError.message);
    }
  }
  
  console.log("\n=== DONE ===");
}
main();
