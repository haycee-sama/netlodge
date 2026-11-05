import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { listBanks, createTransferRecipient } from "@/lib/paystack/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * GET /api/agent/bank-details
 * Returns the agent's saved bank accounts + list of available banks.
 *
 * POST /api/agent/bank-details
 * Saves bank details for the agent. Creates a Paystack transfer recipient.
 * is_verified defaults to false — agent must verify via /verify endpoint.
 */
export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "bank-details", { capacity: 10, refillPerSecond: 1 });
  if (sec) return sec;

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  // Verify the caller has the agent role (defense-in-depth)
  const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
  const isAgent = (roles ?? []).some((r: any) => r.role === "agent");
  if (!isAgent) return NextResponse.json({ error: "Only agents can manage bank details" }, { status: 403 });

  const { data: bankAccounts, error: bankError } = await supabase
    .from("agent_bank_accounts")
    .select("*")
    .eq("agent_id", user.id)
    .order("created_at", { ascending: false });

  if (bankError) return NextResponse.json({ error: bankError.message }, { status: 500 });

  const banksResult = await listBanks();
  const banks = (banksResult.data ?? []).map(b => ({ name: b.name, code: b.code, longname: b.longname }));

  return NextResponse.json({
    bankAccounts: (bankAccounts ?? []).map(a => ({
      id: a.id,
      account_holder_name: a.account_holder_name,
      account_number_masked: a.account_number_masked,
      account_last_four: a.account_last_four,
      bank_code: a.bank_code,
      bank_name: a.bank_name,
      is_active: a.is_active,
      is_verified: a.is_verified,
      verified_at: a.verified_at,
      created_at: a.created_at,
    })),
    banks,
  });
}

export async function POST(request: NextRequest) {
  const sec = await securityCheck(request, "bank-details", { capacity: 5, refillPerSecond: 0.5, failClosed: true });
  if (sec) return sec;

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  // Verify the caller has the agent role (defense-in-depth)
  const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
  const isAgent = (roles ?? []).some((r: any) => r.role === "agent");
  if (!isAgent) return NextResponse.json({ error: "Only agents can manage bank details" }, { status: 403 });

  let body: { accountName?: string; accountNumber?: string; bankCode?: string };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  if (!body.accountName?.trim() || !body.accountNumber?.trim() || !body.bankCode?.trim()) {
    return NextResponse.json({ error: "accountName, accountNumber, and bankCode are required" }, { status: 400 });
  }
  if (!/^\d{10}$/.test(body.accountNumber)) {
    return NextResponse.json({ error: "Account number must be exactly 10 digits" }, { status: 400 });
  }

  const recipientResult = await createTransferRecipient({
    accountName: body.accountName.trim(),
    accountNumber: body.accountNumber.trim(),
    bankCode: body.bankCode.trim(),
  });

  if (recipientResult.error || !recipientResult.data) {
    return NextResponse.json({ error: 'Failed to create bank recipient. Please check your details and try again.' }, { status: 500 });
  }

  await supabase
    .from("agent_bank_accounts")
    .update({ is_active: false })
    .eq("agent_id", user.id)
    .eq("is_active", true);

  const lastFour = body.accountNumber.trim().slice(-4);
  const masked = `******${lastFour}`;

  const { data: newAccount, error: insertError } = await supabase
    .from("agent_bank_accounts")
    .insert({
      agent_id: user.id,
      account_holder_name: body.accountName.trim(),
      bank_code: body.bankCode.trim(),
      account_number_masked: masked,
      account_last_four: lastFour,
      paystack_recipient_code: recipientResult.data.recipientCode,
      paystack_resolved_name: null,
      is_verified: false,
      is_active: true,
    })
    .select("id, account_holder_name, account_number_masked, account_last_four, bank_code, is_active, is_verified")
    .single();

  if (insertError) return NextResponse.json({ error: insertError.message }, { status: 500 });

  return NextResponse.json({
    success: true,
    bankAccount: newAccount,
    recipientCode: recipientResult.data.recipientCode,
    verified: false,
    message: "Bank details saved. Verify your account to enable commission payouts.",
  }, { status: 201 });
}
