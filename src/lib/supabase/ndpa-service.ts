/**
 * NDPA + Account Management service — consent registry, DSAR, account deletion.
 *
 * Server-only. All functions require an authenticated Supabase session
 * and call SECURITY DEFINER RPCs for state changes.
 */

import { createClient as createServerClient } from "@/lib/supabase/server";
import { createBrowserClient } from "@supabase/ssr";
import type { User } from "@supabase/supabase-js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ConsentType = "data_processing" | "marketing" | "analytics" | "third_party_sharing";
export type ConsentStatus = "granted" | "withdrawn";

export interface ConsentRecord {
  id: string;
  user_id: string;
  consent_type: ConsentType;
  status: ConsentStatus;
  granted_at: string;
  withdrawn_at: string | null;
  policy_version: string;
  withdrawal_reason: string | null;
  created_at: string;
}

export type DsarRequestType = "access" | "export" | "rectification" | "erasure" | "objection";
export type DsarStatus = "pending" | "processing" | "fulfilled" | "rejected" | "cancelled";

export interface DsarRequest {
  id: string;
  user_id: string;
  request_type: DsarRequestType;
  description: string;
  status: DsarStatus;
  submitted_at: string;
  sla_deadline: string;
  fulfilled_at: string | null;
  fulfilled_by: string | null;
  export_storage_path: string | null;
  rejection_reason: string | null;
  fulfillment_notes: string | null;
}

export type DeletionStatus = "pending" | "cancelled" | "processing" | "completed" | "failed" | "blocked_active_booking";

export interface AccountDeletionRequest {
  id: string;
  user_id: string;
  reason: string;
  status: DeletionStatus;
  requested_at: string;
  scheduled_deletion_at: string;
  cancelled_at: string | null;
  completed_at: string | null;
  completion_notes: string | null;
  active_bookings_at_request: number;
}

// ---------------------------------------------------------------------------
// Consent Registry
// ---------------------------------------------------------------------------

export async function grantConsent(
  consentType: ConsentType,
  request?: Request,
): Promise<{ success: boolean; error?: string }> {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Not authenticated" };

  const { error } = await supabase.rpc("grant_consent", {
    p_consent_type: consentType,
    p_policy_version: "1.0",
    p_ip_address: null,
    p_user_agent: null,
  });

  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function withdrawConsent(
  consentType: ConsentType,
  reason?: string,
  request?: Request,
): Promise<{ success: boolean; error?: string }> {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Not authenticated" };

  const { error } = await supabase.rpc("withdraw_consent", {
    p_consent_type: consentType,
    p_withdrawal_reason: reason ?? null,
  });

  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function fetchUserConsents(request?: Request): Promise<ConsentRecord[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("consent_records")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) return [];
  return (data ?? []) as ConsentRecord[];
}

// ---------------------------------------------------------------------------
// DSAR (Data Subject Access Request)
// ---------------------------------------------------------------------------

export async function submitDsar(
  requestType: DsarRequestType,
  description: string,
  request?: Request,
): Promise<{ success: boolean; dsarId?: string; error?: string }> {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Not authenticated" };

  if (description.trim().length < 10) {
    return { success: false, error: "Description must be at least 10 characters" };
  }

  const { data, error } = await supabase.rpc("submit_dsar", {
    p_request_type: requestType,
    p_description: description.trim(),
  });

  if (error) return { success: false, error: error.message };
  return { success: true, dsarId: data as string };
}

export async function fetchUserDsarRequests(request?: Request): Promise<DsarRequest[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("dsar_requests")
    .select("*")
    .order("submitted_at", { ascending: false });

  if (error) return [];
  return (data ?? []) as DsarRequest[];
}

// ---------------------------------------------------------------------------
// Account Deletion (NDPA Right to Erasure)
// ---------------------------------------------------------------------------

export async function requestAccountDeletion(
  reason: string,
  request?: Request,
): Promise<{ success: boolean; requestId?: string; scheduledDeletionAt?: string; error?: string }> {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Not authenticated" };

  if (reason.trim().length < 10) {
    return { success: false, error: "Reason must be at least 10 characters" };
  }

  const { data, error } = await supabase.rpc("request_account_deletion", {
    p_reason: reason.trim(),
  });

  if (error) return { success: false, error: error.message };

  // Fetch the request to get the scheduled deletion date
  const { data: requestData } = await supabase
    .from("account_deletion_requests")
    .select("scheduled_deletion_at")
    .eq("id", data as string)
    .single();

  return {
    success: true,
    requestId: data as string,
    scheduledDeletionAt: requestData?.scheduled_deletion_at,
  };
}

export async function cancelAccountDeletion(
  reason?: string,
  request?: Request,
): Promise<{ success: boolean; error?: string }> {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Not authenticated" };

  const { error } = await supabase.rpc("cancel_account_deletion", {
    p_cancelled_reason: reason ?? null,
  });

  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function fetchAccountDeletionStatus(request?: Request): Promise<AccountDeletionRequest | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("account_deletion_requests")
    .select("*")
    .order("requested_at", { ascending: false })
    .limit(1)
    .single();

  if (error || !data) return null;
  return data as AccountDeletionRequest;
}
