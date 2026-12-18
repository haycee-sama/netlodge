/** GET /api/cron/risk-scan — auto-detect risk indicators (TD-16). */
import { serviceClient } from "@/lib/api/service-client";
import { authenticateCronRequest } from "@/lib/api/cron-auth";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";



export async function GET(request: Request) {
  if (!authenticateCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const svc = serviceClient();
  const { data, error } = await svc.rpc("scan_risk_indicators");
  if (error) {
    console.error("[cron] risk scan failed", { code: error.code ?? "unknown" });
    return NextResponse.json({ error: "Scan failed" }, { status: 500 });
  }
  return NextResponse.json({ flags_created: data ?? 0 });
}
