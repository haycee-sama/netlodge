/**
 * Finance server service — Finance Admin operations.
 *
 * All functions:
 *  1. Require an authenticated Supabase session (verified server-side).
 *  2. Verify the caller's role (finance_admin or super_admin) via the database.
 *  3. Call SECURITY DEFINER RPCs for state changes.
 *
 * This module is server-only. Never import it from a client component.
 */

import { createClient as createServerClient } from "@/lib/supabase/server";
import { createBrowserClient } from "@supabase/ssr";
import { createClient as createSupabaseJsClient } from "@supabase/supabase-js";
import type { User } from "@supabase/supabase-js";
import { refundTransaction, verifyTransaction } from "@/lib/paystack/server";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

export interface ServiceResult<T> {
  data: T | null;
  error: string | null;
  status: number;
}

function ok<T>(data: T): ServiceResult<T> {
  return { data, error: null, status: 200 };
}
function err<T>(error: string, status: number): ServiceResult<T> {
  return { data: null, error, status };
}

interface SupabaseUserClient {
  auth: {
    getUser(accessToken?: string): Promise<{ data: { user: User | null }; error: unknown }>;
    setSession(session: { access_token: string; refresh_token: string }): Promise<unknown>;
  };
  from(table: string): any;
  rpc(name: string, params?: Record<string, unknown>): Promise<{ data: unknown; error: { message: string } | null }>;
}

async function createUserClient(request?: Request): Promise<SupabaseUserClient> {
  const authHeader = request?.headers.get("authorization") ?? "";
  if (authHeader.startsWith("Bearer ")) {
    const accessToken = authHeader.slice(7);
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
    const client = createSupabaseJsClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
    });
    return client as unknown as SupabaseUserClient;
  }
  return (await createServerClient()) as unknown as SupabaseUserClient;
}

async function requireRole(
  allowedRoles: string[],
  request?: Request,
): Promise<{ user: User; supabase: SupabaseUserClient } | ServiceResult<never>> {
  const supabase = await createUserClient(request);
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return err("Not authenticated", 401);

  const { data: roles, error: rolesError } = await supabase
    .from("user_roles").select("role").eq("user_id", user.id);
  if (rolesError) return err("Failed to verify role", 500);

  const userRoles = (roles ?? []).map((r: any) => r.role as string);
  const hasAllowed = userRoles.some((r: string) => allowedRoles.includes(r));
  if (!hasAllowed) return err(`Forbidden: requires one of ${allowedRoles.join(", ")}`, 403);

  return { user, supabase };
}

// ---------------------------------------------------------------------------
// Read operations
// ---------------------------------------------------------------------------

export interface PaymentRow {
  id: string;
  reference: string;
  gateway_reference: string | null;
  booking_id: string;
  student_id: string;
  amount_kobo: number;
  fee_kobo: number;
  net_kobo: number;
  currency: string;
  channel: string;
  status: string;
  confirmed_by_backend: boolean;
  initiated_at: string;
  confirmed_at: string | null;
  failure_reason: string | null;
  bookings?: { id: string; reference: string; property_id: string; properties?: { id: string; name: string } };
}

export async function fetchPayments(
  filters: { status?: string; q?: string; page?: number; pageSize?: number; from?: string; to?: string; sort?: { column: string; direction: "asc" | "desc" } },
  request?: Request,
): Promise<ServiceResult<{ items: PaymentRow[]; total: number }>> {
  const authResult = await requireRole(["finance_admin", "super_admin"], request);
  if ("status" in authResult) return authResult;
  const { supabase } = authResult;

  const page = filters.page ?? 1;
  const pageSize = Math.min(filters.pageSize ?? 20, 100);
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = supabase
    .from("payments")
    .select("*, bookings ( id, reference, property_id, properties ( id, name ) )", { count: "exact" });

  if (filters.status && filters.status !== "all") query = query.eq("status", filters.status);
  if (filters.q) query = query.or(`reference.ilike.%${filters.q}%,gateway_reference.ilike.%${filters.q}%`);
  if (filters.from) query = query.gte("initiated_at", filters.from);
  if (filters.to) query = query.lte("initiated_at", filters.to);
  const sortCol = filters.sort?.column ?? "initiated_at";
  const sortAsc = filters.sort?.direction === "asc";
  query = query.order(sortCol, { ascending: sortAsc }).range(from, to);

  const { data, error, count } = await query;
  if (error) return err(sanitizeMessage(error.message), 500);
  return ok({ items: (data ?? []) as PaymentRow[], total: count ?? 0 });
}

export interface RefundRow {
  id: string;
  reference: string;
  payment_id: string;
  payment_reference: string;
  booking_id: string;
  student_id: string;
  amount_kobo: number;
  currency: string;
  reason: string;
  reason_detail: string;
  status: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  provider_reference: string | null;
  completed_at: string | null;
  failure_reason: string | null;
  created_at: string;
  updated_at: string;
}

export async function fetchRefunds(
  filters: { status?: string; q?: string; page?: number; pageSize?: number; from?: string; to?: string; sort?: { column: string; direction: "asc" | "desc" } },
  request?: Request,
): Promise<ServiceResult<{ items: RefundRow[]; total: number }>> {
  const authResult = await requireRole(["finance_admin", "super_admin"], request);
  if ("status" in authResult) return authResult;
  const { supabase } = authResult;

  const page = filters.page ?? 1;
  const pageSize = Math.min(filters.pageSize ?? 20, 100);
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = supabase.from("refunds").select("*", { count: "exact" });
  if (filters.status && filters.status !== "all") query = query.eq("status", filters.status);
  if (filters.q) query = query.or(`reference.ilike.%${filters.q}%,payment_reference.ilike.%${filters.q}%`);
  query = query.order("created_at", { ascending: false }).range(from, to);

  const { data, error, count } = await query;
  if (error) return err(sanitizeMessage(error.message), 500);
  return ok({ items: (data ?? []) as RefundRow[], total: count ?? 0 });
}

