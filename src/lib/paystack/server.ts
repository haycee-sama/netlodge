/**
 * Paystack API client — server-only.
 *
 * Never import this in a client component. The secret key must never
 * be exposed to the browser.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

const PAYSTACK_BASE_URL = "https://api.paystack.co";

/** This rollout is TEST-mode only: live secret keys are rejected. */
export function isPaystackTestKey(secretKey: string | undefined): secretKey is string {
  return typeof secretKey === "string" && secretKey.startsWith("sk_test_");
}

function getPaystackTestSecretKey(): string | null {
  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  return isPaystackTestKey(secretKey) ? secretKey : null;
}

interface InitializeTxnParams {
  email: string;
  amountKobo: number;
  reference: string;
  callbackUrl: string;
  metadata?: Record<string, unknown>;
}

interface InitializeTxnResponse {
  status: boolean;
  message: string;
  data: {
    authorization_url: string;
    access_code: string;
    reference: string;
  };
}

interface VerifyTxnResponse {
  status: boolean;
  message: string;
  data: {
    id: number;
    reference: string;
    amount: number; // total amount charged (includes fees)
    requested_amount?: number; // amount we originally specified (excludes fees)
    currency: string;
    status: string;
    gateway_response: string;
    paid_at: string | null;
    created_at: string;
    channel: string;
    fees: number;
    customer: {
      email: string;
    };
  };
}

/**
 * Initialize a Paystack transaction.
 * Returns the authorization URL the user should be redirected to.
 */
export async function initializeTransaction(
  params: InitializeTxnParams,
): Promise<{ success: boolean; authorizationUrl?: string; reference?: string; error?: string; outcomeUnknown?: boolean }> {
  if (!Number.isSafeInteger(params.amountKobo) || params.amountKobo <= 0 ||
      !/^\S+@\S+\.\S+$/.test(params.email) ||
      !params.reference || params.reference.length > 100) {
    return { success: false, error: "Invalid Paystack checkout input" };
  }
  const secretKey = getPaystackTestSecretKey();
  if (!secretKey) {
    return { success: false, error: "Payments are temporarily unavailable. Please contact support." };
  }

  try {
    const response = await fetch(`${PAYSTACK_BASE_URL}/transaction/initialize`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        email: params.email,
        amount: params.amountKobo, // Paystack expects amount in kobo
        reference: params.reference,
        callback_url: params.callbackUrl,
        metadata: params.metadata,
        channels: ["card", "bank_transfer", "ussd"],
      }),
    });

    const data: InitializeTxnResponse = await response.json();

    if (!response.ok || !data.status) {
      const message = data.message || "Paystack initialization failed";
      const duplicateReference = /reference.{0,40}(already|exist|duplicate)|(?:already|duplicate).{0,40}reference/i.test(message);
      return { success: false, error: "The payment provider could not complete that request. Please try again or contact support.", outcomeUnknown: duplicateReference };
    }
    if (!data.data?.authorization_url || !data.data?.access_code || data.data.reference !== params.reference) {
      // Paystack accepted the request but returned an unusable response. The
      // transaction may exist; retain the same attempt/reference for recovery.
      return { success: false, error: "Paystack returned an invalid checkout reference or authorization URL", outcomeUnknown: true };
    }

    return {
      success: true,
      authorizationUrl: data.data.authorization_url,
      reference: data.data.reference,
    };
  } catch (err) {
    return {
      success: false,
      // A transport failure can happen after Paystack accepted the request.
      // Keep this attempt alive and retry with the same reference.
      outcomeUnknown: true,
      error: "The payment service is temporarily unavailable. Please try again or contact support.",
    };
  }
}

/**
 * Verify a Paystack transaction by reference.
 * This is the authoritative check — never trust the browser redirect.
 */
