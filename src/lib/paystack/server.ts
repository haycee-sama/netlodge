/**
 * Paystack API client — server-only.
 *
 * Never import this in a client component. The secret key must never
 * be exposed to the browser.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

const PAYSTACK_BASE_URL = "https://api.paystack.co";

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
    requested_amount: number; // amount we originally specified (excludes fees)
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
): Promise<{ success: boolean; authorizationUrl?: string; reference?: string; error?: string }> {
  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) {
    return { success: false, error: "PAYSTACK_SECRET_KEY is not configured" };
  }

  try {
    const response = await fetch(`${PAYSTACK_BASE_URL}/transaction/initialize`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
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
      return { success: false, error: data.message || "Paystack initialization failed" };
    }

    return {
      success: true,
      authorizationUrl: data.data.authorization_url,
      reference: data.data.reference,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Network error during Paystack initialization",
    };
  }
}

/**
 * Verify a Paystack transaction by reference.
 * This is the authoritative check — never trust the browser redirect.
 */
export async function verifyTransaction(
  reference: string,
): Promise<{ success: boolean; data?: VerifyTxnResponse["data"]; error?: string }> {
  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) {
    return { success: false, error: "PAYSTACK_SECRET_KEY is not configured" };
  }

  try {
    const response = await fetch(`${PAYSTACK_BASE_URL}/transaction/verify/${encodeURIComponent(reference)}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
    });

    const data: VerifyTxnResponse = await response.json();

    if (!response.ok || !data.status) {
      return { success: false, error: data.message || "Paystack verification failed" };
    }

    return { success: true, data: data.data };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Network error during Paystack verification",
    };
  }
}

/**
 * Refund a Paystack transaction.
 *
 * Paystack supports full and partial refunds. The amount is in kobo.
 * If amount is omitted, Paystack refunds the full transaction amount.
 *
 * Returns the Paystack refund reference (`data.id` as a string, plus
 * `data.status` which is usually `pending` immediately after creation).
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
  amountKobo?: number,
): Promise<{
  success: boolean;
  refundId?: string;
  refundStatus?: string;
  refundReference?: string;
  error?: string;
}> {
  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) {
    return { success: false, error: "PAYSTACK_SECRET_KEY is not configured" };
  }

  // Safety: refuse to call the live API if the key is not a test key.
  if (!secretKey.startsWith("sk_test_")) {
    return {
      success: false,
      error: "Refunds are only permitted in Paystack test mode (sk_test_*) in this phase. Live refunds require explicit production authorization.",
    };
  }

  try {
    const body: Record<string, unknown> = { transaction: reference };
    if (amountKobo !== undefined && amountKobo > 0) {
      body.amount = amountKobo;
    }

    const response = await fetch(`${PAYSTACK_BASE_URL}/refund`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    const data = await response.json();

    if (!response.ok || !data.status) {
      return {
        success: false,
        error: data.message || "Paystack refund failed",
      };
    }

    return {
      success: true,
      refundId: String(data.data?.id ?? ""),
      refundStatus: String(data.data?.status ?? "pending"),
      refundReference: String(data.data?.reference ?? ""),
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Network error during Paystack refund",
    };
  }
}

/**
 * Verify a Paystack webhook signature.
 * Uses HMAC-SHA512 with the secret key against the raw body.
 *
 * Paystack sends the signature in the `x-paystack-signature` header.
 * The signature is computed as: HMAC-SHA512(secret, rawRequestBody)
 */
export function verifyWebhookSignature(
  rawBody: string,
  signature: string,
  secret: string,
): boolean {
  try {
    const expectedSignature = createHmac("sha512", secret)
      .update(rawBody)
      .digest("hex")
      .toLowerCase();

    // Use timing-safe comparison
    return timingSafeEqual(
      Buffer.from(expectedSignature, "hex"),
      Buffer.from(signature.toLowerCase(), "hex"),
    );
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
  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) return { data: null, error: "PAYSTACK_SECRET_KEY not configured" };

  try {
    const res = await fetch(`${PAYSTACK_BASE_URL}/bank?country=nigeria&use_cursor=false`, {
      headers: { Authorization: `Bearer ${secretKey}` },
    });
    const json = await res.json();
    if (!json.status) return { data: null, error: json.message || "Failed to list banks" };
    return { data: json.data as BankListItem[], error: null };
  } catch (e: any) {
    return { data: null, error: e.message };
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
  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) return { data: null, error: "PAYSTACK_SECRET_KEY not configured" };

  try {
    const res = await fetch(`${PAYSTACK_BASE_URL}/transferrecipient`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        type: "nuban",
        name: params.accountName,
        account_number: params.accountNumber,
        bank_code: params.bankCode,
        currency: "NGN",
      }),
    });
    const json = await res.json();
    if (!json.status) return { data: null, error: json.message || "Failed to create recipient" };
    return {
      data: {
        recipientCode: json.data.recipient_code as string,
        recipientId: json.data.id as number,
      },
      error: null,
    };
  } catch (e: any) {
    return { data: null, error: e.message };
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
}): Promise<{ data: { transferCode: string; status: string } | null; error: string | null }> {
  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) return { data: null, error: "PAYSTACK_SECRET_KEY not configured" };

  try {
    const res = await fetch(`${PAYSTACK_BASE_URL}/transfer`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        source: "balance",
        amount: params.amountKobo,
        recipient: params.recipientCode,
        reference: params.reference,
        reason: params.reason || "NetLodge payout",
      }),
    });
    const json = await res.json();
    if (!json.status) return { data: null, error: json.message || "Failed to initiate transfer" };
    return {
      data: {
        transferCode: json.data.transfer_code as string,
        status: json.data.status as string,
      },
      error: null,
    };
  } catch (e: any) {
    return { data: null, error: e.message };
  }
}
