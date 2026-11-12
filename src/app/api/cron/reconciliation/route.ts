/** GET /api/cron/reconciliation — daily financial reconciliation scan. */
import { serviceClient } from "@/lib/api/service-client";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function authenticate(request: Request): boolean {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false;
  const header = request.headers.get("x-vercel-cron-auth") || request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : header;
  if (!token || token.length !== expected.length) return false;
  return token === expected;
}

export async function GET(request: Request) {
  if (!authenticate(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const svc: any = serviceClient();
  const results: Record<string, unknown> = {};

  // 1. Confirmed bookings without financial allocation
  const { data: unallocated } = await svc
    .from("bookings").select("id, reference").in("status", ["confirmed","checked_in","occupied","checked_out","completed"])
    .not("id","in","(select booking_id from booking_financial_allocations)");
  results.unallocated_bookings = unallocated?.length ?? 0;

  // 2. Successful payments with reconciliation exceptions
  const { count: reconExceptions } = await svc
    .from("payment_attempts").select("*", { count: "exact", head: true })
    .eq("status","success").neq("reconciliation_status","ok");
  results.reconciliation_exceptions = reconExceptions ?? 0;

  // 3. Ledger balance check (total debits must equal total credits)
  const { data: ledgerSums } = await svc.rpc("get_active_config_value", { p_config_key: "nonexistent" }).then(() => null).catch(() => null);
  // Use direct query instead
  const { data: ledgerData } = await svc.from("financial_ledger_entries").select("debit_kobo, credit_kobo");
  const totalDebit = (ledgerData ?? []).reduce((s: number, e: any) => s + Number(e.debit_kobo), 0);
  const totalCredit = (ledgerData ?? []).reduce((s: number, e: any) => s + Number(e.credit_kobo), 0);
  results.ledger_total_debit_kobo = totalDebit;
  results.ledger_total_credit_kobo = totalCredit;
  results.ledger_balanced = totalDebit === totalCredit;

  // 4. Pending payout requests
  const { count: pendingPayouts } = await svc
    .from("payout_requests").select("*", { count: "exact", head: true }).eq("status","pending");
  results.pending_payouts = pendingPayouts ?? 0;

  return NextResponse.json({ status: "completed", ...results });
}