export interface PayoutRow {
  id: string;
  reference: string;
  landlord_id: string;
  booking_id: string;
  gross_kobo: number;
  platform_fee_kobo: number;
  net_kobo: number;
  status: string;
  settled_at: string | null;
  bank_account_masked: string;
  scheduled_for: string;
  approved_by: string | null;
  approved_at: string | null;
  rejection_reason: string | null;
  provider_reference: string | null;
  eligibility_flags: string[];
  created_at: string;
}

export async function fetchPayouts(
  filters: { status?: string; q?: string; page?: number; pageSize?: number; from?: string; to?: string; sort?: { column: string; direction: "asc" | "desc" } },
  request?: Request,
): Promise<ServiceResult<{ items: PayoutRow[]; total: number }>> {
  const authResult = await requireRole(["finance_admin", "super_admin"], request);
  if ("status" in authResult) return authResult;
  const { supabase } = authResult;

  const page = filters.page ?? 1;
  const pageSize = Math.min(filters.pageSize ?? 20, 100);
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = supabase.from("payouts").select("*, profiles!landlord_id(first_name, last_name, email)", { count: "exact" });
  if (filters.status && filters.status !== "all") query = query.eq("status", filters.status);
  if (filters.q) query = query.or(`reference.ilike.%${filters.q}%`);
  if (filters.from) query = query.gte("scheduled_for", filters.from);
  if (filters.to) query = query.lte("scheduled_for", filters.to);
  const sortCol = filters.sort?.column ?? "scheduled_for";
  const sortAsc = filters.sort?.direction === "asc";
  query = query.order(sortCol, { ascending: sortAsc }).range(from, to);

  const { data, error, count } = await query;
  if (error) return err(sanitizeMessage(error.message), 500);
  return ok({ items: (data ?? []) as PayoutRow[], total: count ?? 0 });
}

export interface ReconciliationRow {
  id: string;
  internal_reference: string;
  provider_reference: string | null;
  internal_amount_kobo: number;
  provider_amount_kobo: number | null;
  internal_settled_at: string | null;
  provider_settled_at: string | null;
  status: string;
  resolved_by: string | null;
  resolved_at: string | null;
  resolution_notes: string | null;
  created_at: string;
}

export async function fetchReconciliation(
  filters: { status?: string; page?: number; pageSize?: number; from?: string; to?: string; sort?: { column: string; direction: "asc" | "desc" } },
  request?: Request,
): Promise<ServiceResult<{ items: ReconciliationRow[]; total: number }>> {
  const authResult = await requireRole(["finance_admin", "super_admin"], request);
  if ("status" in authResult) return authResult;
  const { supabase } = authResult;

  const page = filters.page ?? 1;
  const pageSize = Math.min(filters.pageSize ?? 20, 100);
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = supabase.from("reconciliation_records").select("*", { count: "exact" });
  if (filters.status && filters.status !== "all") query = query.eq("status", filters.status);
  if (filters.from) query = query.gte("created_at", filters.from);
  if (filters.to) query = query.lte("created_at", filters.to);
  const sortCol = filters.sort?.column ?? "created_at";
  const sortAsc = filters.sort?.direction === "asc";
  query = query.order(sortCol, { ascending: sortAsc }).range(from, to);

  const { data, error, count } = await query;
  if (error) return err(sanitizeMessage(error.message), 500);
  return ok({ items: (data ?? []) as ReconciliationRow[], total: count ?? 0 });
}

export interface FinanceMetrics {
  gross_volume_kobo: number;
  platform_revenue_kobo: number;
  pending_payouts_count: number;
  pending_payouts_total_kobo: number;
  settled_payouts_total_kobo: number;
  refund_total_kobo: number;
  pending_refunds_count: number;
  failed_txns_count: number;
  success_rate: number;
  total_payments: number;
}

