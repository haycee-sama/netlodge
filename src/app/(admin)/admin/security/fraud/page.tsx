"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Loader2, ShieldAlert, CheckCircle2, XCircle } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-components";
import { useAuth } from "@/lib/auth/auth-context";
import { formatRelativeTime } from "@/lib/utils/format";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { sanitizeError } from "@/lib/utils/error-sanitize";

interface FraudSignal {
  id: string;
  signal_type: string;
  user_id: string | null;
  booking_id: string | null;
  payment_id: string | null;
  severity: string;
  evidence: Record<string, unknown>;
  status: string;
  resolved_at: string | null;
  resolution_notes: string | null;
  created_at: string;
}

export default function FraudSignalsPage() {
  const { session } = useAuth();
  const [signals, setSignals] = React.useState<FraudSignal[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [resolving, setResolving] = React.useState<string | null>(null);
  const [resolveAction, setResolveAction] = React.useState<"dismiss" | "confirm" | null>(null);

  const fetchSignals = React.useCallback(async () => {
    if (!session?.authenticated) { setLoading(false); return; }
    setLoading(true);
    const supabase = createClient();
    const { data, error } = await supabase
      .from("fraud_signals")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) setError(sanitizeError(error));
    else setSignals(data ?? []);
    setLoading(false);
  }, [session]);

  React.useEffect(() => { fetchSignals(); }, [fetchSignals]);

  async function resolveSignal(id: string, action: "dismiss" | "confirm") {
    setResolving(id);
    const supabase = createClient();
    const { error } = await supabase
      .from("fraud_signals")
      .update({
        status: action === "dismiss" ? "dismissed" : "confirmed",
        resolved_at: new Date().toISOString(),
      })
      .eq("id", id);
    if (error) toast.error("Failed to resolve signal");
    else {
      toast.success(action === "dismiss" ? "Signal dismissed" : "Signal confirmed");
      fetchSignals();
    }
    setResolving(null);
    setResolveAction(null);
  }

  if (loading) return <div className="flex min-h-[60vh] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <AdminPageHeader
        eyebrow="Security"
        title="Fraud signals"
        description="Automated fraud detection signals from booking, payment, and login events."
        breadcrumbs={[{ label: "Admin", href: "/admin" }, { label: "Security", href: "/admin/security" }, { label: "Fraud" }]}
      />

      {error && <Card className="border-destructive/40 bg-destructive/5"><CardContent className="p-4 text-sm text-destructive">{error}</CardContent></Card>}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card><CardContent className="space-y-1 p-4"><p className="text-xs text-muted-foreground">Open signals</p><p className="text-2xl font-bold text-destructive">{signals.filter(s => s.status === "open").length}</p></CardContent></Card>
        <Card><CardContent className="space-y-1 p-4"><p className="text-xs text-muted-foreground">Dismissed</p><p className="text-2xl font-bold text-muted-foreground">{signals.filter(s => s.status === "dismissed").length}</p></CardContent></Card>
        <Card><CardContent className="space-y-1 p-4"><p className="text-xs text-muted-foreground">Confirmed</p><p className="text-2xl font-bold text-warning-foreground">{signals.filter(s => s.status === "confirmed").length}</p></CardContent></Card>
      </div>

      {signals.length === 0 ? (
        <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">No fraud signals detected. The system is monitoring booking, payment, and login events.</CardContent></Card>
      ) : (
        <Card>
          <CardHeader><CardTitle className="text-base">Signals ({signals.length})</CardTitle></CardHeader>
          <CardContent className="p-0">
            <ul className="divide-y divide-border">
              {signals.map((s) => (
                <li key={s.id} className="space-y-2 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-muted-foreground" />
                    <Badge variant="outline" className="text-xs font-mono">{s.signal_type.replace(/_/g, " ")}</Badge>
                    <Badge variant={s.severity === "critical" ? "destructive" : s.severity === "high" ? "outline" : "secondary"} className="text-xs capitalize">{s.severity}</Badge>
                    <Badge variant={s.status === "open" ? "outline" : "secondary"} className="text-xs capitalize">{s.status}</Badge>
                    <span className="ml-auto text-xs text-muted-foreground">{formatRelativeTime(s.created_at)}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    User: <span className="font-mono">{s.user_id?.slice(0, 8) ?? "—"}…</span>
                    {s.booking_id && <> · Booking: <span className="font-mono">{s.booking_id.slice(0, 8)}…</span></>}
                  </p>
                  {s.evidence && Object.keys(s.evidence).length > 0 && (
                    <pre className="rounded-md bg-muted/30 p-2 text-xs text-muted-foreground overflow-x-auto">{JSON.stringify(s.evidence, null, 2)}</pre>
                  )}
                  {s.status === "open" && (
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => { setResolveAction("dismiss"); setResolving(s.id); }} disabled={resolving === s.id}>
                        <XCircle className="mr-1 h-3.5 w-3.5" /> Dismiss
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => { setResolveAction("confirm"); setResolving(s.id); }} disabled={resolving === s.id}>
                        <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Confirm
                      </Button>
                    </div>
                  )}
                  {resolving === s.id && resolveAction && (
                    <AlertDialog open={true} onOpenChange={() => { setResolving(null); setResolveAction(null); }}>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>{resolveAction === "dismiss" ? "Dismiss signal?" : "Confirm fraud signal?"}</AlertDialogTitle>
                          <AlertDialogDescription>
                            {resolveAction === "dismiss"
                              ? "This will mark the signal as dismissed. The action is audit-logged."
                              : "Confirming this signal may trigger account suspension. The action is audit-logged."}
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction onClick={() => resolveSignal(s.id, resolveAction)}>
                            {resolveAction === "dismiss" ? "Dismiss" : "Confirm"}
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  )}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
