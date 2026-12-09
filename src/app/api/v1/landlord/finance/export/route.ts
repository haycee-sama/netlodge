/**
 * GET /api/v1/landlord/finance/export — export the landlord's ledger as CSV.
 *
 * Streams a CSV file with columns: Date, Type, Account, Credit (NGN),
 * Debit (NGN), Description, Booking ID.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, fail, ok } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function escapeCSV(value: string): string {
  // Neutralize spreadsheet formulas before applying CSV quoting.
  const firstNonWhitespace = value.trimStart()[0];
  const safe = ["=", "+", "@", "-", "\t", "\r"].includes(firstNonWhitespace ?? "")
    ? "'" + value
    : value;
  const needsQuotes = safe.includes(",") || safe.includes('"') || safe.includes(String.fromCharCode(10)) || safe.includes(String.fromCharCode(13));
  return needsQuotes ? '"' + safe.replace(/"/g, '""') + '"' : safe;
}

export async function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("landlord.finance.read_own");
    const rl = await enforceRateLimit(`${profileId}:landlord:finance:export`, "read", { failClosed: true }); if (rl) return rl;

    const supabase = await createTypedClient();

    const { data, error } = await supabase
      .from("financial_ledger_entries")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(500);

    if (error) return fail("internal_error", "Export failed");

    const headers = ["Date", "Type", "Account", "Credit (NGN)", "Debit (NGN)", "Description", "Source Type", "Booking ID"];
    const rows = (data ?? []).map(e => [
      new Date(e.created_at).toISOString(),
      e.entry_type ?? "",
      e.account_code ?? "",
      ((e.credit_kobo ?? 0) / 100).toFixed(2),
      ((e.debit_kobo ?? 0) / 100).toFixed(2),
      e.description ?? "",
      e.source_type ?? "",
      e.booking_id ?? "",
    ].map(escapeCSV).join(","));

    const csv = [headers.join(","), ...rows].join("\n");
    const filename = `netlodge-ledger-${new Date().toISOString().slice(0, 10)}.csv`;

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
