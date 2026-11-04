import { NextRequest, NextResponse } from "next/server";
import { fetchRefunds, createRefund } from "@/lib/supabase/finance-service";
import { securityCheck } from "@/lib/security/api-security";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "finance-refunds", { capacity: 30, refillPerSecond: 2 });
  if (sec) return sec;

  const sp = request.nextUrl.searchParams;
  const result = await fetchRefunds({
    status: sp.get("status") ?? undefined,
    q: sp.get("q") ?? undefined,
    page: sp.get("page") ? Number(sp.get("page")) : 1,
    pageSize: sp.get("pageSize") ? Number(sp.get("pageSize")) : 20,
    from: sp.get("from") ?? undefined,
    to: sp.get("to") ?? undefined,
    sort: sp.get("sort") ? { column: sp.get("sort")!.split(":")[0], direction: sp.get("sort")!.split(":")[1] as "asc" | "desc" } : undefined,
  }, request);
  if (result.error) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.data);
}

/**
 * POST /api/admin/finance/refunds
 *
 * Body accepts EITHER:
 *   { paymentId: "<uuid>", amountKobo, reason, reasonDetail }   — UUID form
 *   { paymentReference: "NLG-PAY-…", amountKobo, reason, reasonDetail } — reference form
 *
 * The QA-Phase-8 critical finding was that the UI modal labeled the input
 * "Payment ID" with placeholder "uuid of the successful payment", but
 * finance admins naturally typed the human-readable payment reference
 * (e.g. `NLG-PAY-ABC123`) shown in the refunds list. The server then
 * passed the reference straight to the `create_refund` RPC which expects
 * a UUID, producing: `invalid input syntax for type uuid`.
 *
 * Fix: if the caller passes `paymentReference` (or passes `paymentId`
 * containing a non-UUID string), resolve it to a UUID by looking up
 * `payments.reference = $1`. This keeps the UI simple — admins can type
 * whatever they see on screen.
 */
export async function POST(request: NextRequest) {
  const sec = await securityCheck(request, "finance-refund-create", { capacity: 5, refillPerSecond: 0.2, failClosed: true });
  if (sec) return sec;

  let body: { paymentId?: string; paymentReference?: string; amountKobo?: number; reason?: string; reasonDetail?: string };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  if (!body.amountKobo || !body.reason || !body.reasonDetail) {
    return NextResponse.json({ error: "amountKobo, reason, reasonDetail are required (plus paymentId OR paymentReference)" }, { status: 400 });
  }

  let paymentId = body.paymentId?.trim();
  const paymentReference = body.paymentReference?.trim();

  // If only a reference was supplied, OR if paymentId doesn't look like a
  // UUID (contains a hyphen prefix like "NLG-" or isn't 36 chars), resolve
  // it via the payments table.
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const looksLikeUuid = paymentId ? UUID_RE.test(paymentId) : false;
  const needsLookup = !looksLikeUuid && (paymentReference || paymentId);

  if (needsLookup) {
    const refToLookup = paymentReference || paymentId || "";
    if (!refToLookup) {
      return NextResponse.json({ error: "paymentId (UUID) or paymentReference is required" }, { status: 400 });
    }
    const supabase = await createServerClient();
    const { data: paymentRow, error: lookupError } = await supabase
      .from("payments")
      .select("id")
      .eq("reference", refToLookup)
      .maybeSingle();
    if (lookupError) {
      return NextResponse.json({ error: `Failed to look up payment by reference: ${lookupError.message}` }, { status: 500 });
    }
    if (!paymentRow) {
      return NextResponse.json({ error: `No payment found with reference '${refToLookup}'. Check the reference and try again, or pass the payment UUID directly.` }, { status: 404 });
    }
    paymentId = paymentRow.id;
  } else if (!paymentId) {
    return NextResponse.json({ error: "paymentId (UUID) or paymentReference is required" }, { status: 400 });
  }

  const result = await createRefund({
    paymentId: paymentId!,
    amountKobo: body.amountKobo,
    reason: body.reason,
    reasonDetail: body.reasonDetail,
  }, request);
  if (result.error) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.data, { status: 201 });
}