export async function verifyTransaction(
  reference: string,
): Promise<{ success: boolean; data?: VerifyTxnResponse["data"]; error?: string; notFound?: boolean }> {
  if (!reference || reference.length > 200) {
    return { success: false, error: "Invalid Paystack transaction reference" };
  }
  const secretKey = getPaystackTestSecretKey();
  if (!secretKey) {
    return { success: false, error: "Payments are temporarily unavailable. Please contact support." };
  }

  try {
    const response = await fetch(`${PAYSTACK_BASE_URL}/transaction/verify/${encodeURIComponent(reference)}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(15_000),
    });

    const data: VerifyTxnResponse = await response.json();

    if (!response.ok || !data.status) {
      const message = data.message || "Paystack verification failed";
      const notFound = response.status === 404 || /reference.{0,40}not found|no transaction.{0,40}reference/i.test(message);
      return { success: false, error: "The payment provider could not complete that request. Please try again or contact support.", notFound };
    }
    if (!data.data || data.data.reference !== reference) {
      return { success: false, error: "Paystack verification reference did not match the requested reference" };
    }

    return { success: true, data: data.data };
  } catch (err) {
    return {
      success: false,
      error: "The payment verification service is temporarily unavailable. Please try again.",
    };
  }
}

/**
 * Recover a refund after an ambiguous create request using Paystack's unique
 * refund reference. This is the only safe way to decide whether a timed-out
 * refund request was accepted.
 */
export async function getRefundByReference(
  paymentReference: string,
  refundReference: string,
): Promise<{
  success: boolean;
  refundId?: string;
  refundStatus?: string;
  refundReference?: string;
  transactionReference?: string;
  amountKobo?: number;
  currency?: string;
  notFound?: boolean;
  error?: string;
}> {
  if (!paymentReference || paymentReference.length > 200 ||
      !/^[A-Za-z0-9_-]{8,64}$/.test(refundReference)) {
    return { success: false, error: "Invalid Paystack refund reconciliation reference" };
  }
  const secretKey = getPaystackTestSecretKey();
  if (!secretKey) {
    return { success: false, error: "Payments are temporarily unavailable. Please contact support." };
  }

  // Paystack supports a caller-supplied unique refund reference. We list
  // refunds for the verified original transaction and match that reference
  // exactly after an ambiguous submission.
  const verified = await verifyTransaction(paymentReference);
  if (!verified.success || !verified.data?.id) {
    return { success: false, error: "The original payment could not be verified. Please try again or contact support." };
  }

  try {
    const response = await fetch(
      `${PAYSTACK_BASE_URL}/refund?transaction=${encodeURIComponent(String(verified.data.id))}&reference=${encodeURIComponent(refundReference)}&perPage=50&page=1`,
      {
        method: "GET",
        headers: { Authorization: `Bearer ${secretKey}`, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(10_000),
      },
    );
    const data = await response.json();
    if (!response.ok || !data.status) {
      return { success: false, notFound: response.status === 404, error: "Refund information is temporarily unavailable. Please try again." };
    }

    const rows = Array.isArray(data.data) ? data.data : [];
    const refund = rows.find((row: any) => row?.reference === refundReference);
    if (!refund) {
      return { success: false, notFound: true, error: "Paystack has no refund with this merchant reference yet" };
    }
    const id = refund.id;
    const status = String(refund.status ?? "");
    if (id === undefined || id === null ||
        !["pending", "processing", "needs-attention", "failed", "processed"].includes(status)) {
      return { success: false, error: "Paystack returned an incomplete refund record" };
    }
    return {
      success: true,
      refundId: String(id),
      refundStatus: status,
      refundReference,
      transactionReference: paymentReference,
      amountKobo: Number(refund.amount),
      currency: String(refund.currency ?? ""),
    };
  } catch (err) {
    return { success: false, error: "Refund information is temporarily unavailable. Please try again." };
  }
}

/**
 * Refund a Paystack transaction.
 *
 * Paystack supports full and partial refunds. The amount is in kobo.
 * If amount is omitted, Paystack refunds the full transaction amount.
 *
 * Returns the provider refund id and status. A stable NetLodge refund reference
 * is sent using Paystack's unique `reference` field for safe recovery.
 *
 * IMPORTANT: A successful return here means Paystack accepted the refund
 * request — the actual money movement may take time to settle. The
 * webhook will deliver a `refund.processed` event when the refund
 * completes, or the route handler can poll the verify endpoint.
 *
 * Test mode only — never call this with live credentials unless
 * explicitly authorized.
 */
export async function refundTransaction(
  reference: string,
  amountKobo: number,
  refundReference: string,
): Promise<{
  success: boolean;
  refundId?: string;
  refundStatus?: string;
  refundReference?: string;
  amountKobo?: number;
  currency?: string;
  transactionReference?: string;
  error?: string;
  outcomeUnknown?: boolean;
}> {
  if (!reference || reference.length > 200 ||
      !Number.isSafeInteger(amountKobo) || amountKobo <= 0 ||
      !/^[A-Za-z0-9_-]{8,64}$/.test(refundReference)) {
    return { success: false, error: "Invalid Paystack refund reference or amount" };
  }
  const secretKey = getPaystackTestSecretKey();
  if (!secretKey) {
    return { success: false, error: "Payments are temporarily unavailable. Please contact support." };
  }

  try {
    const body: Record<string, unknown> = { transaction: reference };
    body.amount = amountKobo;
    body.reference = refundReference;
    body.merchant_note = "NetLodge refund";

    const response = await fetch(`${PAYSTACK_BASE_URL}/refund`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });

    const data = await response.json();

    if (!response.ok || !data.status) {
      const message = data.message || "Paystack refund failed";
      const mayAlreadyExist = /already|duplicate|exists|pending/i.test(message);
      if (mayAlreadyExist && refundReference) {
        const recovered = await getRefundByReference(reference, refundReference);
        if (recovered.success &&
            recovered.amountKobo === amountKobo &&
            recovered.currency?.toUpperCase() === "NGN" &&
            recovered.transactionReference === reference) {
          return {
            success: true,
            refundId: recovered.refundId,
            refundStatus: recovered.refundStatus,
            refundReference,
            amountKobo: recovered.amountKobo,
            currency: recovered.currency,
            transactionReference: recovered.transactionReference,
          };
        }
      }
      return {
        success: false,
        error: "The payment provider could not complete that request. Please try again or contact support.",
        outcomeUnknown: mayAlreadyExist,
      };
    }

    const refundId = data.data?.id;
    const refundStatus = String(data.data?.status ?? "");
    const returnedReference = String(data.data?.reference ?? "");
    const returnedAmount = Number(data.data?.amount);
    const returnedCurrency = String(data.data?.currency ?? "").toUpperCase();
    if (refundId === undefined || refundId === null ||
        !["pending", "processing", "needs-attention", "failed", "processed"].includes(refundStatus) ||
        returnedReference !== refundReference ||
        returnedAmount !== amountKobo ||
        returnedCurrency !== "NGN") {
      // Paystack may have accepted the refund but returned an incomplete or
      // mismatched reference. Recover by the unique reference before marking
      // the outcome unknown; never issue a second refund.
      const recovered = await getRefundByReference(reference, refundReference);
      if (recovered.success &&
          recovered.amountKobo === amountKobo &&
          recovered.currency?.toUpperCase() === "NGN" &&
          recovered.transactionReference === reference) {
        return {
          success: true,
          refundId: recovered.refundId,
          refundStatus: recovered.refundStatus,
          refundReference,
          amountKobo: recovered.amountKobo,
          currency: recovered.currency,
          transactionReference: recovered.transactionReference,
        };
      }
      return {
        success: false,
        outcomeUnknown: true,
        error: "Paystack returned an incomplete refund response",
      };
    }
    return {
      success: true,
      refundId: String(refundId),
      refundStatus,
      refundReference: returnedReference,
      amountKobo: returnedAmount,
      currency: returnedCurrency,
      transactionReference: reference,
    };
  } catch (err) {
    if (refundReference) {
      const recovered = await getRefundByReference(reference, refundReference);
      if (recovered.success &&
          recovered.amountKobo === amountKobo &&
          recovered.currency?.toUpperCase() === "NGN" &&
          recovered.transactionReference === reference) {
        return {
          success: true,
          refundId: recovered.refundId,
          refundStatus: recovered.refundStatus,
          refundReference,
          amountKobo: recovered.amountKobo,
          currency: recovered.currency,
          transactionReference: recovered.transactionReference,
        };
      }
    }
    return {
      success: false,
      // A timeout/connection reset can occur after Paystack accepted the
      // refund. Do not retry unless the unique refund reference is reconciled.
      outcomeUnknown: true,
      error: "The refund service is temporarily unavailable. Please try again or contact support.",
    };
  }
}

/**
 * Retry a Paystack refund that entered needs-attention, using the customer's
 * verified Nigerian bank details. Paystack only accepts this endpoint for
 * refunds in the needs-attention state.
 */
export async function retryRefundWithCustomerDetails(params: {
  refundId: string;
  accountNumber: string;
  bankId: string;
}): Promise<{
  success: boolean;
  refundId?: string;
  refundStatus?: string;
  error?: string;
  outcomeUnknown?: boolean;
}> {
  if (!/^\d+$/.test(params.refundId) ||
      !/^\d{10}$/.test(params.accountNumber) ||
      !/^\d+$/.test(params.bankId)) {
    return { success: false, outcomeUnknown: false, error: "Invalid Paystack refund retry details" };
  }
  const secretKey = getPaystackTestSecretKey();
  if (!secretKey) {
    return { success: false, outcomeUnknown: false, error: "Payments are temporarily unavailable. Please contact support." };
  }

  try {
    const response = await fetch(
      `${PAYSTACK_BASE_URL}/refund/retry_with_customer_details/${encodeURIComponent(params.refundId)}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secretKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          refund_account_details: {
            currency: "NGN",
            account_number: params.accountNumber,
            bank_id: params.bankId,
          },
        }),
        signal: AbortSignal.timeout(15_000),
      },
    );
    const data = await response.json();
    if (!response.ok || !data.status) {
      return {
        success: false,
        outcomeUnknown: false,
        error: "The refund could not be retried. Please try again or contact support.",
      };
    }

    const returnedId = data.data?.id;
    const returnedStatus = String(data.data?.status ?? "");
    if (returnedId === undefined || returnedId === null ||
        !["pending", "processing", "needs-attention", "failed", "processed"].includes(returnedStatus)) {
      return {
        success: false,
        outcomeUnknown: true,
        error: "Paystack returned an incomplete refund retry response",
      };
    }
    return { success: true, refundId: String(returnedId), refundStatus: returnedStatus };
  } catch (err) {
    return {
      success: false,
      outcomeUnknown: true,
      error: "The refund retry service is temporarily unavailable. Please try again or contact support.",
    };
  }
}

