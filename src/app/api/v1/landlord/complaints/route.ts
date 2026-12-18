import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireRole } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { generateSignedUrl } from "@/lib/cloudinary/server";
import type { SupabaseClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireRole("landlord");
    const rl = await enforceRateLimit(profileId + ":landlord:complaints:list", "read");
    if (rl) return rl;
    const params = new URL(request.url).searchParams;
    const perPage = Math.min(50, Math.max(1, Number(params.get("per_page") ?? 25) || 25));
    const supabase = (await createTypedClient()) as unknown as SupabaseClient;
    const { data, error } = await supabase.from("tenant_complaints")
      .select("id,property_id,unit_id,booking_id,requester_profile_id,category,priority,subject,description,status,created_at,updated_at,tenant_complaint_updates(id,actor_profile_id,visibility,update_type,message,created_at)")
      .order("created_at", { ascending: false }).limit(perPage);
    if (error) return fail("internal_error", "Could not load complaint queue");

    // Only fetch evidence for complaint IDs already visible through the
    // caller's RLS-filtered property ownership scope.
    const visible = data ?? [];
    if (visible.length === 0) return ok([]);
    const { data: evidence, error: evidenceError } = await (serviceClient() as unknown as SupabaseClient)
      .from("tenant_complaint_attachments")
      .select("id,complaint_id,file_name,content_type,size_bytes,created_at,storage_path")
      .in("complaint_id", visible.map(row => row.id))
      .order("created_at", { ascending: true });
    if (evidenceError) return fail("internal_error", "Could not load complaint evidence");
    const byComplaint = new Map<string, Array<{id:string;file_name:string;content_type:string;size_bytes:number;created_at:string;preview_url:string|null}>>();
    for (const attachment of evidence ?? []) {
      const current = byComplaint.get(attachment.complaint_id) ?? [];
      current.push({
        id: attachment.id,
        file_name: attachment.file_name,
        content_type: attachment.content_type,
        size_bytes: attachment.size_bytes,
        created_at: attachment.created_at,
        preview_url: attachment.content_type.startsWith("image/")
          ? generateSignedUrl(attachment.storage_path, "image", 300, "authenticated")
          : null,
      });
      byComplaint.set(attachment.complaint_id, current);
    }
    return ok(visible.map(row => ({ ...row, tenant_complaint_attachments: byComplaint.get(row.id) ?? [] })), undefined, { headers: { "Cache-Control": "no-store" } });
  });
}
