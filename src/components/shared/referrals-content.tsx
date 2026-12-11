"use client";

import * as React from "react";
import { Share2, Copy, TrendingUp, MousePointerClick, UserPlus, CheckCircle2, Wallet, Loader2, AlertCircle, Banknote, History, Coins } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { PageHeader, StatCard, EmptyState } from "@/components/shared/page-components";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";
import { formatNgn, formatRelativeTime } from "@/lib/utils/format";
import { toast } from "sonner";

interface CommissionOverview {
  gross_allocated_kobo: number;
  pending_payout_kobo: number;
  approved_payout_kobo: number;
  paid_kobo: number;
  available_kobo: number;
}

interface LedgerEntry {
  id: string;
  account_code: string;
  entry_type: string;
  credit_kobo: number;
  debit_kobo: number;
  currency: string;
  description: string | null;
  created_at: string;
  effective_at: string;
  booking_id: string | null;
}

interface PayoutRequest {
  id: string;
  amount_kobo: number;
  currency: string;
  status: string;
  party_type: string;
  notes: string | null;
  created_at: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
  rejection_reason: string | null;
}

interface ReferralRow {
  id: string;
  status: string;
  signed_up_at: string;
  referred_user_id: string;
}

interface ProfileResponse {
  referralCode: string;
  referralLink: string;
  stats: { total_referrals: number; qualified: number; pending: number };
  commission: CommissionOverview;
  referrals: Array<{
    id: string;
    status: string;
    attribution_source?: string;
    attributed_at?: string | null;
    created_at: string;
    referred_user_short: string | null;
  }>;
}

