import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveBankAccount, namesMatch } from "@/lib/paystack/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * POST /api/agent/bank-details/verify
 * Verifies the agent's bank account via Paystack /bank/resolve.
 * Matches resolved name against agent's profile name.
 */
export async function POST(request: NextRequest) {
  const sec = await securityCheck(request, "bank-details", { capacity: 5, refillPerSecond: 0.5, failClosed: true });
  if (sec) return sec;

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  let body: { bankAccountId?: string; accountNumber?: string };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  if (!body.bankAccountId?.trim() || !body.accountNumber?.trim()) {
    return NextResponse.json({ error: "bankAccountId and accountNumber are required" }, { status: 400 });
  }
  if (!/^\d{10}$/.test(body.accountNumber)) {
    return NextResponse.json({ error: "Account number must be exactly 10 digits" }, { status: 400 });
  }

  const { data: bankAccount, error: loadError } = await supabase
    .from("agent_bank_accounts").select("*").eq("id", body.bankAccountId).eq("agent_id", user.id).single();
  if (loadError || !bankAccount) return NextResponse.json({ error: "Bank account not found" }, { status: 404 });

  const { data: profile } = await supabase.from("profiles").select("first_name, last_name").eq("id", user.id).single();
  const agentName = `${profile?.first_name ?? ""} ${profile?.last_name ?? ""}`.trim();

  const resolveResult = await resolveBankAccount({ accountNumber: body.accountNumber, bankCode: bankAccount.bank_code });
  if (resolveResult.error || !resolveResult.data) {
    return NextResponse.json({ success: false, verified: false, error: resolveResult.error }, { status: 400 });
  }

  const resolvedName = resolveResult.data.accountName;
  const isMatch = namesMatch(resolvedName, agentName);

  if (isMatch) {
    await supabase.from("agent_bank_accounts").update({
      is_verified: true, paystack_resolved_name: resolvedName, verified_at: new Date().toISOString(),
    }).eq("id", bankAccount.id);

    const admin = createAdminClient();
    await admin.from("audit_logs").insert({
      actor_id: user.id, actor_email: user.email ?? "unknown", actor_role: "agent" as any,
      category: "finance" as any, action: "agent_bank_account_verified",
      resource_type: "agent_bank_account", resource_id: bankAccount.id,
      summary: `Agent bank account verified. Resolved: "${resolvedName}" matched "${agentName}".`,
      severity: "info" as any,
      after_data: { resolved_name: resolvedName, agent_name: agentName } as any,
    });

    return NextResponse.json({ success: true, verified: true, resolvedName, matchedName: agentName });
  } else {
    await supabase.from("agent_bank_accounts").update({
      is_verified: false, paystack_resolved_name: resolvedName,
    }).eq("id", bankAccount.id);

    return NextResponse.json({ success: false, verified: false, resolvedName, expectedName: agentName,
      message: `Account name "${resolvedName}" does not match your profile name "${agentName}".` }, { status: 409 });
  }
}
