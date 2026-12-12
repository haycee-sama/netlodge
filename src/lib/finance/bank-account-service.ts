import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { createTransferRecipient, listBanks, namesMatch, resolveBankAccount } from "@/lib/paystack/server";

export type SafeBankAccount = {
  id: string;
  account_name: string;
  account_number_masked: string;
  bank_name: string;
  bank_code: string;
  is_verified: boolean;
  is_default: boolean;
  created_at: string;
};

function presentAccount(row: any): SafeBankAccount {
  const accountNumber = String(row.account_number ?? "");
  return {
    id: row.id,
    account_name: row.account_name,
    account_number_masked: accountNumber.length === 10 ? `••••••${accountNumber.slice(-4)}` : "••••",
    bank_name: row.bank_name,
    bank_code: row.bank_code,
    is_verified: Boolean(row.is_verified),
    is_default: Boolean(row.is_default),
    created_at: row.created_at,
  };
}

export async function listOwnBankAccounts(profileId: string) {
  const supabase = await createTypedClient();
  const { data, error } = await supabase.from("bank_accounts")
    .select("id,account_name,account_number,bank_name,bank_code,is_verified,is_default,created_at")
    .eq("user_id", profileId)
    .order("is_default", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) return { data: null, error: "Could not load saved bank accounts." };
  return { data: (data ?? []).map(presentAccount), error: null };
}

export async function verifyAndSaveOwnBankAccount(
  profileId: string,
  input: { account_number: string; bank_code: string },
) {
  const supabase = await createTypedClient();
  const { data: profile, error: profileError } = await supabase.from("profiles")
    .select("first_name,last_name").eq("id", profileId).maybeSingle();
  if (profileError || !profile) {
    return { data: null, error: "Your profile name could not be verified. Update your profile before adding a payout account." };
  }
  const profileName = [profile.first_name, profile.last_name].filter(Boolean).join(" ").trim();
  if (!profileName) {
    return { data: null, error: "Add your first and last name to your profile before adding a payout account." };
  }

  const bankList = await listBanks();
  if (bankList.error || !bankList.data) {
    return { data: null, error: "The bank directory is temporarily unavailable. Please try again." };
  }
  const bank = bankList.data.find(item => item.code === input.bank_code && item.active);
  if (!bank) return { data: null, error: "Select an active bank supported by Paystack." };

  const resolved = await resolveBankAccount({
    accountNumber: input.account_number,
    bankCode: input.bank_code,
  });
  if (resolved.error || !resolved.data) {
    return { data: null, error: resolved.error ?? "Paystack could not verify this account." };
  }
  if (!namesMatch(profileName, resolved.data.accountName)) {
    return {
      data: null,
      error: "The bank account name does not match your NetLodge profile. Update your profile or use an account in your own name.",
    };
  }

  const svc = serviceClient();
  const { data: existing, error: existingError } = await svc.from("bank_accounts")
    .select("id,is_verified,verification_reference,is_default")
    .eq("user_id", profileId)
    .eq("account_number", resolved.data.accountNumber)
    .eq("bank_code", input.bank_code)
    .maybeSingle();
  if (existingError) return { data: null, error: "Could not check your saved bank accounts." };
  if (existing?.is_verified && existing.verification_reference) {
    const { data: saved } = await svc.from("bank_accounts")
      .select("id,account_name,account_number,bank_name,bank_code,is_verified,is_default,created_at")
      .eq("id", existing.id).single();
    return { data: saved ? presentAccount(saved) : null, error: saved ? null : "Could not load the verified account." };
  }

  const recipient = await createTransferRecipient({
    accountName: resolved.data.accountName,
    accountNumber: resolved.data.accountNumber,
    bankCode: input.bank_code,
  });
  if (recipient.error || !recipient.data?.recipientCode) {
    return { data: null, error: recipient.error ?? "Paystack could not register this payout recipient." };
  }

  const { count } = await svc.from("bank_accounts")
    .select("id", { count: "exact", head: true }).eq("user_id", profileId);
  const values = {
    user_id: profileId,
    account_name: resolved.data.accountName,
    account_number: resolved.data.accountNumber,
    bank_code: input.bank_code,
    bank_name: bank.longname || bank.name,
    is_verified: true,
    verification_reference: recipient.data.recipientCode,
    is_default: (count ?? 0) === 0,
    updated_at: new Date().toISOString(),
  };

  const save = existing
    ? await svc.from("bank_accounts").update(values).eq("id", existing.id)
      .select("id,account_name,account_number,bank_name,bank_code,is_verified,is_default,created_at").single()
    : await svc.from("bank_accounts").insert(values)
      .select("id,account_name,account_number,bank_name,bank_code,is_verified,is_default,created_at").single();

  if (save.error || !save.data) {
    return { data: null, error: "Paystack verified the account, but NetLodge could not save it. You can safely submit the same account again." };
  }
  return { data: presentAccount(save.data), error: null };
}