export function ReferralsContent({ eyebrow }: { eyebrow: string }) {
  const [profile, setProfile] = React.useState<ProfileResponse | null>(null);
  const [ledger, setLedger] = React.useState<LedgerEntry[]>([]);
  const [payouts, setPayouts] = React.useState<PayoutRequest[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [ledgerError, setLedgerError] = React.useState<string | null>(null);
  const [payoutError, setPayoutError] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [tab, setTab] = React.useState<"referrals" | "ledger" | "payouts">("referrals");
  const [reloadKey, setReloadKey] = React.useState(0);

  React.useEffect(() => {
    let active = true;
    async function read<T>(url: string): Promise<T> {
      const response = await fetch(url, { credentials: "include", headers: { Accept: "application/json" }, cache: "no-store" });
      const json = await response.json().catch(() => null) as { data?: T; error?: { message?: string } } | null;
      if (!response.ok || json?.data == null) {
        throw new Error(json?.error?.message ?? `Request failed (${response.status})`);
      }
      return json.data;
    }

    async function load() {
      setLoading(true);
      setError(null);
      setLedgerError(null);
      setPayoutError(null);
      const [profileResult, ledgerResult, payoutResult] = await Promise.allSettled([
        read<ProfileResponse>("/api/v1/referrer/profile"),
        read<LedgerEntry[]>("/api/v1/referrer/finance/ledger"),
        read<PayoutRequest[]>("/api/v1/referrer/finance/payouts"),
      ]);
      if (!active) return;

      if (profileResult.status === "fulfilled") {
        setProfile(profileResult.value);
      } else {
        setProfile(null);
        setError(profileResult.reason instanceof Error ? profileResult.reason.message : "Could not load referral profile");
      }

      if (ledgerResult.status === "fulfilled" && Array.isArray(ledgerResult.value)) {
        setLedger(ledgerResult.value);
      } else {
        setLedger([]);
        setLedgerError(ledgerResult.status === "rejected"
          ? (ledgerResult.reason instanceof Error ? ledgerResult.reason.message : "Commission history is temporarily unavailable")
          : "Commission history returned an unexpected response");
      }

      if (payoutResult.status === "fulfilled" && Array.isArray(payoutResult.value)) {
        setPayouts(payoutResult.value);
      } else {
        setPayouts([]);
        setPayoutError(payoutResult.status === "rejected"
          ? (payoutResult.reason instanceof Error ? payoutResult.reason.message : "Payout history is temporarily unavailable")
          : "Payout history returned an unexpected response");
      }
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [reloadKey]);

  const referralCode = profile?.referralCode ?? "";
  const referralLink = profile?.referralLink ?? "";

  async function copy() {
    if (!referralLink) {
      toast.error("Your referral link is not available yet");
      return;
    }
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable");
      await navigator.clipboard.writeText(referralLink);
      setCopied(true);
      toast.success("Referral link copied");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy the link", { description: "Select and copy the referral link manually." });
    }
  }

  if (loading) return <WorkspaceLoadingScreen fullPage={false} message="Loading referral details" />;

  if (error) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <PageHeader eyebrow={eyebrow} title="Your referral programme" />
        <EmptyState
          icon={<AlertCircle className="h-5 w-5" />}
          title="Could not load referral stats"
          description={error}
          action={<Button variant="outline" onClick={() => setReloadKey(value => value + 1)}>Retry</Button>}
        />
      </div>
    );
  }

  const safeAmount = (value: unknown) => {
    const amount = Number(value);
    return Number.isFinite(amount) && amount >= 0 ? amount : 0;
  };
  const commission = {
    gross_allocated_kobo: safeAmount(profile?.commission?.gross_allocated_kobo),
    pending_payout_kobo: safeAmount(profile?.commission?.pending_payout_kobo),
    approved_payout_kobo: safeAmount(profile?.commission?.approved_payout_kobo),
    paid_kobo: safeAmount(profile?.commission?.paid_kobo),
    available_kobo: safeAmount(profile?.commission?.available_kobo),
  };

  const stats = profile?.stats ?? { total_referrals: 0, qualified: 0, pending: 0 };
  const qualifiedCount = safeAmount(stats.qualified);

  const referralRows: ReferralRow[] = (Array.isArray(profile?.referrals) ? profile.referrals : []).map((r) => ({
    id: r.id,
    status: r.status,
    signed_up_at: r.created_at,
    referred_user_id: r.referred_user_short ?? "—",
  }));

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        eyebrow={eyebrow}
        title="Your referral programme"
        description="Share your unique link. When students register and book, you earn a commission on their first qualifying booking."
      />

      {/* Referral link card */}
      <Card className="border-primary/20 bg-gradient-to-br from-primary/5 via-card to-accent/10">
        <CardContent className="space-y-4 p-6">
          <div className="flex items-center gap-2">
            <Share2 className="h-5 w-5 text-primary" aria-hidden />
            <p className="font-display text-lg font-semibold">Your referral link</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input readOnly value={referralLink} placeholder="Your link is being prepared" className="font-mono text-sm" />
            <Button onClick={() => void copy()} disabled={!referralLink}>
              {copied ? <><CheckCircle2 className="mr-2 h-4 w-4" aria-hidden />Copied</> : <><Copy className="mr-2 h-4 w-4" aria-hidden />Copy</>}
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <p className="text-xs text-muted-foreground">Your code:</p>
            <Badge variant="outline" className="font-mono text-sm">{referralCode || "Not available"}</Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            When a student registers using your link, their account is tagged with
            your code. You earn the finding fee (10% of rent) when they complete their first-ever
            qualifying booking.
          </p>
        </CardContent>
      </Card>

      {/* Stats overview */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Signups" value={safeAmount(stats.total_referrals)} icon={<UserPlus className="h-4 w-4" />} hint={`${safeAmount(stats.pending)} pending`} />
        <StatCard label="Qualified" value={qualifiedCount} icon={<TrendingUp className="h-4 w-4" />} hint="Qualified referrals" />
        <StatCard label="Gross earned" value={formatNgn(commission.gross_allocated_kobo)} icon={<Coins className="h-4 w-4" />} hint={`${formatNgn(commission.paid_kobo)} paid out`} />
        <StatCard label="Available" value={formatNgn(commission.available_kobo)} icon={<Wallet className="h-4 w-4" />} hint={`${formatNgn(commission.pending_payout_kobo)} pending`} />
      </div>

      {/* Commission breakdown card */}
      <Card>
        <CardContent className="space-y-4 p-5">
          <div className="flex items-center gap-2">
            <Banknote className="h-4 w-4 text-primary" aria-hidden />
            <p className="text-sm font-semibold">Commission breakdown</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <CommissionLine label="Gross allocated" value={commission.gross_allocated_kobo} />
            <CommissionLine label="Pending payout" value={commission.pending_payout_kobo} />
            <CommissionLine label="Approved payout" value={commission.approved_payout_kobo} />
            <CommissionLine label="Paid out" value={commission.paid_kobo} />
          </div>
          <p className="text-xs text-muted-foreground">
            The referral reward is the booking&apos;s finding fee (10% of rent), allocated only for the referred student&apos;s first-ever qualifying booking
            basis, attributed to you when a referred student completes their first
            while the referral remains eligible. Same-property repeats have no finding fee, and later bookings at other properties do not earn another referral reward.
          </p>
        </CardContent>
      </Card>

      {/* Tabs: Referrals / Commission history / Payout history */}
      <div className="flex flex-wrap gap-2">
        <TabButton active={tab === "referrals"} onClick={() => setTab("referrals")}>
          Recent referrals ({referralRows.length})
        </TabButton>
        <TabButton active={tab === "ledger"} onClick={() => setTab("ledger")}>
          <History className="mr-1.5 h-3.5 w-3.5" aria-hidden />
          Commission history ({ledger.length})
        </TabButton>
        <TabButton active={tab === "payouts"} onClick={() => setTab("payouts")}>
          <Banknote className="mr-1.5 h-3.5 w-3.5" aria-hidden />
          Payout history ({payouts.length})
        </TabButton>
      </div>

      {tab === "referrals" && (
        <section>
          {!referralRows || referralRows.length === 0 ? (
            <EmptyState
              icon={<UserPlus className="h-5 w-5" />}
              title="No referrals yet"
              description="Share your referral link with students to start earning."
            />
          ) : (
            <Card>
              <CardContent className="p-0">
                <ul className="divide-y divide-border">
                  {referralRows.map((r) => (
                      <li key={r.id} className="flex items-center justify-between gap-3 p-4">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2">
                            <p className="font-medium">{r.referred_user_id.slice(0, 8)}…</p>
                            <Badge
                              variant={r.status === "qualified" ? "default" : r.status === "pending" ? "secondary" : "outline"}
                              className="capitalize text-xs"
                            >
                              {(r.status || "status unavailable").replace(/_/g, " ")}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            Signed up {r.signed_up_at ? formatRelativeTime(r.signed_up_at) : "Date unavailable"}
                          </p>
                        </div>
                      </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </section>
      )}

      {tab === "ledger" && (
        <section>
          {ledgerError ? (
            <EmptyState icon={<AlertCircle className="h-5 w-5" />} title="Commission history unavailable" description={ledgerError} action={<Button variant="outline" onClick={() => setReloadKey(value => value + 1)}>Retry</Button>} />
          ) : ledger.length === 0 ? (
            <EmptyState
              icon={<History className="h-5 w-5" />}
              title="No commission entries yet"
              description="Commission ledger entries appear here once a referred student completes a qualifying booking."
            />
          ) : (
            <Card>
              <CardContent className="p-0">
                <ul className="divide-y divide-border">
                  {ledger.map((e) => (
                    <li key={e.id} className="flex items-center justify-between gap-3 p-4">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2">
                          <Badge variant="outline" className="font-mono text-xs">{e.entry_type || "Entry"}</Badge>
                          <span className="text-xs text-muted-foreground">{e.account_code}</span>
                        </div>
                        <p className="truncate text-xs text-muted-foreground">
                          {e.description ?? "—"} · {e.created_at ? formatRelativeTime(e.created_at) : "Date unavailable"}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className={`text-sm font-medium ${e.credit_kobo > 0 ? "text-success" : "text-muted-foreground"}`}>
                          {e.credit_kobo > 0 ? "+" : ""}{formatNgn(e.credit_kobo || e.debit_kobo)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {e.credit_kobo > 0 ? "Credit" : "Debit"}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </section>
      )}

      {tab === "payouts" && (
        <section>
          {payoutError ? (
            <EmptyState icon={<AlertCircle className="h-5 w-5" />} title="Payout history unavailable" description={payoutError} action={<Button variant="outline" onClick={() => setReloadKey(value => value + 1)}>Retry</Button>} />
          ) : payouts.length === 0 ? (
            <EmptyState
              icon={<Banknote className="h-5 w-5" />}
              title="No payout requests yet"
              description="When you request a payout, it appears here with its approval status. Payouts require two-person approval before funds are transferred."
            />
          ) : (
            <Card>
              <CardContent className="p-0">
                <ul className="divide-y divide-border">
                  {payouts.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-3 p-4">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2">
                          <Badge
                            variant={p.status === "completed" || p.status === "approved" ? "default" : p.status === "rejected" || p.status === "cancelled" ? "destructive" : "secondary"}
                            className="capitalize text-xs"
                          >
                            {(p.status || "status unavailable").replace(/_/g, " ")}
                          </Badge>
                          <span className="text-xs text-muted-foreground">{p.created_at ? formatRelativeTime(p.created_at) : "Date unavailable"}</span>
                        </div>
                        {p.notes && (
                          <p className="truncate text-xs text-muted-foreground">{p.notes}</p>
                        )}
                        {p.rejection_reason && (
                          <p className="truncate text-xs text-destructive">Rejected: {p.rejection_reason}</p>
                        )}
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-medium">{formatNgn(safeAmount(p.amount_kobo))}</p>
                        <p className="text-xs text-muted-foreground">{p.currency}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </section>
      )}

      {/* How it works */}
      <Card>
        <CardContent className="space-y-3 p-5">
          <p className="text-sm font-semibold">How referrals work</p>
          <ol className="ml-4 list-decimal space-y-1.5 text-sm text-muted-foreground">
            <li>Share your unique referral link with students.</li>
            <li>When they register via your link, their account is tagged with your code.</li>
            <li>When they complete their first-ever qualifying booking and payment is confirmed, you receive the finding fee (10% of rent) if the referral remains eligible.</li>
            <li>Track your signups, commission history, and payouts right here.</li>
            <li>Payouts require two-person approval (you request, finance approves) before funds are transferred.</li>
          </ol>
        </CardContent>
      </Card>
    </div>
  );
}

function CommissionLine({ label, value }: { label: string; value: number }) {
  return (
    <div className="space-y-1 rounded-md border border-border/60 bg-muted/30 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-sm font-semibold tabular-nums">{formatNgn(value)}</p>
    </div>
  );
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`inline-flex items-center rounded-md border px-3 py-1.5 text-sm font-medium transition-colors ${
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-background text-muted-foreground hover:bg-muted/40"
      }`}
    >
      {children}
    </button>
  );
}
