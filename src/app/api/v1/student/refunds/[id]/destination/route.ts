import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { listBanks, resolveBankAccount } from "@/lib/paystack/server";
import { decryptRefundAccountNumber, encryptRefundAccountNumber } from "@/lib/finance/refund-destination-crypto";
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
    const destinationValues = {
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
      updated_at: new Date().toISOString(),
    };

    const { data: existing, error: existingError } = await svc.from("refund_destinations")
      .select("bank_code, account_number_ciphertext, account_number_nonce, account_number_auth_tag")
      .eq("support_ticket_id", ticketId.data)
      .eq("requester_id", profileId)
      .maybeSingle();
    if (existingError) return fail("internal_error", "Could not check the saved refund destination");

    if (existing) {
      let existingAccountNumber: string;
      try {
        existingAccountNumber = decryptRefundAccountNumber({
          ciphertext: existing.account_number_ciphertext,
          nonce: existing.account_number_nonce,
          authTag: existing.account_number_auth_tag,
        });
      } catch {
        return fail("internal_error", "The saved refund destination could not be verified");
      }

      // A repeated submission of the same details is idempotent. A changed
      // destination is accepted only after Paystack explicitly requests it.
      if (existing.bank_code === bank.code && existingAccountNumber === resolved.data.accountNumber) {
        return ok({ account_name: resolved.data.accountName, bank_name: bank.name, account_number_last4: encrypted.last4, submitted: true });
      }
      const { data: refund, error: refundError } = await svc.from("refunds")
        .select("provider_status")
        .eq("support_ticket_id", ticketId.data)
        .eq("requested_by", profileId)
        .maybeSingle();
      if (refundError) return fail("internal_error", "Could not check refund processing status");
      if (refund?.provider_status !== "needs-attention") {
        return fail("conflict", "Destination details can only be changed when Paystack requests updated bank information");
      }
      const { error: updateError } = await svc.from("refund_destinations")
        .update(destinationValues)
        .eq("support_ticket_id", ticketId.data)
        .eq("requester_id", profileId);
      if (updateError) return fail("internal_error", "Could not update refund destination");
    } else {
      const { error: insertError } = await svc.from("refund_destinations").insert(destinationValues);
      if (insertError) return fail("internal_error", "Could not securely save refund destination");
    }

    return ok({ account_name: resolved.data.accountName, bank_name: bank.name, account_number_last4: encrypted.last4, submitted: true });
  });
}
