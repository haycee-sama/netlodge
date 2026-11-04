/**
 * SMS categories — typed enum for the sms_log.category column.
 *
 * Only critical notifications are sent via SMS. Marketing SMS is
 * prohibited (NDPA compliance).
 */

export type SmsCategory =
  | "booking_confirmation"
  | "payment_failure"
  | "booking_cancellation"
  | "verification_decision"
  | "payout_settlement"
  | "dispute_update"
  | "account_deletion_warning"
  | "critical_alert";

/**
 * SMS message templates. Each returns the message string given the
 * relevant parameters.
 *
 * Messages are kept short (under 160 chars where possible) to fit in a
 * single SMS segment.
 */
export const SmsTemplates = {
  bookingConfirmation: (reference: string, propertyName: string, amountNgn: string) =>
    `NetLodge: Booking ${reference} confirmed at ${propertyName}. Amount: ${amountNgn}. Receipt sent to email.`,

  paymentFailure: (reference: string) =>
    `NetLodge: Payment failed for booking ${reference}. Please try again at netlodge.vercel.app/bookings`,

  bookingCancellation: (reference: string, byParty: "landlord" | "admin") =>
    `NetLodge: Booking ${reference} cancelled by ${byParty}. Full refund will be processed. Check email for details.`,

  verificationDecision: (decision: "approved" | "rejected", tier: string) =>
    `NetLodge: Your ${tier} verification was ${decision}.${decision === "rejected" ? " Please check email for details." : ""}`,

  payoutSettlement: (amountNgn: string, bankLast4: string) =>
    `NetLodge: Payout of ${amountNgn} settled to account ending ${bankLast4}. Check email for breakdown.`,

  disputeUpdate: (disputeRef: string, status: string) =>
    `NetLodge: Dispute ${disputeRef} updated to "${status}". Check email for details.`,

  accountDeletionWarning: (deletionDate: string) =>
    `NetLodge: Your account will be deleted on ${deletionDate}. To cancel, sign in and visit Settings.`,
} as const;