export async function fetchFinanceMetrics(request?: Request): Promise<ServiceResult<FinanceMetrics>> {
  const authResult = await requireRole(["finance_admin", "super_admin"], request);
  if ("status" in authResult) return authResult;
  const { supabase } = authResult;

  // Fetch all payments (RLS restricts to admin)
  const { data: payments } = await supabase
    .from("payments").select("amount_kobo, fee_kobo, status").eq("status", "successful");
  const allPayments = (payments ?? []) as any[];

  const { data: allPayouts } = await supabase
    .from("payouts").select("net_kobo, platform_fee_kobo, status");
  const payouts = (allPayouts ?? []) as any[];

  const { data: refunds } = await supabase
    .from("refunds").select("amount_kobo, status");
  const allRefunds = (refunds ?? []) as any[];

  const { count: totalPayments } = await supabase
    .from("payments").select("*", { count: "exact", head: true });

  const { count: failedCount } = await supabase
    .from("payments").select("*", { count: "exact", head: true }).eq("status", "failed");

  const grossVolume = allPayments.reduce((s, p) => s + Number(p.amount_kobo), 0);
  // Platform revenue = sum of platform_fee_kobo from ALL payouts (commission + service fee + landlord fee)
  // Do NOT include payment.fee_kobo — that's Paystack's processing fee, not NetLodge revenue
  const platformRevenue = payouts
    .filter((p) => p.status !== "failed" && p.status !== "reversed")
    .reduce((s, p) => s + Number(p.platform_fee_kobo ?? 0), 0);
  const pendingPayouts = payouts.filter((p) => p.status === "scheduled" || p.status === "in_flight");
  const pendingPayoutsTotal = pendingPayouts.reduce((s, p) => s + Number(p.net_kobo), 0);
  const settledPayoutsTotal = payouts.filter((p) => p.status === "settled").reduce((s, p) => s + Number(p.net_kobo), 0);
  const refundTotal = allRefunds.filter((r) => r.status === "completed").reduce((s, r) => s + Number(r.amount_kobo), 0);
  const pendingRefunds = allRefunds.filter((r) => ["requested", "under_review", "approved", "processing"].includes(r.status));
  const successRate = (totalPayments ?? 0) > 0
    ? Math.round((allPayments.length / (totalPayments ?? 1)) * 100)
    : 0;

  return ok({
    gross_volume_kobo: grossVolume,
    platform_revenue_kobo: platformRevenue,
    pending_payouts_count: pendingPayouts.length,
    pending_payouts_total_kobo: pendingPayoutsTotal,
    settled_payouts_total_kobo: settledPayoutsTotal,
    refund_total_kobo: refundTotal,
    pending_refunds_count: pendingRefunds.length,
    failed_txns_count: failedCount ?? 0,
    success_rate: successRate,
    total_payments: totalPayments ?? 0,
  });
}

// ---------------------------------------------------------------------------
// Refund operations
// ---------------------------------------------------------------------------

export interface CreateRefundInput {
  paymentId: string;
  amountKobo: number;
  reason: string;
  reasonDetail: string;
}

export async function createRefund(
  input: CreateRefundInput,
  request?: Request,
): Promise<ServiceResult<{ refundId: string }>> {
  const authResult = await requireRole(["finance_admin", "super_admin"], request);
  if ("status" in authResult) return authResult;
  const { supabase } = authResult;

  const { data, error } = await supabase.rpc("create_refund", {
    p_payment_id: input.paymentId,
    p_amount_kobo: input.amountKobo,
    p_reason: input.reason,
    p_reason_detail: input.reasonDetail,
    p_actor_email: null,
  });

  if (error) {
    if (error.message.includes("Not authenticated")) return err(sanitizeMessage(error.message), 401);
    if (error.message.includes("Not authorized")) return err(sanitizeMessage(error.message), 403);
    if (error.message.includes("not found")) return err(sanitizeMessage(error.message), 404);
    if (error.message.includes("required") || error.message.includes("must be") || error.message.includes("exceeds") || error.message.includes("fully refunded")) return err(sanitizeMessage(error.message), 400);
    return err(sanitizeMessage(error.message), 500);
  }

  const refundId = String(data ?? "");

  // ─── Notification: refund initiated ───
  try {
    const { notify, notifyAdmins } = await import("@/lib/notifications/notify");
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const admin = createAdminClient();
    const { data: payment } = await admin
      .from("payments")
      .select("student_id, reference, amount_kobo, booking_id")
      .eq("id", input.paymentId)
      .single();
    if (payment) {
      const amountNgn = (Number(input.amountKobo) / 100).toLocaleString("en-NG", { style: "currency", currency: "NGN" });
      // Notify student
      notify({
        recipientIds: [payment.student_id],
        type: "payment_update",
        title: "Refund initiated",
        body: `A refund of ${amountNgn} has been initiated for your payment ${payment.reference}. You will be notified when it completes.`,
        href: `/student/payments`,
        category: "critical",
        entityType: "refund",
        entityId: refundId,
      });
      // Notify landlords via admin resolution
      notifyAdmins("payment_update", "Refund initiated",
        `A refund of ${amountNgn} was initiated for payment ${payment.reference}.`,
        "/admin/finance/refunds", "action_required");
    }
  } catch { /* Non-fatal */ }

  return ok({ refundId });
}

export interface ReviewRefundInput {
  action: "approve" | "reject";
  notes?: string;
}

export async function reviewRefund(
  refundId: string,
  input: ReviewRefundInput,
  request?: Request,
): Promise<ServiceResult<{ newStatus: string; providerReference?: string }>> {
  const authResult = await requireRole(["finance_admin", "super_admin"], request);
  if ("status" in authResult) return authResult;
  const { supabase } = authResult;

  if (input.action === "reject") {
    if (!input.notes?.trim()) return err("A rejection reason is required", 400);
    const { data, error } = await supabase.rpc("review_refund", {
      p_refund_id: refundId,
      p_action: "reject",
      p_notes: input.notes,
      p_provider_reference: null,
      p_failure_reason: null,
      p_actor_email: null,
    });
    if (error) return err(sanitizeMessage(error.message), 500);
    return ok({ newStatus: String(data ?? "") });
  }

  // approve — need to fetch the refund to get the payment reference for Paystack
  const { data: refund, error: refundErr } = await supabase
    .from("refunds").select("payment_reference, amount_kobo, currency")
    .eq("id", refundId).single();
  if (refundErr || !refund) return err("Refund not found", 404);

  // Call Paystack refund API (test mode only — enforced inside refundTransaction)
  const paystackResult = await refundTransaction(refund.payment_reference, refund.amount_kobo);
  if (!paystackResult.success) {
    // Record the failure on the refund
    await supabase.rpc("review_refund", {
      p_refund_id: refundId,
      p_action: "approve",
      p_notes: input.notes ?? null,
      p_provider_reference: null,
      p_failure_reason: paystackResult.error ?? "Paystack refund failed",
      p_actor_email: null,
    });
    return err(`Paystack refund failed: ${paystackResult.error}`, 502);
  }

  // Paystack accepted the refund — record the provider reference
  const { data, error } = await supabase.rpc("review_refund", {
    p_refund_id: refundId,
    p_action: "approve",
    p_notes: input.notes ?? null,
    p_provider_reference: paystackResult.refundReference ?? paystackResult.refundId,
    p_failure_reason: null,
    p_actor_email: null,
  });

  if (error) return err(sanitizeMessage(error.message), 500);
  return ok({
    newStatus: String(data ?? ""),
    providerReference: paystackResult.refundReference ?? paystackResult.refundId,
  });
}

