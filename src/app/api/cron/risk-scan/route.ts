/** GET /api/cron/risk-scan — auto-detect risk indicators (TD-16). */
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
  if (!authenticate(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const svc = serviceClient();
  const { data, error } = await svc.rpc("scan_risk_indicators");
  if (error) {
    return NextResponse.json({ error: "Scan failed", detail: error.message }, { status: 500 });
  }
  return NextResponse.json({ flags_created: data ?? 0 });
}
