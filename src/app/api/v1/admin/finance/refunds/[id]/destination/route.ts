/** Finance-only access to the verified destination for a refund. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClient } from "@/lib/api/service-client";
import { decryptRefundAccountNumber } from "@/lib/finance/refund-destination-crypto";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid refund id");
    const { profileId } = await requirePermission("finance.refunds.approve");
    const limited = await enforceRateLimit(profileId + ":finance:refund-destination:read", "read");
    if (limited) return limited;
    const svc = serviceClient() as any;
    const { data: refund, error: refundError } = await svc.from("refunds")
      .select("id, support_ticket_id").eq("id", parsed.data).maybeSingle();
    if (refundError) return fail("internal_error", "Could not load refund");
    if (!refund?.support_ticket_id) return fail("not_found", "Refund destination not available");
    const { data: destination, error } = await svc.from("refund_destinations")
      .select("account_name, bank_code, bank_name, account_number_ciphertext, account_number_nonce, account_number_auth_tag, account_number_last4")
      .eq("support_ticket_id", refund.support_ticket_id).maybeSingle();
    if (error) return fail("internal_error", "Could not load refund destination");
    if (!destination) return ok(null);
    let accountNumber: string;
    try {
      accountNumber = decryptRefundAccountNumber({
        ciphertext: destination.account_number_ciphertext,
        nonce: destination.account_number_nonce,
        authTag: destination.account_number_auth_tag,
      });
    } catch {
      return fail("internal_error", "Refund destination could not be decrypted");
    }
    const { error: auditError } = await svc.from("audit_logs").insert({
      action: "finance.refund.destination.viewed",
      actor_user_id: profileId,
      resource_type: "refund",
      resource_id: refund.id,
      severity: "info",
      new_value: { bank_name: destination.bank_name, account_number_last4: destination.account_number_last4 },
    });
    if (auditError) return fail("internal_error", "Could not record refund destination access");
    return ok({
      account_name: destination.account_name,
      bank_code: destination.bank_code,
      bank_name: destination.bank_name,
      account_number: accountNumber,
    });
  });
}
