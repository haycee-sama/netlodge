/** GET /api/v1/admin/risk/flags — list risk flags. POST — create. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission, requirePermissionAnyOf } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("risk.flags.read");
    const rl = await enforceRateLimit(`${profileId}:risk:flags:list`, "read"); if (rl) return rl;
    const url = new URL(request.url);
    const status = url.searchParams.get("status");
    const severity = url.searchParams.get("severity");
    const category = url.searchParams.get("category");
    const page = Math.max(1, Number(url.searchParams.get("page") ?? "1"));
    const perPage = Math.min(100, Math.max(1, Number(url.searchParams.get("per_page") ?? "20")));

    const supabase = await createTypedClient();
    let query = supabase
      .from("risk_flags")
      .select(`id, reference, category, severity, status, title, subject_type, subject_id,
        raised_by, assigned_to, created_at, updated_at`,
        { count: "exact" })
      .order("created_at", { ascending: false })
      .range((page - 1) * perPage, page * perPage - 1);
    if (status && ["open", "investigating", "escalated", "resolved", "dismissed"].includes(status)) {
      query = query.eq("status", status as "open" | "investigating" | "escalated" | "resolved" | "dismissed");
    }
    if (severity && ["low", "medium", "high", "critical"].includes(severity)) {
      query = query.eq("severity", severity as "low" | "medium" | "high" | "critical");
    }
    if (category && ["payment_failure", "duplicate_payment", "amount_mismatch", "booking_anomaly", "payout_anomaly", "verification_failure", "reconciliation_anomaly", "support_complaint", "unusual_activity", "other"].includes(category)) {
      query = query.eq("category", category as "payment_failure" | "duplicate_payment" | "amount_mismatch" | "booking_anomaly" | "payout_anomaly" | "verification_failure" | "reconciliation_anomaly" | "support_complaint" | "unusual_activity" | "other");
    }
    const { data, count, error } = await query;
    // Carryover (Batch 6): a DB error must NOT be reported as an empty
    // success (false "no risk flags"). Surface internal_error + server log.
    if (error) {
      console.error("[admin/risk/flags] list query failed", { code: error.code, message: error.message });
      return fail("internal_error", "Lookup failed");
    }
    return ok(data ?? [], { pagination: { page, perPage, total: count ?? 0 } });
  });
}

const categoryEnum = z.enum(["payment_failure", "duplicate_payment", "amount_mismatch", "booking_anomaly", "payout_anomaly", "verification_failure", "reconciliation_anomaly", "support_complaint", "unusual_activity", "other"]);
const severityEnum = z.enum(["low", "medium", "high", "critical"]);
const subjectTypeEnum = z.enum(["booking", "payment", "payout", "user", "property", "support_ticket"]);

const createSchema = z.object({
  category: categoryEnum,
  severity: severityEnum,
  title: z.string().min(3).max(200),
  description: z.string().min(10).max(5000),
  subject_type: subjectTypeEnum,
  subject_id: uuidSchema.optional(),
  evidence: z.record(z.string(), z.unknown()).optional(),
}).strict();

export async function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermissionAnyOf("risk.flags.read", "risk.flags.investigate");
    const rl = await enforceRateLimit(`${profileId}:risk:flags:create`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = createSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });
    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("create_risk_flag", {
      p_category: p.data.category,
      p_severity: p.data.severity,
      p_title: p.data.title,
      p_description: p.data.description,
      p_subject_type: p.data.subject_type,
      p_subject_id: p.data.subject_id,
      p_evidence: (p.data.evidence ?? {}) as never,
    });
    if (error) {
      const m = error.message || "";
      if (/not authorized/i.test(m)) return fail("unauthorized", "Not authorized to create risk flags");
      // L-7 (Batch 4): forward stable messages, not the raw RPC `m`.
      if (/required/i.test(m)) return fail("validation_failed", "A required field is missing");
      if (/too long/i.test(m)) return fail("validation_failed", "One or more fields exceed the maximum length");
      if (/invalid subject/i.test(m)) return fail("validation_failed", "Invalid subject type");
      return fail("internal_error", "Could not create risk flag");
    }
    return ok({ flag_id: data });
  });
}
