/** GET /api/v1/admin/support/tickets/[id]/attachments/[attachmentId]/download — signed URL for attachment. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { checkPermission, requirePermission } from "@/lib/auth/authorization";
import { createClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; attachmentId: string }> }) {
  return withErrorHandling(async () => {
    const { id, attachmentId } = await params;
    const parsedTicket = uuidSchema.safeParse(id);
    const parsedAttach = uuidSchema.safeParse(attachmentId);
    if (!parsedTicket.success || !parsedAttach.success) return fail("invalid_uuid", "Invalid id");
    const { profileId } = await requirePermission("support.tickets.read");
    const rl = await enforceRateLimit(`${profileId}:support:attachment:download`, "read"); if (rl) return rl;

    const supabase = await createClient();
    const canManageAll = await checkPermission("support.tickets.manage_all");
    const parentQuery = supabase
      .from("support_tickets")
      .select("id")
      .eq("id", parsedTicket.data);
    const scopedParentQuery = canManageAll
      ? parentQuery
      : parentQuery.eq("assigned_to", profileId);
    const { data: parentTicket, error: parentError } = await scopedParentQuery.maybeSingle();
    if (parentError || !parentTicket) return fail("not_found", "Attachment not available");

    // The parent ticket is scope-checked before the attachment ID is resolved.
    const { data: attachment, error } = await supabase
      .from("ticket_attachments")
      .select("storage_path, file_name, content_type")
      .eq("id", parsedAttach.data)
      .eq("ticket_id", parsedTicket.data)
      .maybeSingle();
    if (error || !attachment) return fail("not_found", "Attachment not available");

    // Generate a signed URL valid for 5 minutes
    const { data: signedUrlData, error: urlError } = await supabase
      .storage
      .from("ticket-attachments")
      .createSignedUrl(attachment.storage_path, 300);

    if (urlError || !signedUrlData) return fail("internal_error", "Could not generate download URL");

    return ok({
      url: signedUrlData.signedUrl,
      file_name: attachment.file_name,
      content_type: attachment.content_type,
      expires_in_seconds: 300,
    });
  });
}
