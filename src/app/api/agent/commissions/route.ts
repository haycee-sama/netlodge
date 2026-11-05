import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * GET /api/agent/commissions
 *
 * Paginated list of the authenticated agent's commission records from the
 * `agent_commissions` table (migration 0063). RLS restricts reads to rows
 * where agent_id = auth.uid(); we additionally filter explicitly so the
 * query planner can use the index.
 *
 * Query params:
 *   - page:     1-based page number (default 1)
 *   - pageSize: page size (default 20, max 100)
 *   - status:   all | pending | approved | paid | reversed (default all)
 *   - sort:     date | date_asc | amount | amount_asc (default date)
 *
 * Response:
 *   { items: CommissionRow[], total: number, stats: CommissionStats }
 *
 * Stats are computed over the agent's LIFETIME commissions (unfiltered) so
 * the summary cards stay stable while the table reflects the active filter.
 */
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

const VALID_STATUSES = ["pending", "approved", "paid", "reversed"] as const;
type CommissionStatus = (typeof VALID_STATUSES)[number];

const SORT_OPTIONS: Record<string, { column: "created_at" | "commission_kobo"; ascending: boolean }> = {
  date: { column: "created_at", ascending: false },
  date_asc: { column: "created_at", ascending: true },
  amount: { column: "commission_kobo", ascending: false },
  amount_asc: { column: "commission_kobo", ascending: true },
};

interface CommissionBooking {
  reference: string | null;
}
interface CommissionProperty {
  name: string | null;
}
interface CommissionStudent {
  first_name: string | null;
  last_name: string | null;
}

interface CommissionRow {
  id: string;
  reference: string;
  base_rent_kobo: number;
  commission_rate_pct: number | string;
  commission_kobo: number;
  beneficiary: "agent" | "netlodge";
  status: CommissionStatus;
  paid_at: string | null;
  created_at: string;
  bookings: CommissionBooking | null;
  properties: CommissionProperty | null;
  student: CommissionStudent | null;
}

interface CommissionStats {
  totalEarnedKobo: number;
  totalPaidKobo: number;
  pendingKobo: number;
  count: number;
  /** Most recent commission_rate_pct (latest by created_at). */
  latestRatePct: number;
}

interface CommissionListResponse {
  items: CommissionRow[];
  total: number;
  stats: CommissionStats;
}

/** Lightweight row used only to compute aggregate stats. */
interface StatsRow {
  commission_kobo: number;
  commission_rate_pct: number | string;
  status: CommissionStatus;
  created_at: string;
}

export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "agent-commissions", {
    capacity: 30,
    refillPerSecond: 2,
  });
  if (sec) return sec;

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    // Verify the caller is an agent (mirrors /api/agent/referrals auth pattern).
    const { data: roles } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id);
    const isAgent = (roles ?? []).some((r: { role: string }) => r.role === "agent");
    if (!isAgent) {
      return NextResponse.json(
        { error: "Only agents can view commissions" },
        { status: 403 },
      );
    }

    const sp = request.nextUrl.searchParams;
    const page = Math.max(1, Number(sp.get("page") ?? "1") || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(sp.get("pageSize") ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE),
    );
    const statusParam = sp.get("status") ?? "all";
    const sortKey = sp.get("sort") ?? "date";
    const sortConfig = SORT_OPTIONS[sortKey] ?? SORT_OPTIONS.date;

    // --- Paginated, filtered list with exact count ---
    // agent_commissions has two FKs to profiles (agent_id, student_id) and one
    // each to bookings (booking_id) and properties (property_id). We disambiguate
    // by naming the FK column explicitly and alias the student profile.
    let listQuery = supabase
      .from("agent_commissions")
      .select(
        [
          "id",
          "reference",
          "base_rent_kobo",
          "commission_rate_pct",
          "commission_kobo",
          "beneficiary",
          "status",
          "paid_at",
          "created_at",
          "bookings!booking_id(reference)",
          "properties!property_id(name)",
          "student:profiles!student_id(first_name, last_name)",
        ].join(", "),
        { count: "exact" },
      )
      .eq("agent_id", user.id);

    if (statusParam !== "all" && (VALID_STATUSES as readonly string[]).includes(statusParam)) {
      listQuery = listQuery.eq("status", statusParam);
    }

    listQuery = listQuery
      .order(sortConfig.column, { ascending: sortConfig.ascending })
      .range((page - 1) * pageSize, page * pageSize - 1);

    const { data, count, error: listError } = await listQuery;

    if (listError) {
      return NextResponse.json(
        { error: sanitizeMessage(listError.message) },
        { status: 500 },
      );
    }

    // --- Stats over the agent's full lifetime (unfiltered) ---
    const { data: statsRows, error: statsError } = await supabase
      .from("agent_commissions")
      .select("commission_kobo, commission_rate_pct, status, created_at")
      .eq("agent_id", user.id)
      .order("created_at", { ascending: false });

    if (statsError) {
      return NextResponse.json(
        { error: sanitizeMessage(statsError.message) },
        { status: 500 },
      );
    }

    const statsData = (statsRows ?? []) as unknown as StatsRow[];
    let totalEarnedKobo = 0;
    let totalPaidKobo = 0;
    let pendingKobo = 0;
    for (const r of statsData) {
      // Reversed commissions are clawed back — never count them as earned.
      if (r.status === "reversed") continue;
      const amount = Number(r.commission_kobo) || 0;
      totalEarnedKobo += amount;
      if (r.status === "paid") {
        totalPaidKobo += amount;
      } else {
        // pending or approved → awaiting payout
        pendingKobo += amount;
      }
    }
    const latestRatePct =
      statsData.length > 0 ? Number(statsData[0]?.commission_rate_pct ?? 0) || 0 : 0;

    const stats: CommissionStats = {
      totalEarnedKobo,
      totalPaidKobo,
      pendingKobo,
      count: statsData.length,
      latestRatePct,
    };

    const items = (data ?? []) as unknown as CommissionRow[];

    const response: CommissionListResponse = {
      items,
      total: count ?? 0,
      stats,
    };

    return NextResponse.json(response);
  } catch {
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
