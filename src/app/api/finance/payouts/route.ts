import { NextResponse } from "next/server";

/**
 * /api/finance/payouts — DEPRECATED
 * 
 * Both GET and POST have been removed. Use the admin routes instead:
 * GET: /api/admin/finance/payouts
 * POST (approve): /api/admin/finance/payouts/[payoutId]/approve
 */
export async function GET() {
  return NextResponse.json({
    error: "This endpoint has been removed. Use /api/admin/finance/payouts instead.",
  }, { status: 410 });
}

export async function POST() {
  return NextResponse.json({
    error: "This endpoint has been removed. Use /api/admin/finance/payouts/[payoutId]/approve instead.",
  }, { status: 410 });
}
