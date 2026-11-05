import { timingSafeEqual } from "@/lib/security/timing-safe";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * GET /api/cron/saved-searches
 * Daily cron that sends digest emails for saved searches with new matching properties.
 * CRON_SECRET gated. Schedule: daily at 05:00 UTC (06:00 WAT).
 */
export async function GET(request: NextRequest) {
  const cronSecret = request.headers.get("x-cron-secret") ?? request.nextUrl.searchParams.get("secret") ?? "";
  if (!timingSafeEqual(cronSecret, process.env.CRON_SECRET || "")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const results = { searchesProcessed: 0, emailsSent: 0, errors: [] as string[] };

  try {
    const admin = createAdminClient();

    // Get all active saved searches
    const { data: searches, error } = await admin
      .from("saved_searches")
      .select("id, user_id, name, filters, last_notified_at")
      .eq("is_active", true);

    if (error) {
      results.errors.push(error.message);
      return NextResponse.json({ success: false, ...results }, { status: 500 });
    }

    if (!searches || searches.length === 0) {
      return NextResponse.json({ success: true, message: "No active saved searches", ...results });
    }

    const now = new Date().toISOString();

    for (const search of searches) {
      try {
        // Build query from saved filters
        let query = admin
          .from("properties")
          .select("id, name, slug, public_address_line, city, price_from_kobo, available_units")
          .eq("status", "verified")
          .eq("verification_status", "approved");

        // Apply saved filters from JSONB
        const filters = search.filters as Record<string, unknown>;
        if (filters.university) query = query.eq("university_id", filters.university);
        if (filters.max_budget) query = query.lte("price_from_kobo", Number(filters.max_budget) * 100);
        if (filters.unit_type) query = query.eq("type", filters.unit_type);

        // Only properties published since last notification
        const since = search.last_notified_at ?? new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        query = query.gte("updated_at", since);

        const { data: newProperties } = await query.limit(5);

        if (newProperties && newProperties.length > 0) {
          // Queue digest email
          const { sendEmailNotification } = await import("@/lib/notifications/email");
          const propertyList = newProperties
            .map((p: any) => `• ${p.name} — ${p.city} — ${formatNgn(p.price_from_kobo)}/yr`)
            .join("\n");

          sendEmailNotification({
            userId: search.user_id,
            type: "saved_search_digest",
            title: `New properties matching "${search.name}"`,
            body: `We found ${newProperties.length} new propert${newProperties.length === 1 ? "y" : "ies"} matching your saved search "${search.name}":\n\n${propertyList}\n\nView all results at /search\n\nManage your saved searches at /student/settings`,
            href: "/search",
          });

          results.emailsSent++;
        }

        // Update last_notified_at regardless (so old properties aren't re-scanned)
        await admin
          .from("saved_searches")
          .update({ last_notified_at: now })
          .eq("id", search.id);

        results.searchesProcessed++;
      } catch (err) {
        results.errors.push(`Search ${search.id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    return NextResponse.json({ success: true, ...results });
  } catch (err) {
    results.errors.push(`Fatal: ${err instanceof Error ? err.message : String(err)}`);
    return NextResponse.json({ success: false, ...results }, { status: 500 });
  }
}

function formatNgn(kobo: number): string {
  return "₦" + Math.floor((kobo ?? 0) / 100).toLocaleString("en-NG");
}
