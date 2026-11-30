/** GET /api/v1/admin/config — list config definitions + active values. POST — create draft. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("admin.platform.settings.manage");
    const rl = await enforceRateLimit(`${profileId}:admin:config:list`, "read"); if (rl) return rl;
    const url = new URL(request.url);
    const category = url.searchParams.get("category");
    const supabase = await createTypedClient();
    let query = supabase.from("platform_config_definitions").select("*").order("category").order("key");
    if (category) {
      const validCats = ["financial", "booking", "platform", "notification", "operational", "feature_flag"];
      if (validCats.includes(category)) {
        query = query.eq("category", category as "financial" | "booking" | "platform" | "notification" | "operational" | "feature_flag");
      }
    }
    const { data: definitions, error } = await query;
    // M-S6: a DB error on the definitions catalogue must NOT be reported as an
    // empty list (admin would see a falsely empty config table).
    if (error) {
      console.error("[admin/config] definitions query failed", { code: error.code, message: error.message, profileId });
      return fail("internal_error", "Lookup failed");
    }
    // Get active version for each definition. These enrichments are part of the
    // contract (each definition carries active_value + pending_version); a
    // failure would silently report null enrichments, so surface it.
    const { data: activeVersions, error: avErr } = await supabase
      .from("platform_config_versions")
      .select("config_key, value, version_number, effective_from, created_by, approved_by, approved_at, change_reason")
      .eq("status", "active")
      .order("effective_from", { ascending: false });
    if (avErr) {
      console.error("[admin/config] active-versions query failed", { code: avErr.code, message: avErr.message, profileId });
      return fail("internal_error", "Lookup failed");
    }
    const activeMap = new Map<string, { value: unknown; version_number: number; effective_from: string; created_by: string; approved_by: string | null; approved_at: string | null; change_reason: string }>();
    for (const v of activeVersions ?? []) {
      if (!activeMap.has(v.config_key)) activeMap.set(v.config_key, v as never);
    }
    // Also get pending versions (drafts + pending_approval)
    const { data: pendingVersions, error: pvErr } = await supabase
      .from("platform_config_versions")
      .select("config_key, id, version_number, value, status, effective_from, change_reason, created_by, submitted_at, approved_by, rejected_by")
      .in("status", ["draft", "pending_approval", "approved"])
      .order("created_at", { ascending: false });
    if (pvErr) {
      console.error("[admin/config] pending-versions query failed", { code: pvErr.code, message: pvErr.message, profileId });
      return fail("internal_error", "Lookup failed");
    }
    const pendingMap = new Map<string, { config_key: string; id: string; version_number: number; value: unknown; status: string; effective_from: string; change_reason: string; created_by: string; submitted_at: string | null; approved_by: string | null; rejected_by: string | null }>();
    for (const v of pendingVersions ?? []) {
      if (!pendingMap.has(v.config_key)) pendingMap.set(v.config_key, v as never);
    }
    const result = (definitions ?? []).map((d) => ({
      ...d,
      active_value: activeMap.get(d.key) ?? null,
      pending_version: pendingMap.get(d.key) ?? null,
    }));
    return ok(result);
  });
}

const createDraftSchema = z.object({
  config_key: z.string().min(1).max(100),
  value: z.unknown(),
  change_reason: z.string().min(10).max(2000),
  effective_from: z.string().datetime().optional(),
}).strict();

// TD-18: Server-side range validation. Reads the definition's validation_rules
// and checks the value against min/max bounds before creating the draft.
async function validateConfigValue(
  supabase: Awaited<ReturnType<typeof createTypedClient>>,
  configKey: string,
  value: unknown,
): Promise<{ valid: boolean; error?: string }> {
  const { data: def } = await supabase
    .from("platform_config_definitions")
    .select("value_type, validation_rules")
    .eq("key", configKey)
    .maybeSingle();
  if (!def) return { valid: false, error: "Unknown configuration key" };

  const rules = def.validation_rules as { min?: number; max?: number; max_length?: number; pattern?: string } | null;

  if (def.value_type === "number" || def.value_type === "integer") {
    const n = Number(value);
    if (!Number.isFinite(n)) return { valid: false, error: "Invalid number" };
    if (rules?.min !== undefined && n < rules.min) return { valid: false, error: `Value must be >= ${rules.min}` };
    if (rules?.max !== undefined && n > rules.max) return { valid: false, error: `Value must be <= ${rules.max}` };
  } else if (def.value_type === "string") {
    const s = String(value);
    if (rules?.max_length !== undefined && s.length > rules.max_length) return { valid: false, error: `String too long (max ${rules.max_length})` };
    if (rules?.pattern) {
      try {
        const re = new RegExp(rules.pattern);
        if (!re.test(s)) return { valid: false, error: "Value does not match required pattern" };
      } catch { /* invalid regex in rules — skip */ }
    }
  } else if (def.value_type === "boolean") {
    if (typeof value !== "boolean") return { valid: false, error: "Value must be boolean" };
  }

  return { valid: true };
}

export async function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("admin.platform.settings.manage");
    const rl = await enforceRateLimit(`${profileId}:admin:config:create`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = createDraftSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });
    const supabase = await createTypedClient();

    // TD-18: Server-side range validation before RPC call
    const validation = await validateConfigValue(supabase, p.data.config_key, p.data.value);
    if (!validation.valid) return fail("validation_failed", validation.error ?? "Invalid value");

    const { data, error } = await supabase.rpc("create_config_draft", {
      p_config_key: p.data.config_key,
      p_value: p.data.value as never,
      p_change_reason: p.data.change_reason,
      p_effective_from: p.data.effective_from,
    });
    if (error) {
      const m = error.message || "";
      if (/not authorized/i.test(m)) return fail("unauthorized", "Not authorized to manage settings");
      if (/unknown configuration key/i.test(m)) return fail("not_found", "Unknown configuration key");
      if (/cannot be edited/i.test(m)) return fail("conflict", "This setting cannot be edited");
      if (/change reason required/i.test(m)) return fail("validation_failed", "Change reason required");
      if (/too long/i.test(m)) return fail("validation_failed", m);
      if (/effective date cannot be in the past/i.test(m)) return fail("validation_failed", "Effective date cannot be in the past");
      if (/draft or pending version already exists/i.test(m)) return fail("conflict", "A draft or pending version already exists for this key");
      if (/value required/i.test(m)) return fail("validation_failed", "Value required");
      return fail("internal_error", "Could not create draft");
    }
    return ok({ version_id: data });
  });
}