/**
 * Verify Paystack webhook signatures.
 *
 * Modern Paystack-Signature:
 *   t=<unix-seconds>,v1=<key-id>:<HMAC-SHA512>
 * HMAC input is `<timestamp>.<raw-body>`, using the dashboard signing
 * secret. Multiple v1 signatures are supported during secret rotation.
 *
 * Legacy X-Paystack-Signature remains HMAC-SHA512(secret, raw-body).
 */
export function verifyWebhookSignature(
  rawBody: string,
  signature: string,
  secret: string | string[],
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  try {
    const secrets = (Array.isArray(secret) ? secret : [secret])
      .filter((value): value is string => typeof value === "string" && value.length > 0);
    if (typeof rawBody !== "string" || !signature || secrets.length === 0) return false;

    // Modern, timestamped signing-secret header.
    if (signature.trimStart().startsWith("t=")) {
      let timestamp: number | null = null;
      const signatures: string[] = [];

      for (const part of signature.split(",")) {
        const separator = part.indexOf("=");
        if (separator <= 0) return false;
        const key = part.slice(0, separator).trim();
        const value = part.slice(separator + 1).trim();

        if (key === "t") {
          if (timestamp !== null || !/^\d+$/.test(value)) return false;
          timestamp = Number(value);
          if (!Number.isSafeInteger(timestamp)) return false;
        } else if (key === "v1") {
          const colon = value.indexOf(":");
          if (colon <= 0) return false;
          const keyId = value.slice(0, colon);
          const digest = value.slice(colon + 1);
          if (!/^whk_[A-Za-z0-9_-]{1,128}$/.test(keyId) || !/^[a-f0-9]{128}$/i.test(digest)) {
            return false;
          }
          signatures.push(digest.toLowerCase());
        }
      }

      if (timestamp === null || signatures.length === 0 ||
          Math.abs(nowSeconds - timestamp) > 300) return false;

      const message = `${timestamp}.${rawBody}`;
      for (const candidateSecret of secrets) {
        const expected = createHmac("sha512", candidateSecret).update(message).digest();
        for (const candidateSignature of signatures) {
          const received = Buffer.from(candidateSignature, "hex");
          if (received.length === expected.length && timingSafeEqual(expected, received)) return true;
        }
      }
      return false;
    }

    // Legacy X-Paystack-Signature has no timestamp or key identifier.
    if (!/^[a-f0-9]{128}$/i.test(signature)) return false;
    const received = Buffer.from(signature.toLowerCase(), "hex");
    for (const candidateSecret of secrets) {
      const expected = createHmac("sha512", candidateSecret).update(rawBody).digest();
      if (received.length === expected.length && timingSafeEqual(expected, received)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Transfer API — for landlord payouts
// These functions use the Paystack Transfer API to send money TO landlords.
// In test mode (sk_test_*), transfers succeed immediately with no real money.
// ---------------------------------------------------------------------------

export interface BankListItem {
  id?: number;
  name: string;
  slug: string;
  code: string;
  longname: string;
  gateway?: string | null;
  active: boolean;
}

/**
 * List all banks supported by Paystack for transfers.
 * Used to populate the bank dropdown on the landlord's bank details form.
 */
export async function listBanks(): Promise<{ data: BankListItem[] | null; error: string | null }> {
  const secretKey = getPaystackTestSecretKey();
  if (!secretKey) return { data: null, error: "Payments are temporarily unavailable. Please contact support." };

  try {
    const res = await fetch(`${PAYSTACK_BASE_URL}/bank?country=nigeria&use_cursor=false`, {
      headers: { Authorization: `Bearer ${secretKey}` },
      signal: AbortSignal.timeout(15_000),
    });
    const json = await res.json();
    if (!json.status) return { data: null, error: "Bank information is temporarily unavailable. Please try again." };
    return { data: json.data as BankListItem[], error: null };
  } catch (e: any) {
    return { data: null, error: "The payment provider is temporarily unavailable. Please try again or contact support." };
  }
}

export interface CreateRecipientResult {
  recipientCode: string;
  recipientId: number;
}

/**
 * Create a Paystack transfer recipient for a landlord.
 * The recipient_code is stored in landlord_bank_accounts and used to
 * initiate transfers when payouts are processed.
 */
export async function createTransferRecipient(params: {
  accountName: string;
  accountNumber: string;
  bankCode: string;
}): Promise<{ data: CreateRecipientResult | null; error: string | null }> {
  if (!params.accountName?.trim() || params.accountName.trim().length > 100 ||
      !/^\d{10}$/.test(params.accountNumber) || !/^\d{2,6}$/.test(params.bankCode)) {
    return { data: null, error: "Invalid transfer recipient details" };
  }
  const secretKey = getPaystackTestSecretKey();
  if (!secretKey) return { data: null, error: "Payments are temporarily unavailable. Please contact support." };

  try {
    const res = await fetch(`${PAYSTACK_BASE_URL}/transferrecipient`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        type: "nuban",
        name: params.accountName,
        account_number: params.accountNumber,
        bank_code: params.bankCode,
        currency: "NGN",
      }),
    });
    const json = await res.json();
    if (!json.status) return { data: null, error: "The bank account could not be saved. Please check the details and try again." };
    return {
      data: {
        recipientCode: json.data.recipient_code as string,
        recipientId: json.data.id as number,
      },
      error: null,
    };
  } catch (e: any) {
    return { data: null, error: "The payment provider is temporarily unavailable. Please try again or contact support." };
  }
}

/**
 * Initiate a transfer to a recipient. In test mode, the transfer succeeds
 * immediately (no real money moves). In live mode, the transfer may be
 * pending until Paystack processes it.
 */
export async function initiateTransfer(params: {
  amountKobo: number;
  recipientCode: string;
  reference: string;
  reason?: string;
}): Promise<{ data: { transferCode: string; status: string } | null; error: string | null; outcomeUnknown?: boolean }> {
  if (!Number.isSafeInteger(params.amountKobo) || params.amountKobo <= 0 ||
      !params.recipientCode || params.recipientCode.length > 100 ||
      !params.reference || params.reference.length > 100 ||
      (params.reason !== undefined && params.reason.length > 500)) {
    return { data: null, error: "Invalid Paystack transfer input" };
  }
  const secretKey = getPaystackTestSecretKey();
  if (!secretKey) return { data: null, error: "Payments are temporarily unavailable. Please contact support." };

  try {
    const res = await fetch(`${PAYSTACK_BASE_URL}/transfer`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        source: "balance",
        amount: params.amountKobo,
        recipient: params.recipientCode,
        reference: params.reference,
        reason: params.reason || "NetLodge payout",
      }),
    });
    const json = await res.json();
    if (!res.ok || !json.status) {
      const message = json.message || "Failed to initiate transfer";
      const mayAlreadyExist = /already|duplicate|exists|pending/i.test(message);
      return { data: null, error: "The payment provider could not complete that request. Please try again or contact support.", outcomeUnknown: mayAlreadyExist };
    }
    const transferCode = json.data?.transfer_code;
    const transferStatus = json.data?.status;
    if (typeof transferCode !== "string" || !transferCode || typeof transferStatus !== "string" || !transferStatus) {
      return { data: null, error: "Paystack accepted the transfer but returned an incomplete response", outcomeUnknown: true };
    }
    return {
      data: { transferCode, status: transferStatus },
      error: null,
      outcomeUnknown: false,
    };
  } catch (e: any) {
    // A timeout or connection reset may occur after Paystack accepted the
    // transfer. The caller must verify this exact reference before retrying.
    return { data: null, error: "The transfer service is temporarily unavailable. Please try again or contact support.", outcomeUnknown: true };
  }
}