// ---------------------------------------------------------------------------
// Payout operations
// ---------------------------------------------------------------------------

export async function approvePayout(
  payoutId: string,
  request?: Request,
): Promise<ServiceResult<{ newStatus: string; transferInitiated?: boolean; transferError?: string }>> {
  const authResult = await requireRole(["finance_admin", "super_admin"], request);
  if ("status" in authResult) return authResult;
  const { supabase } = authResult;

  // Fetch payout details
  const { data: payoutRow } = await supabase
    .from("payouts")
    .select("id, reference, landlord_id, net_kobo, status, eligibility_flags, bank_account_masked")
    .eq("id", payoutId).single();
  if (!payoutRow) return err("Payout not found", 404);
  const flags: string[] = (payoutRow as any).eligibility_flags ?? [];

  // Phase 2A: re-check bank account at approval time (not just stored flags).
  // Use the admin (service-role) client here so finance admins can read ANY
  // landlord's bank account — the user's session client is restricted by RLS
  // to their own rows (correctly), which would block the approval lookup.
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const admin = createAdminClient();

  const { data: currentBankAccount } = await admin
    .from("landlord_bank_accounts")
    .select("id, is_verified, is_active, paystack_recipient_code, account_number_masked")
    .eq("landlord_id", payoutRow.landlord_id)
    .eq("is_active", true)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const hasActiveBankAccount = !!currentBankAccount;
  const isVerified = currentBankAccount?.is_verified ?? false;

  if (!hasActiveBankAccount) {
    return err("Cannot approve: landlord has no active bank account on file. The landlord needs to add bank details before this payout can be approved.", 400);
  }
  if (!isVerified) {
    return err("Cannot approve: landlord's bank account is not verified. The landlord needs to verify their account before this payout can be approved.", 400);
  }

  // Clear stale eligibility flags if the bank account is now valid
  if (flags.includes("missing_bank_account") || flags.includes("unverified_bank_account")) {
    const updatedFlags = flags.filter(f => f !== "missing_bank_account" && f !== "unverified_bank_account");
    await admin.from("payouts").update({
      eligibility_flags: updatedFlags,
      bank_account_masked: currentBankAccount?.account_number_masked ?? (payoutRow as any).bank_account_masked,
    }).eq("id", payoutId);
  }

  const { data, error } = await supabase.rpc("approve_payout", {
    p_payout_id: payoutId, p_actor_email: null,
  });
  if (error) {
    if (error.message.includes("Not authenticated")) return err(sanitizeMessage(error.message), 401);
    if (error.message.includes("Not authorized")) return err(sanitizeMessage(error.message), 403);
    if (error.message.includes("Conflict of interest")) return err(sanitizeMessage(error.message), 403);
    if (error.message.includes("not found")) return err(sanitizeMessage(error.message), 404);
    if (error.message.includes("not in scheduled status")) return err(sanitizeMessage(error.message), 400);
    return err(sanitizeMessage(error.message), 500);
  }

  // Phase 2A: optionally initiate Paystack transfer (gated behind PAYOUTS_ENABLED)
  let transferInitiated = false;
  let transferError: string | undefined;
  if (process.env.PAYOUTS_ENABLED === "true") {
    try {
      const { data: bankAccount } = await admin
        .from("landlord_bank_accounts")
        .select("paystack_recipient_code")
        .eq("landlord_id", payoutRow.landlord_id)
        .eq("is_active", true).eq("is_verified", true).single();
      if (!bankAccount?.paystack_recipient_code) {
        transferError = "No verified bank account with recipient code found";
      } else {
        const { initiateTransfer } = await import("@/lib/paystack/server");
        const transferRef = `NLG-TRF-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
        const transferResult = await initiateTransfer({
          amountKobo: payoutRow.net_kobo, recipientCode: bankAccount.paystack_recipient_code,
          reference: transferRef, reason: `NetLodge payout ${payoutRow.reference}`,
        });
        if (transferResult.error || !transferResult.data) {
          transferError = transferResult.error ?? "Transfer initiation failed";
          await admin.from("payouts").update({ status: "scheduled", transfer_failure_reason: transferError }).eq("id", payoutId);
        } else {
          transferInitiated = true;
          await admin.from("payouts").update({
            status: "transfer_initiated", transfer_reference: transferRef,
            transfer_code: transferResult.data.transferCode, transfer_initiated_at: new Date().toISOString(),
          }).eq("id", payoutId);
        }
      }
    } catch (e: any) { transferError = e.message ?? "Transfer initiation threw"; }
  }

  return ok({ newStatus: String(data ?? ""), transferInitiated, transferError });
}

export async function rejectPayout(
  payoutId: string,
  reason: string,
  request?: Request,
): Promise<ServiceResult<{ newStatus: string }>> {
  const authResult = await requireRole(["finance_admin", "super_admin"], request);
  if ("status" in authResult) return authResult;
  const { supabase } = authResult;

  if (!reason.trim()) return err("A rejection reason is required", 400);

  const { data, error } = await supabase.rpc("reject_payout", {
    p_payout_id: payoutId,
    p_reason: reason,
    p_actor_email: null,
  });

  if (error) {
    if (error.message.includes("Not authenticated")) return err(sanitizeMessage(error.message), 401);
    if (error.message.includes("Not authorized")) return err(sanitizeMessage(error.message), 403);
    if (error.message.includes("not found")) return err(sanitizeMessage(error.message), 404);
    if (error.message.includes("required")) return err(sanitizeMessage(error.message), 400);
    return err(sanitizeMessage(error.message), 500);
  }
  return ok({ newStatus: String(data ?? "") });
}

// ---------------------------------------------------------------------------
// Reconciliation operations
// ---------------------------------------------------------------------------

export async function runReconciliation(
  from: string,
  to: string,
  request?: Request,
): Promise<ServiceResult<{ total: number; inserted: number; skipped: number; discrepancies: number }>> {
  const authResult = await requireRole(["finance_admin", "super_admin"], request);
  if ("status" in authResult) return authResult;
  const { supabase } = authResult;

  // Step 1: Create reconciliation_records for all successful payments in range
  const { data: rpcResult, error: rpcError } = await supabase.rpc("run_reconciliation", {
    p_from: from,
    p_to: to,
    p_actor_email: null,
  });

  if (rpcError) return err(rpcError.message, 500);

  const result = rpcResult as { total: number; inserted: number; skipped: number };

  // Step 2: For newly-inserted records, verify with Paystack and flag discrepancies.
  // We fetch records that are still 'matched' and have a provider_reference.
  const { data: recs } = await supabase
    .from("reconciliation_records")
    .select("id, internal_reference, provider_reference, internal_amount_kobo, internal_settled_at")
    .eq("status", "matched")
    .gte("internal_settled_at", from)
    .lte("internal_settled_at", to);

  let discrepancies = 0;
  for (const rec of (recs ?? []) as any[]) {
    if (!rec.provider_reference) continue;

    // Verify with Paystack
    const verifyResult = await verifyTransaction(rec.internal_reference);
    if (!verifyResult.success || !verifyResult.data) {
      // Can't verify — flag as unmatched_provider
      await supabase.rpc("flag_reconciliation_discrepancy", {
        p_record_id: rec.id,
        p_status: "unmatched_provider",
        p_provider_amount: null,
        p_provider_settled_at: null,
        p_notes: `Paystack verify failed: ${verifyResult.error}`,
      });
      discrepancies++;
      continue;
    }

    const txn = verifyResult.data;
    let newStatus: string | null = null;

    if (txn.amount !== Number(rec.internal_amount_kobo)) {
      newStatus = "amount_discrepancy";
    } else if (txn.status !== "success") {
      newStatus = "unmatched_provider";
    }

    if (newStatus) {
      await supabase.rpc("flag_reconciliation_discrepancy", {
        p_record_id: rec.id,
        p_status: newStatus,
        p_provider_amount: txn.amount,
        p_provider_settled_at: txn.paid_at,
        p_notes: `Paystack reports status=${txn.status}, amount=${txn.amount}`,
      });
      discrepancies++;
    }
  }

  return ok({
    total: result.total,
    inserted: result.inserted,
    skipped: result.skipped,
    discrepancies,
  });
}

export async function resolveReconciliation(
  recordId: string,
  notes: string,
  request?: Request,
): Promise<ServiceResult<{ newStatus: string }>> {
  const authResult = await requireRole(["finance_admin", "super_admin"], request);
  if ("status" in authResult) return authResult;
  const { supabase } = authResult;

  if (!notes.trim()) return err("Resolution notes are required", 400);

  const { data, error } = await supabase.rpc("resolve_reconciliation", {
    p_record_id: recordId,
    p_notes: notes,
    p_actor_email: null,
  });

  if (error) {
    if (error.message.includes("Not authenticated")) return err(sanitizeMessage(error.message), 401);
    if (error.message.includes("Not authorized")) return err(sanitizeMessage(error.message), 403);
    if (error.message.includes("not found")) return err(sanitizeMessage(error.message), 404);
    if (error.message.includes("required")) return err(sanitizeMessage(error.message), 400);
    return err(sanitizeMessage(error.message), 500);
  }
  return ok({ newStatus: String(data ?? "") });
}

// ---------------------------------------------------------------------------
// Detail fetches — single-record reads for finance detail pages.
// All return 404 when the record does not exist (or RLS hides it).
// ---------------------------------------------------------------------------

export interface PayoutDetail {
  payout: PayoutRow;
  booking: { id: string; reference: string; property_id: string; properties?: { id: string; name: string } | null } | null;
  ledger: Array<{
    id: string;
    entry_type: string;
    reference: string;
    debit_kobo: number;
    credit_kobo: number;
    description: string;
    created_at: string;
  }>;
  audit: Array<{
    id: string;
    timestamp: string;
    actor_email: string;
    action: string;
    summary: string;
    severity: string;
  }>;
  approvals: Array<{
    id: string;
    approver_email: string;
    approver_role: string;
    approval_round: number;
    decision: string;
    reason: string | null;
    amount_snapshot_kobo: number;
    beneficiary_snapshot: string;
    created_at: string;
  }>;
}

export async function fetchPayoutById(
  payoutId: string,
  request?: Request,
): Promise<ServiceResult<PayoutDetail>> {
  const authResult = await requireRole(["finance_admin", "super_admin"], request);
  if ("status" in authResult) return authResult;
  const { supabase } = authResult;

  const { data: payout, error } = await supabase
    .from("payouts")
    .select("*")
    .eq("id", payoutId)
    .single();
  if (error) {
    if (error.code === "PGRST116") return err("Payout not found", 404);
    return err(sanitizeMessage(error.message), 500);
  }
  if (!payout) return err("Payout not found", 404);

  // Pull the related booking (with property name) — best-effort, not fatal.
  let booking: PayoutDetail["booking"] = null;
  if (payout.booking_id) {
    const { data: b } = await supabase
      .from("bookings")
      .select("id, reference, property_id, properties ( id, name )")
      .eq("id", payout.booking_id)
      .single();
    if (b) booking = b as PayoutDetail["booking"];
  }

  // Ledger entries linked to this payout.
  const { data: ledger } = await supabase
    .from("ledger_entries")
    .select("id, entry_type, reference, debit_kobo, credit_kobo, description, created_at")
    .eq("payout_id", payoutId)
    .order("created_at", { ascending: "desc" })
    .limit(20);

  // Audit entries for this payout.
  const { data: audit } = await supabase
    .from("audit_logs_safe")
    .select("id, timestamp, actor_email, action, summary, severity")
    .eq("resource_type", "payout")
    .eq("resource_id", payoutId)
    .order("timestamp", { ascending: false })
    .limit(20);

  // Approval history from payout_approvals (who approved/rejected, which round,
  // amount snapshot, beneficiary snapshot, reason).
  const { data: approvals } = await supabase
    .from("payout_approvals")
    .select("id, approver_email, approver_role, approval_round, decision, reason, amount_snapshot_kobo, beneficiary_snapshot, created_at")
    .eq("payout_id", payoutId)
    .order("created_at", { ascending: false })
    .limit(10);

  return ok({
    payout: payout as PayoutRow,
    booking,
    ledger: (ledger ?? []) as PayoutDetail["ledger"],
    audit: (audit ?? []) as PayoutDetail["audit"],
    approvals: (approvals ?? []) as PayoutDetail["approvals"],
  });
}

export interface PaymentDetail {
  payment: PaymentRow;
  booking: { id: string; reference: string; property_id: string; properties?: { id: string; name: string } | null } | null;
  refunds: Array<{
    id: string;
    reference: string;
    amount_kobo: number;
    status: string;
    reason: string;
    created_at: string;
    reviewed_at: string | null;
  }>;
  ledger: Array<{
    id: string;
    entry_type: string;
    reference: string;
    debit_kobo: number;
    credit_kobo: number;
    description: string;
    created_at: string;
  }>;
  audit: Array<{
    id: string;
    timestamp: string;
    actor_email: string;
    action: string;
    summary: string;
    severity: string;
  }>;
}

export async function fetchPaymentById(
  paymentId: string,
  request?: Request,
): Promise<ServiceResult<PaymentDetail>> {
  const authResult = await requireRole(["finance_admin", "super_admin"], request);
  if ("status" in authResult) return authResult;
  const { supabase } = authResult;

  const { data: payment, error } = await supabase
    .from("payments")
    .select("*, bookings ( id, reference, property_id, properties ( id, name ) )")
    .eq("id", paymentId)
    .single();
  if (error) {
    if (error.code === "PGRST116") return err("Transaction not found", 404);
    return err(sanitizeMessage(error.message), 500);
  }
  if (!payment) return err("Transaction not found", 404);

  const p = payment as PaymentRow;
  const booking = (p.bookings ?? null) as PaymentDetail["booking"];

  // Refunds linked to this payment.
  const { data: refunds } = await supabase
    .from("refunds")
    .select("id, reference, amount_kobo, status, reason, created_at, reviewed_at")
    .eq("payment_id", paymentId)
    .order("created_at", { ascending: false });

  // Ledger entries linked to this payment.
  const { data: ledger } = await supabase
    .from("ledger_entries")
    .select("id, entry_type, reference, debit_kobo, credit_kobo, description, created_at")
    .eq("payment_id", paymentId)
    .order("created_at", { ascending: "desc" })
    .limit(20);

  // Audit entries for this payment.
  const { data: audit } = await supabase
    .from("audit_logs_safe")
    .select("id, timestamp, actor_email, action, summary, severity")
    .eq("resource_type", "payment")
    .eq("resource_id", paymentId)
    .order("timestamp", { ascending: false })
    .limit(20);

  return ok({
    payment: p,
    booking,
    refunds: (refunds ?? []) as PaymentDetail["refunds"],
    ledger: (ledger ?? []) as PaymentDetail["ledger"],
    audit: (audit ?? []) as PaymentDetail["audit"],
  });
}

// ---------------------------------------------------------------------------
// Disputes — real disputes table (created in 0001_schema.sql).
// Read-only: no create/update RPCs exist, so we only expose listing + detail.
// ---------------------------------------------------------------------------

export interface DisputeRow {
  id: string;
  reference: string;
  booking_id: string;
  student_id: string;
  landlord_id: string;
  subject: string;
  description: string;
  status: string;
  amount_kobo: number;
  resolved_at: string | null;
  resolved_by: string | null;
  resolution_notes: string | null;
  escalated_to: string | null;
  escalated_at: string | null;
  sla_deadline: string | null;
  created_at: string;
  updated_at: string;
}

export async function fetchDisputes(
  filters: { status?: string; q?: string; page?: number; pageSize?: number; from?: string; to?: string; sort?: { column: string; direction: "asc" | "desc" } },
  request?: Request,
): Promise<ServiceResult<{ items: DisputeRow[]; total: number }>> {
  const authResult = await requireRole(["finance_admin", "super_admin"], request);
  if ("status" in authResult) return authResult;
  const { supabase } = authResult;

  const page = filters.page ?? 1;
  const pageSize = Math.min(filters.pageSize ?? 20, 100);
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = supabase.from("disputes").select("*, profiles!student_id(first_name, last_name, email), bookings(reference, properties(name))", { count: "exact" });
  if (filters.status && filters.status !== "all") {
    if (filters.status === "chargeback") {
      query = query.ilike("subject", "%Chargeback%");
    } else {
      query = query.eq("status", filters.status);
    }
  }
  if (filters.q) query = query.or(`reference.ilike.%${filters.q}%,subject.ilike.%${filters.q}%`);
  if (filters.from) query = query.gte("created_at", filters.from);
  if (filters.to) query = query.lte("created_at", filters.to);
  const sortCol = filters.sort?.column ?? "created_at";
  const sortAsc = filters.sort?.direction === "asc";
  query = query.order(sortCol, { ascending: sortAsc }).range(from, to);

  const { data, error, count } = await query;
  if (error) return err(sanitizeMessage(error.message), 500);
  return ok({ items: (data ?? []) as DisputeRow[], total: count ?? 0 });
}

// ---------------------------------------------------------------------------
// Dispute detail (with transitions + evidence)
// ---------------------------------------------------------------------------

export interface DisputeDetail extends DisputeRow {
  transitions: DisputeTransition[];
  evidence: DisputeEvidence[];
}

export interface DisputeTransition {
  id: string;
  dispute_id: string;
  actor_id: string;
  action: string;
  from_status: string | null;
  to_status: string;
  reason: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export interface DisputeEvidence {
  id: string;
  dispute_id: string;
  uploader_id: string;
  file_name: string;
  storage_path: string;
  created_at: string;
}

export async function fetchDisputeById(
  disputeId: string,
  request?: Request,
): Promise<ServiceResult<DisputeDetail>> {
  const authResult = await requireRole(["finance_admin", "super_admin", "support_staff"], request);
  if ("status" in authResult) return authResult;
  const { supabase } = authResult;

  const { data: dispute, error } = await supabase
    .from("disputes")
    .select("*")
    .eq("id", disputeId)
    .single();
  if (error) return err(sanitizeMessage(error.message), 404);

  const { data: transitions } = await supabase
    .from("dispute_transitions")
    .select("*")
    .eq("dispute_id", disputeId)
    .order("created_at", { ascending: true });

  const { data: evidence } = await supabase
    .from("dispute_evidence")
    .select("*")
    .eq("dispute_id", disputeId)
    .order("created_at", { ascending: true });

  return ok({
    ...(dispute as DisputeRow),
    transitions: (transitions ?? []) as DisputeTransition[],
    evidence: (evidence ?? []) as DisputeEvidence[],
  });
}

// ---------------------------------------------------------------------------
// Dispute state machine — transition_dispute RPC
// ---------------------------------------------------------------------------

export type DisputeAction =
  | "open_investigation"
  | "request_evidence"
  | "resume_investigation"
  | "resolve_student"
  | "resolve_landlord"
  | "escalate"
  | "close";

export interface TransitionDisputeInput {
  action: DisputeAction;
  reason?: string;
  escalateTo?: "super_admin" | "finance_admin";
  metadata?: Record<string, unknown>;
}

export async function transitionDispute(
  disputeId: string,
  input: TransitionDisputeInput,
  request?: Request,
): Promise<ServiceResult<{ newStatus: string }>> {
  const authResult = await requireRole(["finance_admin", "super_admin"], request);
  if ("status" in authResult) return authResult;
  const { supabase } = authResult;

  // Validate action enum (defense-in-depth — RPC also validates)
  const validActions: DisputeAction[] = [
    "open_investigation", "request_evidence", "resume_investigation",
    "resolve_student", "resolve_landlord", "escalate", "close",
  ];
  if (!validActions.includes(input.action)) {
    return err(`Invalid action: ${input.action}`, 400);
  }

  // Reason required for: request_evidence, resolve_student, resolve_landlord
  const reasonRequired = ["request_evidence", "resolve_student", "resolve_landlord"].includes(input.action);
  if (reasonRequired && (!input.reason || !input.reason.trim())) {
    return err(`Reason is required for action: ${input.action}`, 400);
  }

  // escalateTo required for escalate action
  if (input.action === "escalate" && !input.escalateTo) {
    return err("escalateTo is required for escalate action", 400);
  }

  const { data, error } = await supabase.rpc("transition_dispute", {
    p_dispute_id: disputeId,
    p_action: input.action,
    p_reason: input.reason ?? null,
    p_escalate_to: input.escalateTo ?? null,
    p_metadata: input.metadata ?? null,
  });

  if (error) {
    // Extract Postgres error message (raises from the RPC)
    return err(sanitizeMessage(error.message), 400);
  }

  return ok({ newStatus: data as string });
}

// ---------------------------------------------------------------------------
// File a new dispute — create_dispute RPC
// ---------------------------------------------------------------------------

export interface CreateDisputeInput {
  bookingId: string;
  subject: string;
  description: string;
  amountKobo?: number;
}

export async function createDispute(
  input: CreateDisputeInput,
  request?: Request,
): Promise<ServiceResult<{ disputeId: string }>> {
  // Any authenticated user can file a dispute for a booking they're a party to.
  // The RPC validates that the caller is the student or landlord of the booking.
  const authResult = await requireRole(
    ["student", "landlord", "super_admin", "support_staff"],
    request,
  );
  if ("status" in authResult) return authResult;
  const { supabase } = authResult;

  if (!input.subject?.trim() || !input.description?.trim()) {
    return err("Subject and description are required", 400);
  }

  const { data, error } = await supabase.rpc("create_dispute", {
    p_booking_id: input.bookingId,
    p_subject: input.subject,
    p_description: input.description,
    p_amount_kobe: input.amountKobo ?? null,
  });

  if (error) return err(sanitizeMessage(error.message), 400);

  return ok({ disputeId: data as string });
}

// ---------------------------------------------------------------------------
// Commission summary — derived from real persisted data.
//
// Definition (documented for clarity, NOT changed):
//   - "Platform commission" is the platform_fee_kobo retained by NetLodge on
//     each landlord payout. It is recorded at payout creation and is a fixed
//     percentage of the gross_kobo (booking total minus any refunds).
//   - "Accrued commission"  = sum of platform_fee_kobo across ALL payouts
//     (regardless of status). This represents commission that has been earned
//     but not yet released to the landlord.
//   - "Paid commission"     = sum of platform_fee_kobo for settled payouts.
//     The landlord has been paid their net share; the platform keeps this.
//   - "Pending commission"  = accrued - paid (scheduled + in_flight payouts).
//   - "Configured rate"     = `commission.default_rate` in platform_settings
//     (a percentage, e.g. 5.5%). This is the rate applied to NEW payouts at
//     creation time; it is NOT applied retroactively.
//   - "Service fee" is separate — it is charged to the STUDENT on top of rent
//     (booking.service_fee_rate, default 5%) and flows into gross_kobo. It is
//     NOT counted as commission to avoid double-counting.
//   - Paystack processing fees (payments.fee_kobo) are pass-through costs and
//     are NOT commission.
// ---------------------------------------------------------------------------

export interface CommissionSummary {
  configured_rate_percentage: number | null;
  service_fee_rate_percentage: number | null;
  accrued_commission_kobo: number;
  paid_commission_kobo: number;
  pending_commission_kobo: number;
  payout_count_total: number;
  payout_count_settled: number;
  payout_count_pending: number;
  recent_commission_ledger: Array<{
    id: string;
    reference: string;
    description: string;
    credit_kobo: number;
    created_at: string;
    booking_id: string | null;
    payout_id: string | null;
  }>;
}

export async function fetchCommissionSummary(
  request?: Request,
): Promise<ServiceResult<CommissionSummary>> {
  const authResult = await requireRole(["finance_admin", "super_admin"], request);
  if ("status" in authResult) return authResult;
  const { supabase } = authResult;

  // Configured rates from platform_settings.
  const { data: settings } = await supabase
    .from("platform_settings")
    .select("key, value")
    .in("key", ["commission.default_rate", "booking.service_fee_rate"]);

  const settingsRows = (settings ?? []) as Array<{ key: string; value: string }>;
  const commissionRate = settingsRows.find((s) => s.key === "commission.default_rate")?.value;
  const serviceFeeRate = settingsRows.find((s) => s.key === "booking.service_fee_rate")?.value;

  const configuredRate = commissionRate != null ? Number(commissionRate) : null;
  const serviceFeeRatePct = serviceFeeRate != null ? Number(serviceFeeRate) : null;

  // Accrued = sum of platform_fee_kobo across ALL payouts.
  const { data: allPayouts } = await supabase
    .from("payouts")
    .select("platform_fee_kobo, status");

  const payouts = (allPayouts ?? []) as Array<{ platform_fee_kobo: number; status: string }>;
  const accrued = payouts.reduce((s, p) => s + Number(p.platform_fee_kobo || 0), 0);
  const paid = payouts
    .filter((p) => p.status === "settled")
    .reduce((s, p) => s + Number(p.platform_fee_kobo || 0), 0);
  const pending = accrued - paid;

  // Recent commission ledger entries (entry_type='commission').
  const { data: ledger } = await supabase
    .from("ledger_entries")
    .select("id, reference, description, credit_kobo, created_at, booking_id, payout_id")
    .eq("entry_type", "commission")
    .order("created_at", { ascending: false })
    .limit(15);

  return ok({
    configured_rate_percentage: Number.isFinite(configuredRate) ? configuredRate : null,
    service_fee_rate_percentage: Number.isFinite(serviceFeeRatePct) ? serviceFeeRatePct : null,
    accrued_commission_kobo: accrued,
    paid_commission_kobo: paid,
    pending_commission_kobo: pending,
    payout_count_total: payouts.length,
    payout_count_settled: payouts.filter((p) => p.status === "settled").length,
    payout_count_pending: payouts.filter((p) => p.status === "scheduled" || p.status === "in_flight").length,
    recent_commission_ledger: (ledger ?? []) as CommissionSummary["recent_commission_ledger"],
  });
}
