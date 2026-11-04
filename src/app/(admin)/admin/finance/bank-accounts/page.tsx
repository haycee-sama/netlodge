"use client";

import * as React from "react";
import { Building2, User, Loader2, Search, CheckCircle2, AlertCircle, ChevronLeft, ChevronRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AdminPageHeader } from "@/components/admin/admin-page-components";
import { useAuth } from "@/lib/auth/auth-context";
import { createClient } from "@/lib/supabase/client";
import { sanitizeError } from "@/lib/utils/error-sanitize";

const PAGE_SIZE = 20;

export default function FinanceBankAccountsPage() {
  const { session } = useAuth();
  const [accounts, setAccounts] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const isSupabaseAuth = session?.authenticated === true;
  const [tab, setTab] = React.useState<"landlord" | "agent">("landlord");
  const [q, setQ] = React.useState("");
  const [verifiedFilter, setVerifiedFilter] = React.useState("all");
  const [page, setPage] = React.useState(1);

  React.useEffect(() => {
    if (!isSupabaseAuth) { setLoading(false); return; }
    const supabase = createClient();
    const table = tab === "landlord" ? "landlord_bank_accounts" : "agent_bank_accounts";
    const fkColumn = tab === "landlord" ? "landlord_id" : "agent_id";
    // Use left join (not !inner) so rows without profiles still show
    // Explicitly specify the FK column to avoid ambiguity
    supabase
      .from(table)
      .select(`*, profiles!${fkColumn}(first_name, last_name, email)`)
      .order("created_at", { ascending: false })
      .limit(100)
      .then(({ data, error: dbError }) => {
        if (dbError) {
          // Fallback: try without the join
          supabase
            .from(table)
            .select("*")
            .order("created_at", { ascending: false })
            .limit(100)
            .then(({ data: fallbackData, error: fallbackError }) => {
              if (fallbackError) setError(sanitizeError(fallbackError));
              else setAccounts(fallbackData ?? []);
              setLoading(false);
            });
        } else {
          setAccounts(data ?? []);
          setLoading(false);
        }
      });
  }, [isSupabaseAuth, tab]);

  const filtered = React.useMemo(() => {
    let result = [...accounts];
    if (q) {
      const ql = q.toLowerCase();
      result = result.filter(a => `${a.account_holder_name ?? ""} ${a.bank_name ?? ""} ${a.bank_code ?? ""} ${a.profiles?.email ?? ""}`.toLowerCase().includes(ql));
    }
    if (verifiedFilter === "verified") result = result.filter(a => a.is_verified);
    if (verifiedFilter === "unverified") result = result.filter(a => !a.is_verified);
    return result;
  }, [accounts, q, verifiedFilter]);

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  React.useEffect(() => { setPage(1); }, [q, verifiedFilter, tab]);

  if (!isSupabaseAuth) return <div className="mx-auto max-w-5xl"><AdminPageHeader title="Bank accounts" /><Card><CardContent className="p-6 text-center text-sm text-muted-foreground">Sign in.</CardContent></Card></div>;
  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <AdminPageHeader
        eyebrow="Finance operations"
        title="Bank accounts"
        description="Audit all landlord and agent bank accounts on the platform. Identify unverified accounts that block payouts."
        breadcrumbs={[{ label: "Finance Admin", href: "/admin/finance" }, { label: "Bank Accounts" }]}
      />

      {/* Tab switcher */}
      <div className="flex gap-2">
        <Button variant={tab === "landlord" ? "default" : "outline"} size="sm" onClick={() => { setTab("landlord"); setAccounts([]); setLoading(true); }}>
          <Building2 className="mr-2 h-4 w-4" /> Landlord accounts
        </Button>
        <Button variant={tab === "agent" ? "default" : "outline"} size="sm" onClick={() => { setTab("agent"); setAccounts([]); setLoading(true); }}>
          <User className="mr-2 h-4 w-4" /> Agent accounts
        </Button>
      </div>

      {/* Filter bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1 max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" placeholder="Search by name, bank, or email…" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select value={verifiedFilter} onValueChange={setVerifiedFilter}>
          <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All accounts</SelectItem>
            <SelectItem value="verified">Verified only</SelectItem>
            <SelectItem value="unverified">Unverified only</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {error ? (
        <Card className="border-destructive/40 bg-destructive/5"><CardContent className="p-4 text-sm text-destructive">{error}</CardContent></Card>
      ) : paged.length === 0 ? (
        <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">No {tab} bank accounts found.</CardContent></Card>
      ) : (
        <>
          <Card><CardContent className="p-0">
            <ul className="divide-y divide-border">
              {paged.map((a) => (
                <li key={a.id} className="flex items-center justify-between p-4">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <p className="font-medium">{a.account_holder_name ?? "Unknown"}</p>
                      {a.is_verified ? (
                        <Badge variant="outline" className="text-success"><CheckCircle2 className="mr-1 h-3 w-3" /> Verified</Badge>
                      ) : (
                        <Badge variant="outline" className="text-warning"><AlertCircle className="mr-1 h-3 w-3" /> Unverified</Badge>
                      )}
                      {a.is_active && <Badge variant="outline" className="text-success">Active</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {a.account_number_masked ?? "****"} · {a.bank_name || a.bank_code} · {a.profiles?.email ?? "No email"}
                    </p>
                    {a.paystack_recipient_code && <p className="font-mono text-[10px] text-muted-foreground/60">Recipient: {a.paystack_recipient_code}</p>}
                  </div>
                </li>
              ))}
            </ul>
          </CardContent></Card>

          {totalPages > 1 && (
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filtered.length)} of {filtered.length}</p>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}><ChevronLeft className="mr-1 h-3.5 w-3.5" /> Prev</Button>
                <span className="flex items-center px-2 text-sm">{page} / {totalPages}</span>
                <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>Next <ChevronRight className="ml-1 h-3.5 w-3.5" /></Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