/** Verify an existing Paystack transfer by the merchant reference. */
export async function verifyTransfer(reference: string): Promise<{
  success: boolean;
  data?: {
    reference: string;
    amount: number;
    currency: string;
    status: string;
    transfer_code?: string;
    id?: number;
    fee_charged?: number;
    fees_breakdown?: unknown;
  };
  error?: string;
  notFound?: boolean;
}> {
  if (!/^[a-z0-9_-]{16,50}$/.test(reference)) {
    return { success: false, error: "Invalid Paystack transfer reference" };
  }
  const secretKey = getPaystackTestSecretKey();
  if (!secretKey) {
    return { success: false, error: "Payments are temporarily unavailable. Please contact support." };
  }
  try {
    const response = await fetch(
      `${PAYSTACK_BASE_URL}/transfer/verify/${encodeURIComponent(reference)}`,
      {
        method: "GET",
        headers: { Authorization: `Bearer ${secretKey}` },
        signal: AbortSignal.timeout(15_000),
      },
    );
    const json = await response.json();
    if (!response.ok || !json.status || !json.data) {
      const message = json.message || "Paystack transfer verification failed";
      return {
        success: false,
        error: "The payment provider could not complete that request. Please try again or contact support.",
        notFound: response.status === 404 || /transfer.{0,40}not found|reference.{0,40}not found/i.test(message),
      };
    }
    return {
      success: true,
      data: {
        reference: String(json.data.reference ?? ""),
        amount: Number(json.data.amount),
        currency: String(json.data.currency ?? "").toUpperCase(),
        status: String(json.data.status ?? ""),
        transfer_code: typeof json.data.transfer_code === "string" ? json.data.transfer_code : undefined,
        id: typeof json.data.id === "number" ? json.data.id : undefined,
        fee_charged: Number.isSafeInteger(json.data.fee_charged) && json.data.fee_charged >= 0
          ? json.data.fee_charged
          : undefined,
        fees_breakdown: json.data.fees_breakdown ?? null,
      },
    };
  } catch (error) {
    return { success: false, error: "The transfer verification service is temporarily unavailable. Please try again." };
  }
}

