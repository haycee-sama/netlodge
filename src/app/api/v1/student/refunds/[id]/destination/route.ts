import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { listBanks, resolveBankAccount } from "@/lib/paystack/server";
import { encryptRefundAccountNumber } from "@/lib/finance/refund-destination-crypto";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";
const schema = z.object({ account_number: z.string().regex(/^\d{10}$/), bank_code: z.string().regex(/^\d{2,6}$/) }).strict();

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const ticketId = uuidSchema.safeParse(id);
    if (!ticketId.success) return fail("invalid_uuid", "Invalid refund request");
    const { profileId } = await requirePermission("student.refunds.read_own");
    const limited = await enforceRateLimit(profileId + ":student:refund-destination:read", "read");
    if (limited) return limited;
    const supabase = await createTypedClient();
    const { data: ticket, error: ticketError } = await supabase.from("support_tickets")
      .select("id").eq("id", ticketId.data).eq("requester_id", profileId).eq("category", "refund_enquiry").maybeSingle();
    if (ticketError || !ticket) return fail("not_found", "Refund request not available");
    const svc = serviceClient() as any;
    const { data, error } = await svc.from("refund_destinations")
      .select("account_name, bank_name, account_number_last4, created_at")
      .eq("support_ticket_id", ticketId.data).eq("requester_id", profileId).maybeSingle();
    if (error) return fail("internal_error", "Could not load refund destination");
    return ok(data ?? null);
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const ticketId = uuidSchema.safeParse(id);
    if (!ticketId.success) return fail("invalid_uuid", "Invalid refund request");
    const { profileId } = await requirePermission("student.refunds.read_own");
    const limited = await enforceRateLimit(profileId + ":student:refund-destination:write", "mutation");
    if (limited) return limited;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = schema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Enter a valid 10-digit account number and bank");
    const supabase = await createTypedClient();
    const { data: ticket, error: ticketError } = await supabase.from("support_tickets")
      .select("id, status").eq("id", ticketId.data).eq("requester_id", profileId).eq("category", "refund_enquiry").maybeSingle();
    if (ticketError || !ticket) return fail("not_found", "Refund request not available");
    if (["resolved", "closed", "rejected"].includes(ticket.status)) return fail("conflict", "This refund request is no longer accepting destination details");
    const [banks, resolved] = await Promise.all([
      listBanks(),
      resolveBankAccount({ accountNumber: parsed.data.account_number, bankCode: parsed.data.bank_code }),
    ]);
    if (banks.error || !banks.data || resolved.error || !resolved.data) return fail("validation_failed", "Could not verify the bank account. Check the details and try again.");
    const bank = banks.data.find(item => item.active && item.code === parsed.data.bank_code);
    if (!bank) return fail("validation_failed", "Select a supported Nigerian bank");
    const providerBankId = Number(bank.id);
    if (!Number.isSafeInteger(providerBankId) || providerBankId <= 0) {
      return fail("validation_failed", "This bank is temporarily unavailable for automated refund processing. Select another supported bank.");
    }
    let encrypted;
    try { encrypted = encryptRefundAccountNumber(resolved.data.accountNumber); }
    catch { return fail("internal_error", "Secure refund destination storage is not configured"); }
    const svc = serviceClient() as any;
    const { error } = await svc.from("refund_destinations").insert({
      support_ticket_id: ticketId.data,
      requester_id: profileId,
      account_name: resolved.data.accountName,
      bank_code: bank.code,
      provider_bank_id: String(providerBankId),
      bank_name: bank.name,
      account_number_ciphertext: encrypted.ciphertext,
      account_number_nonce: encrypted.nonce,
      account_number_auth_tag: encrypted.authTag,
      account_number_last4: encrypted.last4,
    });
    if (error) {
      if (error.code === "23505") return fail("conflict", "A refund destination has already been submitted for this request");
      return fail("internal_error", "Could not securely save refund destination");
    }
    return ok({ account_name: resolved.data.accountName, bank_name: bank.name, account_number_last4: encrypted.last4, submitted: true });
  });
}
