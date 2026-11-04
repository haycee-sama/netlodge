"use client";

import * as React from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { AdminPageHeader } from "@/components/admin/admin-page-components";
import { useAuth } from "@/lib/auth/auth-context";
import { formatDateTime, formatRelativeTime } from "@/lib/utils/format";
import { Loader2, ShieldAlert, Search, RefreshCw, ChevronDown, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";

interface Resolver {
  email: string;
  first_name: string | null;
  last_name: string | null;
}

interface LoginAlertRow {
  id: string;
  user_id: string | null;
  email: string;
  rule: string;
  severity: "low" | "medium" | "high" | "critical";
  evidence: Record<string, unknown>;
  ip_address: string | null;
  country: string | null;
  resolved_at: string | null;
  resolved_by: string | null;
  resolution_notes: string | null;
  created_at: string;
  resolver: Resolver | null;
}

interface LoginAlertStats {
  openAlerts: number;
  criticalUnresolved: number;
  resolvedThisWeek: number;
  totalThisWeek: number;
}

interface LoginAlertsResponse {
  items: LoginAlertRow[];
  total: number;
  stats: LoginAlertStats;
  error?: string;
}

const SEVERITY_TONE: Record<string, string> = {
  low: "bg-blue-100 text-blue-800",
  medium: "bg-amber-100 text-amber-800",
  high: "bg-orange-100 text-orange-800",
  critical: "bg-red-100 text-red-800",
};

const RULE_LABEL: Record<string, string> = {
  R1_BRUTE_FORCE: "Brute force",
  R2_DISTRIBUTED_FAILURE: "Distributed failure",
  R3_NEW_COUNTRY: "New country",
  R4_IMPOSSIBLE_TRAVEL: "Impossible travel",
};

function ruleLabel(rule: string): string {
  return RULE_LABEL[rule] ?? rule.replace(/_/g, " ");
}

function formatEvidence(evidence: Record<string, unknown>): string {
  try {
    return JSON.stringify(evidence, null, 2);
  } catch {
    return "{}";
  }
}

export default function AdminLoginAlertsPage() {
  const { session } = useAuth();
  const isAuthenticated = session?.authenticated === true;

  const [rows, setRows] = React.useState<LoginAlertRow[]>([]);
  const [total, setTotal] = React.useState(0);
  const [stats, setStats] = React.useState<LoginAlertStats>({
    openAlerts: 0,
    criticalUnresolved: 0,
    resolvedThisWeek: 0,
    totalThisWeek: 0,
  });
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [severity, setSeverity] = React.useState<"all" | "low" | "medium" | "high" | "critical">("all");
  const [resolvedFilter, setResolvedFilter] = React.useState<"all" | "true" | "false">("all");
  const [rule, setRule] = React.useState("");
  const [debouncedRule, setDebouncedRule] = React.useState("");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [page, setPage] = React.useState(1);
  const pageSize = 25;

  // Resolve dialog state
  const [resolveTarget, setResolveTarget] = React.useState<LoginAlertRow | null>(null);
  const [resolveNotes, setResolveNotes] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  // Debounce rule search so we don't fire a request on every keystroke.
  React.useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedRule(rule);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [rule]);

  const fetchPage = React.useCallback(async () => {
    if (!isAuthenticated) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (severity !== "all") params.set("severity", severity);
      if (resolvedFilter !== "all") params.set("resolved", resolvedFilter);
      if (debouncedRule.trim()) params.set("rule", debouncedRule.trim());
      if (from) params.set("from", new Date(from).toISOString());
      if (to) params.set("to", new Date(to).toISOString());

      const res = await fetch(`/api/admin/login-alerts?${params.toString()}`, {
        credentials: "include",
      });
      const data = (await res.json()) as LoginAlertsResponse;
      if (!res.ok) {
        setError(data.error ?? `Failed (${res.status})`);
        setRows([]);
        setTotal(0);
      } else {
        setRows(data.items ?? []);
        setTotal(data.total ?? 0);
        if (data.stats) setStats(data.stats);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, page, pageSize, severity, resolvedFilter, debouncedRule, from, to]);

  React.useEffect(() => {
    fetchPage();
  }, [fetchPage]);

  function openResolveDialog(alert: LoginAlertRow) {
    setResolveTarget(alert);
    setResolveNotes("");
  }

  async function confirmResolve() {
    if (!resolveTarget) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/admin/login-alerts/${resolveTarget.id}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          resolutionNotes: resolveNotes.trim() || undefined,
        }),
      });
      const data = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !data.success) {
        toast.error("Failed to resolve alert", {
          description: data.error ?? `Failed (${res.status})`,
        });
        return;
      }
      toast.success("Alert resolved", {
        description: "The alert has been marked as resolved and logged.",
      });
      setResolveTarget(null);
      setResolveNotes("");
      await fetchPage();
    } catch (e) {
      toast.error("Network error", {
        description: e instanceof Error ? e.message : undefined,
      });
    } finally {
      setSubmitting(false);
    }
  }

  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-7xl space-y-6">
        <AdminPageHeader eyebrow="Trust & system" title="Login alerts" />
        <Card>
          <CardContent className="p-6 text-center text-sm text-muted-foreground">
            Sign in with a Super Admin or Support Staff account to view login alerts.
          </CardContent>
        </Card>
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const statCards: {
    label: string;
    value: number;
    tone: string;
  }[] = [
    { label: "Open alerts", value: stats.openAlerts, tone: "text-amber-700" },
    {
      label: "Critical unresolved",
      value: stats.criticalUnresolved,
      tone: "text-red-700",
    },
    {
      label: "Resolved this week",
      value: stats.resolvedThisWeek,
      tone: "text-green-700",
    },
    {
      label: "Total this week",
      value: stats.totalThisWeek,
      tone: "text-foreground",
    },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <AdminPageHeader
        eyebrow="Trust & system"
        title="Login alerts"
        description="Review and resolve suspicious-login alerts: brute force, distributed failures, new-country sign-ins, and impossible travel. Super Admin and Support Staff only."
        breadcrumbs={[
          { label: "Super Admin", href: "/admin" },
          { label: "Security", href: "/admin/security" },
          { label: "Login alerts" },
        ]}
      />

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {statCards.map((card) => (
          <Card key={card.label}>
            <CardContent className="flex flex-col gap-1 p-4">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                {card.label}
              </span>
              <span className={`text-2xl font-bold ${card.tone}`}>{card.value}</span>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-4">
          <Select
            value={severity}
            onValueChange={(v) => {
              setSeverity(v as typeof severity);
              setPage(1);
            }}
          >
            <SelectTrigger className="h-9 w-44" aria-label="Filter by severity">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All severities</SelectItem>
              <SelectItem value="low">Low</SelectItem>
              <SelectItem value="medium">Medium</SelectItem>
              <SelectItem value="high">High</SelectItem>
              <SelectItem value="critical">Critical</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={resolvedFilter}
            onValueChange={(v) => {
              setResolvedFilter(v as "all" | "true" | "false");
              setPage(1);
            }}
          >
            <SelectTrigger className="h-9 w-44" aria-label="Filter by resolved state">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              <SelectItem value="false">Unresolved</SelectItem>
              <SelectItem value="true">Resolved</SelectItem>
            </SelectContent>
          </Select>
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              placeholder="Search rule, e.g. brute_force"
              className="h-9 pl-9"
              value={rule}
              onChange={(e) => setRule(e.target.value)}
              aria-label="Search by rule"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="from" className="text-xs text-muted-foreground">From</label>
            <Input
              id="from"
              type="date"
              className="h-9 w-40"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="to" className="text-xs text-muted-foreground">To</label>
            <Input
              id="to"
              type="date"
              className="h-9 w-40"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="h-9 ml-auto"
            onClick={fetchPage}
            disabled={loading}
            aria-label="Refresh"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
          </Button>
        </CardContent>
      </Card>

      {error && (
        <Card className="border-destructive/40 bg-destructive/5">
          <CardContent className="flex items-center justify-between p-4 text-sm text-destructive">
            <span>{error}</span>
            <Button variant="outline" size="sm" onClick={fetchPage}>Retry</Button>
          </CardContent>
        </Card>
      )}

      {!error && (
        <Card>
          <CardContent className="p-0">
            {loading ? (
              <div className="flex items-center justify-center py-16">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : rows.length === 0 ? (
              <div className="flex flex-col items-center gap-3 py-16 text-center">
                <ShieldAlert className="h-8 w-8 text-muted-foreground" aria-hidden />
                <p className="text-sm font-medium">No login alerts match your filters</p>
                <p className="text-xs text-muted-foreground max-w-md">
                  Alerts are generated automatically when suspicious-login rules
                  fire. Adjust the filters above to widen your search.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {rows.map((alert) => (
                  <li key={alert.id} className="space-y-2 p-4">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium break-all">{alert.email}</span>
                          <Badge variant="outline" className="text-xs">
                            {ruleLabel(alert.rule)}
                          </Badge>
                          <Badge
                            className={`text-xs ${SEVERITY_TONE[alert.severity] ?? "bg-muted text-muted-foreground"} hover:opacity-90`}
                          >
                            {alert.severity}
                          </Badge>
                          {alert.resolved_at ? (
                            <Badge
                              variant="outline"
                              className="text-xs text-green-700"
                            >
                              Resolved
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="text-xs text-amber-700"
                            >
                              Open
                            </Badge>
                          )}
                          <span
                            className="ml-auto text-xs text-muted-foreground"
                            title={formatDateTime(alert.created_at)}
                          >
                            {formatRelativeTime(alert.created_at)}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                          <span>
                            IP:{" "}
                            <span className="font-mono text-foreground">
                              {alert.ip_address ?? "—"}
                            </span>
                          </span>
                          <span>
                            Country:{" "}
                            <span className="text-foreground">
                              {alert.country ?? "—"}
                            </span>
                          </span>
                          <span>
                            Rule:{" "}
                            <span className="font-mono text-foreground">
                              {alert.rule}
                            </span>
                          </span>
                        </div>

                        <Collapsible>
                          <CollapsibleTrigger asChild>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2 text-xs"
                            >
                              <ChevronDown className="mr-1 h-3 w-3" />
                              Evidence
                            </Button>
                          </CollapsibleTrigger>
                          <CollapsibleContent className="mt-1">
                            <pre className="max-h-64 overflow-auto rounded-md bg-muted p-3 text-xs leading-relaxed text-muted-foreground">
                              {formatEvidence(alert.evidence)}
                            </pre>
                          </CollapsibleContent>
                        </Collapsible>

                        {alert.resolved_at && (
                          <div className="space-y-1 rounded-md border border-border bg-muted/40 p-3 text-xs">
                            <div className="flex items-center gap-1.5 text-green-700">
                              <CheckCircle2 className="h-3 w-3" aria-hidden />
                              <span>
                                Resolved{" "}
                                <span title={formatDateTime(alert.resolved_at)}>
                                  {formatRelativeTime(alert.resolved_at)}
                                </span>
                                {alert.resolver && (
                                  <>
                                    {" "}by{" "}
                                    <span className="font-medium text-foreground">
                                      {[
                                        alert.resolver.first_name,
                                        alert.resolver.last_name,
                                      ]
                                        .filter(Boolean)
                                        .join(" ") || alert.resolver.email}
                                    </span>
                                  </>
                                )}
                              </span>
                            </div>
                            {alert.resolution_notes && (
                              <p className="text-muted-foreground">
                                Notes: {alert.resolution_notes}
                              </p>
                            )}
                          </div>
                        )}
                      </div>

                      {!alert.resolved_at && (
                        <Button
                          size="sm"
                          variant="default"
                          onClick={() => openResolveDialog(alert)}
                          disabled={submitting && resolveTarget?.id === alert.id}
                        >
                          <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                          Resolve
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {!loading && rows.length > 0 && (
              <div className="flex items-center justify-between border-t border-border px-4 py-3 text-sm">
                <p className="text-muted-foreground">
                  Showing {(page - 1) * pageSize + 1}–
                  {Math.min(page * pageSize, total)} of {total}
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page === 1 || loading}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    Previous
                  </Button>
                  <span className="self-center text-xs text-muted-foreground">
                    Page {page} of {totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page >= totalPages || loading}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Dialog
        open={!!resolveTarget}
        onOpenChange={(open) => {
          if (!open) {
            setResolveTarget(null);
            setResolveNotes("");
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Resolve login alert</DialogTitle>
            <DialogDescription>
              Mark this alert as resolved. The action is logged with your
              account, the current timestamp, and any notes you add below.
            </DialogDescription>
          </DialogHeader>
          {resolveTarget && (
            <div className="space-y-3 rounded-md border border-border bg-muted/40 p-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-foreground">
                  {resolveTarget.email}
                </span>
                <Badge variant="outline">{ruleLabel(resolveTarget.rule)}</Badge>
                <Badge
                  className={`${SEVERITY_TONE[resolveTarget.severity] ?? "bg-muted text-muted-foreground"} hover:opacity-90`}
                >
                  {resolveTarget.severity}
                </Badge>
              </div>
              <p className="text-muted-foreground">
                IP:{" "}
                <span className="font-mono text-foreground">
                  {resolveTarget.ip_address ?? "—"}
                </span>
                {resolveTarget.country && (
                  <>
                    {" · "}Country:{" "}
                    <span className="text-foreground">
                      {resolveTarget.country}
                    </span>
                  </>
                )}
              </p>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="resolveNotes">Resolution notes (optional)</Label>
            <Textarea
              id="resolveNotes"
              rows={4}
              placeholder="What did you find? Was the alert a true positive? Did you contact the user?"
              value={resolveNotes}
              onChange={(e) => setResolveNotes(e.target.value)}
              maxLength={2000}
            />
            <p className="text-xs text-muted-foreground">
              Visible to other admins who later review this alert.
            </p>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setResolveTarget(null);
                setResolveNotes("");
              }}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button onClick={confirmResolve} disabled={submitting}>
              {submitting ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="mr-2 h-4 w-4" />
              )}
              Resolve alert
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