/** Finalize a Paystack transfer that is awaiting merchant OTP approval. */
export async function finalizeTransfer(
  transferCode: string,
  otp: string,
): Promise<{ data: { status: string; reference?: string; transferCode?: string } | null; error: string | null; outcomeUnknown?: boolean }> {
  if (!/^TRF_[A-Za-z0-9_-]+$/.test(transferCode) || !/^\d{4,8}$/.test(otp)) {
    return { data: null, error: "A valid transfer code and OTP are required.", outcomeUnknown: false };
  }
  const secretKey = getPaystackTestSecretKey();
  if (!secretKey) {
    return { data: null, error: "Payments are temporarily unavailable. Please contact support.", outcomeUnknown: false };
  }
  try {
    const response = await fetch(`${PAYSTACK_BASE_URL}/transfer/finalize_transfer`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ transfer_code: transferCode, otp }),
      signal: AbortSignal.timeout(15_000),
    });
    const json = await response.json();
    if (!response.ok || !json.status) {
      return { data: null, error: "The transfer could not be finalized. Please try again or contact support.", outcomeUnknown: false };
    }
    return {
      data: {
        status: String(json.data?.status ?? ""),
        reference: typeof json.data?.reference === "string" ? json.data.reference : undefined,
        transferCode: typeof json.data?.transfer_code === "string" ? json.data.transfer_code : transferCode,
      },
      error: null,
      outcomeUnknown: false,
    };
  } catch (error) {
    return {
      data: null,
      error: "The transfer service is temporarily unavailable. Please try again or contact support.",
      outcomeUnknown: true,
    };
  }
}

