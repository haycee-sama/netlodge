"use client";

import * as React from "react";
import { Share2, Copy, TrendingUp, UserPlus, CheckCircle2, Wallet, Loader2, AlertCircle } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { formatNgn, formatRelativeTime } from "@/lib/utils/format";
import { toast } from "sonner";

interface ProfileResponse {
  referralCode: string;
  referralLink: string;
  referralCodeId: string;
  stats: {
    total_referrals: number;
    qualified: number;
    pending: number;
  };
  commission: {
    gross_allocated_kobo: number;
    pending_payout_kobo: number;
    approved_payout_kobo: number;
    paid_kobo: number;
    available_kobo: number;
  };
  referrals: Array<{
    id: string;
    status: string;
    attribution_source: string;
    attributed_at: string;
    created_at: string;
    referred_user_short: string | null;
  }>;
}

export function ReferralsContent({ eyebrow }: { eyebrow: string }) {
  const [data, setData] = React.useState<ProfileResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    // Phase 6 fix: call the real /api/v1/referrer/profile endpoint
    // instead of the non-existent /api/referrals route.
    fetch("/api/v1/referrer/profile", { credentials: "include" })
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json?.error?.message ?? `HTTP ${r.status}`);
        setData(json.data);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Network error"))
      .finally(() => setLoading(false));
  }, []);

  const referralCode = data?.referralCode ?? "";
  const referralLink = data?.referralLink ?? "";

  function copy() {
    navigator.clipboard?.writeText(referralLink);
    setCopied(true);
    toast.success("Link copied");
    setTimeout(() => setCopied(false), 2000);
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <PageHeader eyebrow={eyebrow} title="Your referral programme" />
        <EmptyState
          icon={<AlertCircle className="h-5 w-5" aria-hidden />}
          title="Could not load referral stats"
          description={error}
          action={<Button variant="outline" onClick={() => window.location.reload()}>Retry</Button>}
        />
      </div>
    );
  }

  const commission = data?.commission;
  const totalEarned = commission?.gross_allocated_kobo ?? 0;
  const pendingPayout = commission?.pending_payout_kobo ?? 0;
  const paidOut = commission?.paid_kobo ?? 0;
  const available = commission?.available_kobo ?? 0;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        eyebrow={eyebrow}
        title="Your referral programme"
        description="Share your unique link. When students register and book, you earn a commission."
      />

      {/* Referral link card */}
      <Card className="border-primary/20 bg-gradient-to-br from-primary/5 via-card to-accent/10">
        <CardContent className="space-y-4 p-6">
          <div className="flex items-center gap-2">
            <Share2 className="h-5 w-5 text-primary" aria-hidden />
            <p className="font-display text-lg font-semibold">Your referral link</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input readOnly value={referralLink} className="font-mono text-sm" />
            <Button onClick={copy}>
              {copied ? <><CheckCircle2 className="mr-2 h-4 w-4" aria-hidden />Copied</> : <><Copy className="mr-2 h-4 w-4" aria-hidden />Copy</>}
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <p className="text-xs text-muted-foreground">Your code:</p>
            <Badge variant="outline" className="font-mono text-sm">{referralCode}</Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            When a student registers using your link, their account is tagged with
            your code. You earn a 10% finding fee commission when they complete their first booking at a property.
          </p>
        </CardContent>
      </Card>

      {/* Stats */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card><CardContent className="p-4">
          <div className="flex items-center gap-2 text-muted-foreground"><UserPlus className="h-4 w-4" aria-hidden /><span className="text-xs">Total referrals</span></div>
          <p className="mt-1 text-xl font-bold">{data?.stats?.total_referrals ?? 0}</p>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <div className="flex items-center gap-2 text-muted-foreground"><TrendingUp className="h-4 w-4" aria-hidden /><span className="text-xs">Qualified</span></div>
          <p className="mt-1 text-xl font-bold">{data?.stats?.qualified ?? 0}</p>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <div className="flex items-center gap-2 text-muted-foreground"><Wallet className="h-4 w-4" aria-hidden /><span className="text-xs">Total earned</span></div>
          <p className="mt-1 text-xl font-bold">{formatNgn(totalEarned)}</p>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <div className="flex items-center gap-2 text-muted-foreground"><CheckCircle2 className="h-4 w-4" aria-hidden /><span className="text-xs">Available</span></div>
          <p className="mt-1 text-xl font-bold">{formatNgn(available)}</p>
          {pendingPayout > 0 && <p className="text-xs text-muted-foreground">{formatNgn(pendingPayout)} pending payout</p>}
        </CardContent></Card>
      </div>

      {/* Commission breakdown */}
      {(totalEarned > 0 || paidOut > 0) && (
        <Card>
          <CardContent className="space-y-2 p-5 text-sm">
            <p className="font-semibold">Commission breakdown</p>
            <div className="flex justify-between"><span className="text-muted-foreground">Total earned</span><span className="font-medium">{formatNgn(totalEarned)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Pending payout</span><span>{formatNgn(pendingPayout)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Paid out</span><span>{formatNgn(paidOut)}</span></div>
            <div className="flex justify-between border-t pt-2 font-semibold"><span>Available</span><span>{formatNgn(available)}</span></div>
            <p className="pt-1 text-xs text-muted-foreground">Payouts are currently disabled. Your earned commissions will be available for withdrawal when payouts are enabled.</p>
          </CardContent>
        </Card>
      )}

      {/* Recent referrals */}
      <section>
        <h2 className="mb-3 font-display text-lg font-semibold">Recent referrals</h2>
        {!data?.referrals || data.referrals.length === 0 ? (
          <EmptyState
            icon={<UserPlus className="h-5 w-5" aria-hidden />}
            title="No referrals yet"
            description="Share your referral link with students to start earning."
          />
        ) : (
          <Card>
            <CardContent className="p-0">
              <ul className="divide-y divide-border">
                {data.referrals.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 p-4">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <p className="font-medium">User {r.referred_user_short ?? "—"}…</p>
                        <Badge
                          variant={r.status === "qualified" ? "default" : r.status === "pending" ? "secondary" : "outline"}
                          className="capitalize text-xs"
                        >
                          {r.status.replace(/_/g, " ")}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {formatRelativeTime(r.created_at)}
                        {r.attribution_source && ` · via ${r.attribution_source.replace(/_/g, " ")}`}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
      </section>

      {/* How it works */}
      <Card>
        <CardContent className="space-y-3 p-5">
          <p className="text-sm font-semibold">How referrals work</p>
          <ol className="ml-4 list-decimal space-y-1.5 text-sm text-muted-foreground">
            <li>Share your unique referral link with students.</li>
            <li>When they register via your link, their account is tagged with your code.</li>
            <li>When they complete their first booking at a property and payment is confirmed, you earn a 10% finding fee commission.</li>
            <li>Renewals and repeat bookings at the same property do not generate additional commission.</li>
            <li>Track your referrals and earnings right here.</li>
          </ol>
        </CardContent>
      </Card>
    </div>
  );
}
