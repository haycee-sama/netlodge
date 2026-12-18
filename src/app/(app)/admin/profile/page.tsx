"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-components";
import { useAuth } from "@/lib/auth/auth-context";
import { roleLabel } from "@/lib/types";
import { initials } from "@/lib/utils/format";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { ArrowRight, Mail, ShieldCheck, UserRound } from "lucide-react";

export default function AdminProfilePage() {
  const { session } = useAuth();

  if (!session) return null;

  const displayName = [session.firstName, session.lastName].filter(Boolean).join(" ") || "Admin user";

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow="Account" title="Your profile" description="Your signed-in identity and administrative role." />
      <Card className="overflow-hidden border-border/70 shadow-sm">
        <div className="h-2 bg-gradient-to-r from-emerald-800 via-emerald-600 to-amber-400" />
        <CardContent className="flex flex-col gap-5 p-6 sm:flex-row sm:items-center">
          <Avatar className="h-20 w-20 border-2 border-border">
            <AvatarFallback className="bg-primary/10 text-xl font-semibold text-primary">{initials(session.firstName, session.lastName)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1 space-y-2">
            <div><h2 className="font-display text-2xl font-semibold tracking-tight">{displayName}</h2><p className="mt-1 text-sm text-muted-foreground">{session.email}</p></div>
            <div className="flex flex-wrap gap-2"><Badge variant="outline" className="gap-1"><ShieldCheck className="h-3 w-3" />{roleLabel(session.role)}</Badge><Badge variant="secondary">Authenticated session</Badge></div>
          </div>
        </CardContent>
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="border-border/70 shadow-sm">
          <CardHeader><CardTitle className="flex items-center gap-2 text-base"><UserRound className="h-4 w-4 text-primary" /> Account identity</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3"><span className="text-muted-foreground">First name</span><span className="font-medium">{session.firstName || "Not provided"}</span></div>
            <div className="flex items-center justify-between gap-3"><span className="text-muted-foreground">Last name</span><span className="font-medium">{session.lastName || "Not provided"}</span></div>
            <div className="flex items-center justify-between gap-3"><span className="text-muted-foreground">Role</span><span className="font-medium">{roleLabel(session.role)}</span></div>
            <div className="flex items-center justify-between gap-3"><span className="flex items-center gap-2 text-muted-foreground"><Mail className="h-3.5 w-3.5" />Email</span><span className="max-w-[60%] truncate font-medium">{session.email}</span></div>
          </CardContent>
        </Card>
        <Card className="border-border/70 shadow-sm">
          <CardHeader><CardTitle className="text-base">Account preferences</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm leading-6 text-muted-foreground">Your role and access are assigned by the platform's authorization system. This page is read-only; changing staff roles or privileges is handled through the approved administrative workflow.</p>
            <Link href="/admin/settings" className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline">Manage preferences <ArrowRight className="h-4 w-4" /></Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
