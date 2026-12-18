import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission, requirePropertyOwnership } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

/** Publish only a property whose own verification case has been approved. */
export async function POST(_request: Request, { params }: { params: Promise<{ propertyId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId } = await params;
    const parsed = uuidSchema.safeParse(propertyId);
    if (!parsed.success) return fail("invalid_uuid", "Invalid property id.");
    const { profileId } = await requirePropertyOwnership(parsed.data);
    await requirePermission("landlord.properties.publish_own");
    const rl = await enforceRateLimit(`${profileId}:landlord:property:publish`, "mutation");
    if (rl) return rl;

    const supabase = await createTypedClient();
    const { data: property, error: propertyError } = await supabase.from("properties")
      .select("id, name, description, address, contact_phone, status, verification_status, state_id, city_id")
      .eq("id", parsed.data).maybeSingle();
    if (propertyError) return fail("internal_error", "Could not check property readiness.");
    if (!property) return fail("not_found", "Property not found.");
    if (property.status === "published" && property.verification_status === "approved") {
      return ok({ published: true, already_published: true });
    }
    if (property.status !== "verified" || property.verification_status !== "approved") {
      return fail("conflict", "This property must pass its own document-by-document verification before it can be published.");
    }

    const missing: string[] = [];
    if (!property.name?.trim()) missing.push("property name");
    if (!property.description?.trim()) missing.push("description");
    if (!property.address?.trim()) missing.push("property address");
    if (!property.contact_phone?.trim()) missing.push("contact phone");
    if (!property.state_id || !property.city_id) missing.push("state and city");

    const [{ count: imageCount, error: imageError }, { count: availableRoomCount, error: roomsError }] = await Promise.all([
      supabase.from("property_images").select("id", { count: "exact", head: true })
        .eq("property_id", parsed.data).eq("deletion_status", "active"),
      supabase.from("units").select("id", { count: "exact", head: true })
        .eq("property_id", parsed.data).eq("status", "available").is("deleted_at", null),
    ]);
    if (imageError || roomsError) return fail("internal_error", "Could not validate property photos and room availability.");
    if (!imageCount) missing.push("at least one property photo");
    if (!availableRoomCount) missing.push("at least one available room");

    if (missing.length) {
      return fail("validation_failed", "Complete these listing details before publishing.", { details: { missing } });
    }

    const { data: publishedProperty, error: updateError } = await supabase.from("properties")
      .update({ status: "published", published_at: new Date().toISOString() })
      .eq("id", parsed.data).eq("status", "verified").eq("verification_status", "approved")
      .select("id").maybeSingle();
    if (updateError) {
      console.error("[landlord/property-publish] update failed", { propertyId: parsed.data, code: updateError.code });
      return fail("internal_error", "The property could not be published. Please try again.");
    }
    // A concurrent state change can make the guarded UPDATE affect zero rows
    // without a database error. Never report success unless the row changed.
    if (!publishedProperty) {
      return fail("conflict", "The property changed while publishing. Refresh and try again.");
    }
    await supabase.rpc("log_audit_event", {
      p_action: "property.published",
      p_resource_type: "property",
      p_resource_id: parsed.data,
      p_severity: "info",
    });
    return ok({ published: true, property_id: parsed.data });
  });
}