// ===========================================================================
// Phase 2A: Bank account verification (resolve_account)
// ===========================================================================

export interface ResolveAccountResult {
  accountNumber: string;
  accountName: string;
  bankCode: string;
}

export async function resolveBankAccount(params: {
  accountNumber: string;
  bankCode: string;
}): Promise<{ data: ResolveAccountResult | null; error: string | null }> {
  const secretKey = getPaystackTestSecretKey();
  if (!secretKey) return { data: null, error: "Payments are temporarily unavailable. Please contact support." };
  if (!/^\d{10}$/.test(params.accountNumber)) {
    return { data: null, error: "Account number must be exactly 10 digits" };
  }
  if (!params.bankCode || !/^\d{2,6}$/.test(params.bankCode)) {
    return { data: null, error: "Invalid bank code format" };
  }
  try {
    const url = `${PAYSTACK_BASE_URL}/bank/resolve?account_number=${encodeURIComponent(params.accountNumber)}&bank_code=${encodeURIComponent(params.bankCode)}`;
    const res = await fetch(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${secretKey}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
    const json = await res.json();
    if (!json.status || !json.data) {
      return { data: null, error: "We could not verify this bank account. Check the details and try again." };
    }
    return {
      data: {
        accountNumber: json.data.account_number as string,
        accountName: json.data.account_name as string,
        bankCode: params.bankCode,
      },
      error: null,
    };
  } catch (e: any) {
    return { data: null, error: "The account verification service is temporarily unavailable. Please try again." };
  }
}

export function namesMatch(nameA: string, nameB: string): boolean {
  const normalize = (s: string) =>
    (s || "").toLowerCase().replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
  const a = normalize(nameA);
  const b = normalize(nameB);
  if (!a || !b) return false;
  if (a === b) return true;
  const tokensA = new Set(a.split(" "));
  const tokensB = new Set(b.split(" "));
  const [shorter, longer] = tokensA.size <= tokensB.size ? [tokensA, tokensB] : [tokensB, tokensA];
  for (const token of shorter) {
    if (!longer.has(token)) return false;
  }
  return true;
}

// ===========================================================================
// Phase 2A: Payment-method-aware Paystack fee calculation
// ===========================================================================
// Official Paystack Nigeria pricing (verified 2026-11-04 from paystack.com/pricing):
//
//   Local cards:        1.5% + ₦100, capped at ₦2,000
//                        ₦100 flat fee WAIVED for transactions ≤ ₦2,500
//   International cards: 3.9% + ₦100 (no cap)
//   Bank transfers:     Flat fee only — NO percentage
//                        ≤ ₦5,000 → ₦10
//                        ₦5,001 – ₦50,000 → ₦25
//                        > ₦50,000 → ₦50
//   USSD:               1.5% + ₦100, capped at ₦2,000
//                        ₦100 flat fee WAIVED for transactions ≤ ₦2,500
//   Mobile money:       Not published by Paystack — use actual verify.data.fees only
//   Apple Pay:          Not published by Paystack — use actual verify.data.fees only
//   Bank account debits: Not published by Paystack — use actual verify.data.fees only
//   EFT:                Not published by Paystack — use actual verify.data.fees only
//
// The ACTUAL fee is always taken from Paystack's verify response (data.fees)
// and stored in payments.actual_fee_kobo. The estimated fee calculated here
// is stored in payments.estimated_fee_kobo for display + reconciliation.

export const FEE_SCHEDULE_VERSION = "paystack-ng-2026-11";

export type PaystackPaymentMethod =
  | "card-local"
  | "card-international"
  | "bank_transfer"
  | "ussd"
  | "mobile_money"
  | "bank"
  | "eft"
  | "apple_pay";

export interface FeeCalcResult {
  method: PaystackPaymentMethod;
  feeKobo: number;
  ratePct: number;
  flatFeeKobo: number;
  capped: boolean;
  version: string;
}

const FLAT_FEE_KOBO = 10_000;       // ₦100 in kobo
const CAP_KOBO = 200_000;            // ₦2,000 in kobo
const SMALL_TXN_THRESHOLD_KOBO = 250_000; // ₦2,500 in kobo — below this, flat fee waived

export function classifyPaymentMethod(
  channel: string,
  countryCode?: string,
): PaystackPaymentMethod {
  switch ((channel || "").toLowerCase()) {
    case "bank_transfer": return "bank_transfer";
    case "ussd": return "ussd";
    case "mobile_money": return "mobile_money";
    case "bank": return "bank";
    case "eft": return "eft";
    case "apple_pay": return "apple_pay";
    case "card":
    default:
      return countryCode && countryCode.toUpperCase() !== "NG"
        ? "card-international"
        : "card-local";
  }
}

export function calculatePaystackFee(
  amountKobo: number,
  method: PaystackPaymentMethod,
): FeeCalcResult {
  switch (method) {
    case "card-local":
    case "ussd": {
      // 1.5% + ₦100, capped at ₦2,000
      // ₦100 waived for transactions ≤ ₦2,500
      const pctFee = Math.floor((amountKobo * 15) / 1000); // 1.5%
      const flatFee = amountKobo <= SMALL_TXN_THRESHOLD_KOBO ? 0 : FLAT_FEE_KOBO;
      const raw = pctFee + flatFee;
      const capped = raw > CAP_KOBO;
      return {
        method,
        feeKobo: Math.min(raw, CAP_KOBO),
        ratePct: 1.5,
        flatFeeKobo: flatFee,
        capped,
        version: FEE_SCHEDULE_VERSION,
      };
    }

    case "card-international": {
      // 3.9% + ₦100, no cap
      const pctFee = Math.floor((amountKobo * 39) / 1000); // 3.9%
      return {
        method,
        feeKobo: pctFee + FLAT_FEE_KOBO,
        ratePct: 3.9,
        flatFeeKobo: FLAT_FEE_KOBO,
        capped: false,
        version: FEE_SCHEDULE_VERSION,
      };
    }

    case "bank_transfer": {
      // Flat fee only, no percentage
      // ≤ ₦5,000 → ₦10 (1,000 kobo)
      // ₦5,001 – ₦50,000 → ₦25 (2,500 kobo)
      // > ₦50,000 → ₦50 (5,000 kobo)
      let flatFee: number;
      if (amountKobo <= 500_000) {
        flatFee = 1_000; // ₦10
      } else if (amountKobo <= 5_000_000) {
        flatFee = 2_500; // ₦25
      } else {
        flatFee = 5_000; // ₦50
      }
      return {
        method,
        feeKobo: flatFee,
        ratePct: 0,
        flatFeeKobo: flatFee,
        capped: false,
        version: FEE_SCHEDULE_VERSION,
      };
    }

    case "mobile_money":
    case "bank":
    case "eft":
    case "apple_pay": {
      // Paystack does not publish fees for these channels.
      // Return 0 estimate — the ACTUAL fee from verify.data.fees will be used.
      // Reconciliation will flag if the actual fee is significantly different.
      return {
        method,
        feeKobo: 0,
        ratePct: 0,
        flatFeeKobo: 0,
        capped: false,
        version: FEE_SCHEDULE_VERSION,
      };
    }

    default: {
      // Unknown method — default to local card estimate
      const pctFee = Math.floor((amountKobo * 15) / 1000);
      const flatFee = amountKobo <= SMALL_TXN_THRESHOLD_KOBO ? 0 : FLAT_FEE_KOBO;
      const raw = pctFee + flatFee;
      return {
        method: "card-local",
        feeKobo: Math.min(raw, CAP_KOBO),
        ratePct: 1.5,
        flatFeeKobo: flatFee,
        capped: raw > CAP_KOBO,
        version: FEE_SCHEDULE_VERSION,
      };
    }
  }
}

export function estimatePaystackFeeAtInitiation(amountKobo: number): FeeCalcResult {
  // At initiation we don't know which channel the student will use.
  // Default to local card rate (most common for Nigerian students).
  return calculatePaystackFee(amountKobo, "card-local");
}
