"use client";
import * as React from "react";
import { Loader2, AlertCircle, Share2, Users, Copy, Check, Gift, TrendingUp, Link2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { toast } from "sonner";

interface ReferralData {
  referral_code: string | null;
  referral_code_id: string | null;
  stats: { total: number; qualified: number; pending: number; disqualified: number };
  referred_users: {
    id: string; status: string; attributed_at: string | null; created_at: string;
    name: string; email: string | null; joined_at: string | null;
  }[];
}

function fmtDate(d: string | null): string {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-NG", { year: "numeric", month: "short", day: "numeric" });
}

function statusBadge(s: string) {
  const map: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
    qualified: "default", locked: "default", pending: "outline", disqualified: "destructive",
  };
  return <Badge variant={map[s] ?? "secondary"}>{s}</Badge>;
}

export default function LandlordReferralsPage() {
  const [data, setData] = React.useState<ReferralData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [copiedLink, setCopiedLink] = React.useState(false);
  const [shareOpen, setShareOpen] = React.useState(false);

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/v1/landlord/referrals", { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as { data?: ReferralData; error?: { message?: string } } | null;
        if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
        else setData(json?.data ?? null);
      } catch { setError("Network error"); }
      setLoading(false);
    })();
  }, []);

  function copyCode() {
    if (!data?.referral_code) return;
    navigator.clipboard.writeText(data.referral_code).then(() => {
      setCopied(true);
      toast.success("Referral code copied", { description: data.referral_code });
      setTimeout(() => setCopied(false), 2000);
    });
  }

  function copyLink() {
    if (!data?.referral_code || typeof window === "undefined") return;
    const link = `${window.location.origin}/register?ref=${data.referral_code}`;
    navigator.clipboard.writeText(link).then(() => {
      setCopiedLink(true);
      toast.success("Referral link copied", { description: "Paste it anywhere to share" });
      setTimeout(() => setCopiedLink(false), 2000);
    });
  }

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader eyebrow="Referrals" title="Refer & earn" description="Earn the finding fee on a referred student's first-ever qualifying booking, if the referral remains eligible." />

      {error ? (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      ) : data ? (
        <>
          {/* Referral code card */}
          {data.referral_code ? (
            <Card className="border-primary/30 bg-primary/5">
              <CardContent className="space-y-3 p-6">
                <div className="flex items-center gap-2">
                  <Gift className="h-4 w-4 text-primary" aria-hidden />
                  <p className="text-sm font-medium">Your referral code</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="rounded-md border bg-background px-3 py-2 text-lg font-bold tracking-wider">{data.referral_code}</code>
                  <Button size="sm" variant="outline" onClick={() => setShareOpen(true)}>
                    <Share2 className="h-4 w-4" aria-hidden /> Share
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">Share this code with students. If an attributed student completes their first-ever qualifying booking, you receive the finding fee for that booking.</p>
              </CardContent>
            </Card>
          ) : null}

          {/* Stats */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatCard label="Total referred" value={String(data.stats.total)} icon={<Users className="h-4 w-4" aria-hidden />} />
            <StatCard label="Qualified" value={String(data.stats.qualified)} icon={<TrendingUp className="h-4 w-4" aria-hidden />} />
            <StatCard label="Pending" value={String(data.stats.pending)} icon={<Loader2 className="h-4 w-4" aria-hidden />} />
            <StatCard label="Disqualified" value={String(data.stats.disqualified)} icon={<AlertCircle className="h-4 w-4" aria-hidden />} />
          </div>

          {/* Referred users list */}
          {data.referred_users.length > 0 ? (
            <Card>
              <CardHeader><CardTitle className="text-lg">Referred students ({data.referred_users.length})</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {data.referred_users.map(u => (
                  <div key={u.id} className="flex items-center justify-between rounded-lg border p-3">
                    <div className="space-y-0.5">
                      <p className="text-sm font-medium">{u.name}</p>
                      {u.email && <p className="text-xs text-muted-foreground">{u.email}</p>}
                      <p className="text-xs text-muted-foreground">Joined {fmtDate(u.joined_at)}</p>
                    </div>
                    {statusBadge(u.status)}
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : (
            <EmptyState
              icon={<Share2 className="h-5 w-5" aria-hidden />}
              title="No referrals yet"
              description="Share your referral code with students. You may receive the finding fee if a referred student completes their first-ever qualifying booking and the referral remains eligible."
            />
          )}

          {/* Commission rules */}
          <Card>
            <CardHeader><CardTitle className="text-lg">How commissions work</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex justify-between border-b pb-2">
                <span className="text-muted-foreground">First-ever qualifying booking by a referred student</span>
                <span className="font-medium">Finding fee (10% of rent)</span>
              </div>
              <div className="flex justify-between border-b pb-2">
                <span className="text-muted-foreground">Repeat booking at the same property</span>
                <span className="font-medium">Finding fee waived</span>
              </div>
              <div className="flex justify-between border-b pb-2">
                <span className="text-muted-foreground">Later booking at a different property</span>
                <span className="font-medium">No referral reward</span>
              </div>
              <p className="pt-2 text-xs text-muted-foreground">The finding fee is allocated to the eligible referrer only on the student's first-ever qualifying booking. Same-property repeat bookings have no finding fee; later bookings at a different property do not earn another referral reward.</p>
            </CardContent>
          </Card>
        </>
      ) : null}

      {/* Share Dialog */}
      <Dialog open={shareOpen} onOpenChange={setShareOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Share your referral</DialogTitle>
            <DialogDescription>Copy your code or link and share it anywhere — WhatsApp, Twitter, email, or any platform you choose.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Referral code</Label>
              <div className="flex items-center gap-2">
                <code className="flex-1 rounded-md border bg-muted px-3 py-2 text-base font-bold tracking-wider">{data?.referral_code ?? ""}</code>
                <Button size="sm" variant="outline" onClick={copyCode}>
                  {copied ? <Check className="h-4 w-4 text-green-600" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                </Button>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Referral link</Label>
              <div className="flex items-center gap-2">
                <Input readOnly value={typeof window !== "undefined" && data?.referral_code ? `${window.location.origin}/register?ref=${data.referral_code}` : ""} className="text-sm" />
                <Button size="sm" variant="outline" onClick={copyLink}>
                  {copiedLink ? <Check className="h-4 w-4 text-green-600" aria-hidden /> : <Link2 className="h-4 w-4" aria-hidden />}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">Students who register through this link will be automatically attributed to you.</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShareOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function StatCard({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <Card>
      <CardContent className="p-3">
        <div className="flex items-center gap-1.5 text-muted-foreground">{icon}<span className="text-xs">{label}</span></div>
        <p className="mt-1 text-lg font-bold">{value}</p>
      </CardContent>
    </Card>
  );
}
