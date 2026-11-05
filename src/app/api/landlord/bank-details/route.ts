import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { listBanks, createTransferRecipient } from "@/lib/paystack/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * GET /api/landlord/bank-details
 * Returns the landlord's saved bank accounts + list of available banks.
 *
 * POST /api/landlord/bank-details
 * Saves bank details for the landlord. Creates a Paystack transfer recipient
 * and stores the recipient_code in landlord_bank_accounts.
 *
 * Body: { accountName, accountNumber, bankCode }
 * In test mode (sk_test_*), the recipient is created on Paystack's test
 * environment — no real bank account is linked.
 */
export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "bank-details", { capacity: 10, refillPerSecond: 1 });
  if (sec) return sec;

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  // Fetch landlord's saved bank accounts
  const { data: bankAccounts, error: bankError } = await supabase
    .from("landlord_bank_accounts")
    .select("*")
    .eq("landlord_id", user.id)
    .order("created_at", { ascending: false });

  if (bankError) return NextResponse.json({ error: bankError.message }, { status: 500 });

  // Fetch available banks from Paystack
  const banksResult = await listBanks();
  const banks = (banksResult.data ?? []).map(b => ({
    name: b.name,
    code: b.code,
    longname: b.longname,
  }));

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

  let body: { accountName?: string; accountNumber?: string; bankCode?: string };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  if (!body.accountName?.trim() || !body.accountNumber?.trim() || !body.bankCode?.trim()) {
    return NextResponse.json({ error: "accountName, accountNumber, and bankCode are required" }, { status: 400 });
  }

  // Validate account number format (10 digits for NUBAN)
  if (!/^\d{10}$/.test(body.accountNumber)) {
    return NextResponse.json({ error: "Account number must be exactly 10 digits" }, { status: 400 });
  }

  // Create Paystack transfer recipient
  const recipientResult = await createTransferRecipient({
    accountName: body.accountName.trim(),
    accountNumber: body.accountNumber.trim(),
    bankCode: body.bankCode.trim(),
  });

  if (recipientResult.error || !recipientResult.data) {
    return NextResponse.json({
      error: 'Failed to create bank recipient. Please check your details and try again.',
    }, { status: 500 });
  }

  // Deactivate existing bank accounts (only one active at a time)
  await supabase
    .from("landlord_bank_accounts")
    .update({ is_active: false })
    .eq("landlord_id", user.id)
    .eq("is_active", true);

  // Insert new bank account — matching the ACTUAL table schema:
  // account_holder_name (not account_name)
  // account_number_masked + account_last_four (full number NOT stored — security)
  // bank_name (stored alongside bank_code)
  // paystack_recipient_code (not recipient_code)
  const lastFour = body.accountNumber.trim().slice(-4);
  const masked = `******${lastFour}`;
  const bankName = ""; // Will be resolved from Paystack response

  // Phase 2A: is_verified defaults to FALSE. The landlord must call
  // POST /api/landlord/bank-details/verify to resolve the account holder name
  // via Paystack /bank/resolve and match it against their profile name.
  const { data: newAccount, error: insertError } = await supabase
    .from("landlord_bank_accounts")
    .insert({
      landlord_id: user.id,
      account_holder_name: body.accountName.trim(),
      bank_code: body.bankCode.trim(),
      bank_name: bankName,
      account_number_masked: masked,
      account_last_four: lastFour,
      paystack_recipient_code: recipientResult.data.recipientCode,
      paystack_resolved_name: null,
      is_verified: false,
      is_active: true,
    })
    .select("id, account_holder_name, account_number_masked, account_last_four, bank_code, paystack_recipient_code, is_active, is_verified")
    .single();

  if (insertError) {
    return NextResponse.json({ error: sanitizeMessage(insertError.message) }, { status: 500 });
  }

  // Auto-update pending payouts with the new bank account info
  await supabase
    .from("payouts")
    .update({
      bank_account_masked: masked,
      eligibility_flags: [], // Clear all flags — bank account now exists
    })
    .eq("landlord_id", user.id)
    .in("status", ["scheduled", "on_hold"]);

  return NextResponse.json({
    success: true,
    bankAccount: newAccount,
    recipientCode: recipientResult.data.recipientCode,
    message: "Bank details saved. Paystack transfer recipient created successfully.",
  }, { status: 201 });
}
