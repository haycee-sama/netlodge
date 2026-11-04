import { NextRequest, NextResponse } from "next/server";
import { fetchPayments } from "@/lib/supabase/finance-service";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "finance-payments", { capacity: 30, refillPerSecond: 2 });
  if (sec) return sec;

  const sp = request.nextUrl.searchParams;
  const sortParam = sp.get("sort");
  const result = await fetchPayments({
    status: sp.get("status") ?? undefined,
    q: sp.get("q") ?? undefined,
    page: sp.get("page") ? Number(sp.get("page")) : 1,
    pageSize: sp.get("pageSize") ? Number(sp.get("pageSize")) : 20,
    from: sp.get("from") ?? undefined,
    to: sp.get("to") ?? undefined,
    sort: sortParam ? { column: sortParam.split(":")[0], direction: sortParam.split(":")[1] as "asc" | "desc" } : undefined,
  }, request);
  if (result.error) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.data);
}
