import { NextRequest, NextResponse } from "next/server";
import { fetchReconciliation, runReconciliation } from "@/lib/supabase/finance-service";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "finance-reconciliation", { capacity: 30, refillPerSecond: 2 });
  if (sec) return sec;

  const sp = request.nextUrl.searchParams;
  const result = await fetchReconciliation({
    status: sp.get("status") ?? undefined,
    page: sp.get("page") ? Number(sp.get("page")) : 1,
    pageSize: sp.get("pageSize") ? Number(sp.get("pageSize")) : 20,
    from: sp.get("from") ?? undefined,
    to: sp.get("to") ?? undefined,
    sort: sp.get("sort") ? { column: sp.get("sort")!.split(":")[0], direction: sp.get("sort")!.split(":")[1] as "asc" | "desc" } : undefined,
  }, request);
  if (result.error) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.data);
}
