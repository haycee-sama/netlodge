"use client";

import * as React from "react";
import {
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  ChevronDown,
  FileText,
  Loader2,
  XCircle,
} from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader, EmptyState, StatCard } from "@/components/shared/page-components";
import { StatusBadge } from "@/components/shared/status-badges";
import { useAuth } from "@/lib/auth/auth-context";
import { createClient } from "@/lib/supabase/client";
import { formatDateTime } from "@/lib/utils/format";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type InspectionStatus = "scheduled" | "completed" | "cancelled" | "rescheduled";

interface VerificationCaseLite {
  entity_label: string | null;
}

interface InspectionRecord {
  id: string;
  status: InspectionStatus;
  scheduled_at: string;
  completed_at: string | null;
  findings: string;
  recommendations: string;
  inspector_name: string;
  report_path: string | null;
  case_id: string;
  created_at: string;
  // PostgREST returns foreign-key joins as an array of rows.
  verification_cases: VerificationCaseLite[] | null;
}

type StatusFilter = "all" | InspectionStatus;

interface StatusMeta {
  label: string;
  tone: "default" | "success" | "warning" | "danger" | "info" | "muted";
}

const STATUS_META: Record<InspectionStatus, StatusMeta> = {
  scheduled: { label: "Scheduled", tone: "warning" },
  completed: { label: "Completed", tone: "success" },
  cancelled: { label: "Cancelled", tone: "danger" },
  rescheduled: { label: "Rescheduled", tone: "info" },
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function ManagerInspectionsPage() {
  const { session } = useAuth();
  const isAuthenticated = session?.authenticated === true;

  const [all, setAll] = React.useState<InspectionRecord[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("all");
  const [fromDate, setFromDate] = React.useState<string>("");
  const [toDate, setToDate] = React.useState<string>("");
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set());

  // --- Load inspections -----------------------------------------------------
  React.useEffect(() => {
    if (!isAuthenticated) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    const supabase = createClient();
    supabase
      .from("inspection_records")
      .select(
        "id, status, scheduled_at, completed_at, findings, recommendations, inspector_name, report_path, case_id, created_at, verification_cases(entity_label)",
      )
      .order("scheduled_at", { ascending: false })
      .limit(100)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setLoadError(error.message);
          setAll([]);
        } else {
          setAll((data ?? []) as InspectionRecord[]);
        }
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  // --- Apply filters on the client ------------------------------------------
  const filtered = React.useMemo(() => {
    return all.filter((rec) => {
      if (statusFilter !== "all" && rec.status !== statusFilter) return false;
      if (fromDate) {
        const from = new Date(`${fromDate}T00:00:00`).getTime();
        if (new Date(rec.scheduled_at).getTime() < from) return false;
      }
      if (toDate) {
        const to = new Date(`${toDate}T23:59:59`).getTime();
        if (new Date(rec.scheduled_at).getTime() > to) return false;
      }
      return true;
    });
  }, [all, statusFilter, fromDate, toDate]);

  // --- Stats (computed from the unfiltered set so totals stay stable) -------
  const stats = React.useMemo(() => {
    const total = all.length;
    const scheduled = all.filter((r) => r.status === "scheduled").length;
    const completed = all.filter((r) => r.status === "completed").length;
    const cancelled = all.filter((r) => r.status === "cancelled").length;
    return { total, scheduled, completed, cancelled };
  }, [all]);

  // --- Expand / collapse ----------------------------------------------------
  function toggleExpanded(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function clearFilters() {
    setStatusFilter("all");
    setFromDate("");
    setToDate("");
  }

  const hasActiveFilters = statusFilter !== "all" || fromDate !== "" || toDate !== "";

  // --- Render: not authenticated --------------------------------------------
  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <PageHeader title="Inspections" />
        <Card>
          <CardContent className="p-6 text-center text-sm text-muted-foreground">
            Sign in to view inspection records.
          </CardContent>
        </Card>
      </div>
    );
  }

  // --- Render: loading ------------------------------------------------------
  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
        <span className="sr-only">Loading inspections</span>
      </div>
    );
  }

  // --- Render: main ---------------------------------------------------------
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        eyebrow="Operations"
        title="Inspections"
        description="Property inspection records for your assigned properties. Click a row to expand the full findings and recommendations."
      />

      {/* Stat cards ------------------------------------------------------- */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total"
          value={stats.total}
          icon={<ClipboardCheck className="h-4 w-4" aria-hidden />}
        />
        <StatCard
          label="Scheduled"
          value={stats.scheduled}
          icon={<CalendarClock className="h-4 w-4" aria-hidden />}
          hint="Pending inspections"
        />
        <StatCard
          label="Completed"
          value={stats.completed}
          icon={<CheckCircle2 className="h-4 w-4" aria-hidden />}
        />
        <StatCard
          label="Cancelled"
          value={stats.cancelled}
          icon={<XCircle className="h-4 w-4" aria-hidden />}
        />
      </div>

      {/* Filter bar ------------------------------------------------------- */}
      <Card>
        <CardContent className="grid gap-4 p-4 md:grid-cols-[180px_1fr_1fr_auto] md:items-end">
          <div className="space-y-1.5">
            <Label htmlFor="statusFilter" className="text-xs uppercase tracking-wider text-muted-foreground">
              Status
            </Label>
            <Select
              value={statusFilter}
              onValueChange={(v) => setStatusFilter(v as StatusFilter)}
            >
              <SelectTrigger id="statusFilter" className="w-full">
                <SelectValue placeholder="All statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="scheduled">Scheduled</SelectItem>
                <SelectItem value="completed">Completed</SelectItem>
                <SelectItem value="cancelled">Cancelled</SelectItem>
                <SelectItem value="rescheduled">Rescheduled</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fromDate" className="text-xs uppercase tracking-wider text-muted-foreground">
              From
            </Label>
            <Input
              id="fromDate"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="toDate" className="text-xs uppercase tracking-wider text-muted-foreground">
              To
            </Label>
            <Input
              id="toDate"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={clearFilters}
            disabled={!hasActiveFilters}
            className="h-9"
          >
            Reset
          </Button>
        </CardContent>
      </Card>

      {/* Load error ------------------------------------------------------- */}
      {loadError && (
        <Card>
          <CardContent className="flex items-start gap-2 p-4 text-sm text-destructive">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>Could not load inspections: {loadError}</span>
          </CardContent>
        </Card>
      )}

      {/* List ------------------------------------------------------------- */}
      {!loadError && filtered.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheck className="h-5 w-5" />}
          title={hasActiveFilters ? "No inspections match your filters" : "No inspections"}
          description={
            hasActiveFilters
              ? "Try adjusting the status or date filters above."
              : "Inspection records will appear here when verification officers schedule them."
          }
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-y divide-border">
              {filtered.map((rec) => {
                const meta = STATUS_META[rec.status];
                const isOpen = expanded.has(rec.id);
                return (
                  <li key={rec.id}>
                    <button
                      type="button"
                      onClick={() => toggleExpanded(rec.id)}
                      aria-expanded={isOpen}
                      className="flex w-full items-start justify-between gap-3 p-4 text-left transition-colors hover:bg-muted/40"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="truncate font-medium">
                          {rec.verification_cases?.[0]?.entity_label ?? "Inspection"}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Scheduled: {formatDateTime(rec.scheduled_at)}
                        </p>
                        {rec.completed_at && (
                          <p className="text-xs text-muted-foreground">
                            Completed: {formatDateTime(rec.completed_at)}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                        <ChevronDown
                          className={`h-4 w-4 text-muted-foreground transition-transform ${
                            isOpen ? "rotate-180" : ""
                          }`}
                          aria-hidden
                        />
                      </div>
                    </button>

                    {isOpen && (
                      <div className="space-y-4 border-t border-border bg-muted/20 p-4 text-sm">
                        <div className="grid gap-4 sm:grid-cols-2">
                          <div className="space-y-1">
                            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                              Inspector
                            </p>
                            <p className="font-medium">{rec.inspector_name || "Unassigned"}</p>
                          </div>
                          <div className="space-y-1">
                            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                              Created
                            </p>
                            <p className="font-medium">{formatDateTime(rec.created_at)}</p>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            Findings
                          </p>
                          <p className="whitespace-pre-wrap text-foreground">
                            {rec.findings || "No findings recorded."}
                          </p>
                        </div>

                        <div className="space-y-1">
                          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            Recommendations
                          </p>
                          <p className="whitespace-pre-wrap text-foreground">
                            {rec.recommendations || "No recommendations recorded."}
                          </p>
                        </div>

                        {rec.report_path && (
                          <div className="pt-1">
                            <Button asChild variant="outline" size="sm">
                              <a
                                href={rec.report_path}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                <FileText className="mr-2 h-4 w-4" aria-hidden />
                                View report
                              </a>
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
