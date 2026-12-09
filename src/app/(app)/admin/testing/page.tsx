"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity, ArrowRight, CheckCircle2, Circle, ClipboardCheck, ExternalLink,
  FlaskConical, LockKeyhole, RefreshCw, ShieldCheck, Building2,
  GraduationCap, Briefcase, Banknote, LifeBuoy, ClipboardList, BadgeCheck,
  ShieldAlert, ScrollText, Globe2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { WorkspaceHero } from "@/components/shared/workspace-hero";
import { useAuth } from "@/lib/auth/auth-context";
import { homeRouteForRole } from "@/lib/auth/permissions";
import type { UserRole } from "@/lib/types";

type TestItem = { id: string; title: string; detail: string };
type Suite = {
  id: string;
  title: string;
  description: string;
  icon: React.ReactNode;
  home: string;
  routes: { label: string; href: string }[];
  checks: TestItem[];
};

const suites: Suite[] = [
  {
    id: "admin",
    title: "Platform administration",
    description: "Platform controls, staff workspaces, verification, finance and operational oversight.",
    icon: <ShieldCheck className="h-5 w-5" />,
    home: "/admin",
    routes: [
      { label: "Dashboard", href: "/admin" },
      { label: "Users", href: "/admin/users" },
      { label: "Verification queue", href: "/admin/verification/queue" },
      { label: "Finance", href: "/admin/finance" },
      { label: "Operations", href: "/admin/operations" },
      { label: "Support tickets", href: "/admin/support/tickets" },
      { label: "Risk", href: "/admin/risk" },
      { label: "Audit logs", href: "/admin/audit-logs" },
    ],
    checks: [
      { id: "admin-role-nav", title: "Role-specific navigation", detail: "Sign in with each admin account and confirm it sees only its own workspace navigation." },
      { id: "admin-privilege", title: "Admin permission boundaries", detail: "Confirm finance, support, verification, operations and risk staff cannot perform another team's privileged actions." },
      { id: "admin-audit", title: "Audit trail", detail: "Verify privileged actions create attributable audit entries and the log is not editable." },
    ],
  },
  {
    id: "support",
    title: "Support workspace",
    description: "Support staff and supervisors: customer tickets, assignment, private conversations and escalations.",
    icon: <LifeBuoy className="h-5 w-5" />,
    home: "/admin/support",
    routes: [
      { label: "Support overview", href: "/admin/support" },
      { label: "Ticket queue", href: "/admin/support/tickets" },
      { label: "Escalations", href: "/admin/support/escalations" },
      { label: "Reports", href: "/admin/support/reports" },
    ],
    checks: [
      { id: "support-queue", title: "Queue and SLA visibility", detail: "Verify overdue, escalated and unassigned tickets reflect the authenticated support queue API." },
      { id: "support-private", title: "Private conversations and internal notes", detail: "Confirm internal notes and private attachments are visible only to authorized support staff." },
      { id: "support-scope", title: "Requester and staff separation", detail: "Confirm support staff can manage the staff queue while students, landlords and Agents can access only their own tickets." },
      { id: "support-boundary", title: "No financial authority", detail: "Confirm support roles cannot approve payouts, execute refunds or change financial ledger entries." },
      { id: "support-supervisor-risk", title: "Supervisor-only risk oversight", detail: "Confirm support_supervisor can access permitted risk signals while support_staff cannot inherit those supervisor permissions." },
    ],
  },
  {
    id: "finance",
    title: "Finance workspace",
    description: "Finance administration: payment integrity, reconciliation, payouts, refunds, commissions and ledger visibility.",
    icon: <Banknote className="h-5 w-5" />,
    home: "/admin/finance",
    routes: [
      { label: "Overview", href: "/admin/finance" },
      { label: "Transactions", href: "/admin/finance/transactions" },
      { label: "Payment exceptions", href: "/admin/finance/payment-exceptions" },
      { label: "Refunds", href: "/admin/finance/refunds" },
      { label: "Payouts", href: "/admin/finance/payouts" },
      { label: "Reconciliation", href: "/admin/finance/reconciliation" },
      { label: "Commissions", href: "/admin/finance/commissions" },
      { label: "Ledger", href: "/admin/finance/ledger" },
    ],
    checks: [
      { id: "finance-data", title: "Live financial data", detail: "Verify overview values come from finance APIs and missing or failed values are never presented as zero." },
      { id: "finance-reconcile", title: "Reconciliation workflow", detail: "Review exceptions and confirm source references, amounts, currency and statuses agree." },
      { id: "finance-approval", title: "Approval separation", detail: "Verify payout and refund decisions require their dedicated permissions, reauthentication where required and audit events." },
      { id: "finance-no-fabrication", title: "No fabricated money movement", detail: "Use only Paystack TEST credentials and confirm UI actions cannot mark a payment successful without provider verification." },
    ],
  },
  {
    id: "operations",
    title: "Operations workspace",
    description: "Operations administration: marketplace health, listings, inventory, bookings and operational exceptions.",
    icon: <ClipboardList className="h-5 w-5" />,
    home: "/admin/operations",
    routes: [
      { label: "Operations overview", href: "/admin/operations" },
      { label: "Properties", href: "/admin/properties" },
      { label: "Bookings", href: "/admin/bookings" },
      { label: "Review moderation", href: "/admin/reviews" },
      { label: "Reported reviews", href: "/admin/review-reports" },
    ],
    checks: [
      { id: "operations-overview", title: "Operational overview", detail: "Verify property, unit, booking and review metrics match the operations API." },
      { id: "operations-moderation", title: "Moderation boundaries", detail: "Confirm moderation actions are permission-gated, reasoned and audited." },
      { id: "operations-boundary", title: "No finance or risk override", detail: "Confirm operations users cannot approve payouts, issue refunds or resolve restricted risk cases." },
    ],
  },
  {
    id: "risk",
    title: "Risk workspace",
    description: "Risk administration: suspicious activity, case investigation, flags and security dispositions.",
    icon: <ShieldAlert className="h-5 w-5" />,
    home: "/admin/risk",
    routes: [
      { label: "Risk overview", href: "/admin/risk" },
      { label: "Risk flags", href: "/admin/risk/flags" },
      { label: "Security audit", href: "/admin/audit-logs" },
    ],
    checks: [
      { id: "risk-queue", title: "Risk queue and filters", detail: "Verify open, investigating, escalated, resolved and dismissed states are sourced from the API." },
      { id: "risk-disposition", title: "Analyst disposition", detail: "Confirm disposition requires the dedicated risk permission and preserves the original event." },
      { id: "risk-boundary", title: "Restricted access", detail: "Confirm risk staff cannot grant roles, change platform configuration or execute financial actions." },
    ],
  },
  {
    id: "verification",
    title: "Verification workspace",
    description: "Verification officers: identity and property evidence review, case decisions and audit history.",
    icon: <BadgeCheck className="h-5 w-5" />,
    home: "/admin/verification",
    routes: [
      { label: "Verification overview", href: "/admin/verification" },
      { label: "Review queue", href: "/admin/verification/queue" },
    ],
    checks: [
      { id: "verification-queue", title: "Assigned verification queue", detail: "Verify officers see only cases they are authorized to review and evidence remains private." },
      { id: "verification-decision", title: "Review lifecycle", detail: "Confirm approval and rejection follow the permitted case state and produce audit history." },
      { id: "verification-boundary", title: "No financial or platform authority", detail: "Confirm verification officers cannot approve payouts, issue refunds or administer platform roles." },
    ],
  },
  {
    id: "super-admin",
    title: "Super administrator workspace",
    description: "Platform-wide administration, role governance, operational oversight and security accountability.",
    icon: <ShieldCheck className="h-5 w-5" />,
    home: "/admin",
    routes: [
      { label: "Command centre", href: "/admin" },
      { label: "Users", href: "/admin/users" },
      { label: "Roles and permissions", href: "/admin/roles" },
      { label: "Configuration", href: "/admin/config" },
      { label: "Audit logs", href: "/admin/audit-logs" },
      { label: "System health", href: "/admin/system-health" },
    ],
    checks: [
      { id: "super-admin-governance", title: "Role and permission governance", detail: "Verify role changes use the approved permission catalogue, cannot self-escalate and are audited." },
      { id: "super-admin-oversight", title: "Cross-team oversight", detail: "Confirm platform metrics and queues are available without bypassing specialist approval workflows." },
      { id: "super-admin-root-boundary", title: "Root administrator protection", detail: "Confirm super_admin cannot change root_admin account status or exercise root-only controls." },
    ],
  },
  {
    id: "root-admin",
    title: "Root administrator workspace",
    description: "Highest-trust platform control for exceptional account recovery, security administration and emergency operations.",
    icon: <ScrollText className="h-5 w-5" />,
    home: "/admin",
    routes: [
      { label: "Platform command", href: "/admin" },
      { label: "Roles and permissions", href: "/admin/roles" },
      { label: "Security audit", href: "/admin/audit-logs" },
      { label: "System health", href: "/admin/system-health" },
      { label: "TEST centre", href: "/admin/testing" },
    ],
    checks: [
      { id: "root-admin-mfa", title: "Strong authentication", detail: "Verify root administrator sensitive actions require the configured reauthentication and MFA controls." },
      { id: "root-admin-status", title: "Protected administrator status", detail: "Confirm only root_admin can change root_admin or super_admin account status and every change is atomic and audited." },
      { id: "root-admin-audit", title: "Emergency action accountability", detail: "Confirm emergency actions are attributable, reviewable and cannot alter or erase audit history." },
    ],
  },
  {
    id: "public",
    title: "Public marketplace",
    description: "The visitor experience: discovery, property details, university information, trust content and account entry points.",
    icon: <Globe2 className="h-5 w-5" />,
    home: "/",
    routes: [
      { label: "Homepage", href: "/" },
      { label: "Search", href: "/search" },
      { label: "Properties", href: "/properties" },
      { label: "Universities", href: "/universities" },
      { label: "How it works", href: "/how-it-works" },
      { label: "Safety", href: "/safety" },
      { label: "Help", href: "/help" },
      { label: "Sign in", href: "/login" },
      { label: "Register", href: "/register" },
      { label: "Forgot password", href: "/forgot-password" },
      { label: "Reset password", href: "/reset-password" },
      { label: "Verify email", href: "/verify-email" },
    ],
    checks: [
      { id: "public-search", title: "Discovery and filtering", detail: "Search by university, neighbourhood and budget; verify query state, results and retry states." },
      { id: "public-listings", title: "Public listing integrity", detail: "Confirm only published, approved and publicly visible property information is exposed." },
      { id: "public-mobile", title: "Mobile visitor journey", detail: "Complete homepage-to-property-to-registration navigation at mobile and desktop widths." },
      { id: "public-auth", title: "Authentication and recovery", detail: "Test sign-in, registration role selection, email verification and password recovery screens without changing real account data." },
    ],
  },
  {
    id: "landlord",
    title: "Landlord workspace",
    description: "Property portfolio, bookings, assigned Agents, tenant operations and payout visibility.",
    icon: <Building2 className="h-5 w-5" />,
    home: "/landlord",
    routes: [
      { label: "Dashboard", href: "/landlord" },
      { label: "Properties", href: "/landlord/properties" },
      { label: "Bookings", href: "/landlord/bookings" },
      { label: "Agents", href: "/landlord/staff" },
      { label: "Maintenance", href: "/landlord/maintenance" },
      { label: "Inspections", href: "/landlord/inspections" },
      { label: "Complaints", href: "/landlord/complaints" },
      { label: "Team tasks", href: "/landlord/team-tasks" },
      { label: "Payouts", href: "/landlord/payouts" },
    ],
    checks: [
      { id: "landlord-property", title: "Property and unit management", detail: "Create or update a TEST property, units, availability and images; verify the changes are scoped to its owner." },
      { id: "landlord-agent-grant", title: "Delegate Agent capabilities", detail: "Grant a limited capability to an Agent for one property and confirm the grant appears in the assignment history." },
      { id: "landlord-agent-revoke", title: "Revoke Agent access", detail: "Revoke the capability and verify the Agent immediately loses the relevant access." },
      { id: "landlord-ops", title: "Tenant operations", detail: "Review maintenance, inspections, complaints and team-task timelines for the landlord's own properties." },
      { id: "landlord-finance", title: "Financial boundary", detail: "Verify the landlord can view permitted balances and payout information but cannot bypass payout controls." },
    ],
  },
  {
    id: "agent",
    title: "Agent workspace",
    description: "Delegated property operations. Access must remain limited to active assignments and granted capabilities.",
    icon: <Briefcase className="h-5 w-5" />,
    home: "/agent",
    routes: [
      { label: "Dashboard", href: "/agent" },
      { label: "Assignments", href: "/agent/assignments" },
      { label: "Properties", href: "/agent/properties" },
      { label: "Bookings", href: "/agent/bookings" },
      { label: "Maintenance", href: "/agent/maintenance" },
      { label: "Inspections", href: "/agent/inspections" },
      { label: "Complaints", href: "/agent/complaints" },
      { label: "Team tasks", href: "/agent/team-tasks" },
    ],
    checks: [
      { id: "agent-assigned-only", title: "Assigned-property isolation", detail: "Confirm an Agent sees only properties with a current active assignment and the correct delegated capability." },
      { id: "agent-cross-property", title: "Cross-property tampering", detail: "Attempt to access another property's record by changing an ID; the request must be denied or return no data." },
      { id: "agent-no-self-grant", title: "No self-grant or self-revoke", detail: "Confirm an Agent cannot grant itself capabilities, change assignment ownership or revoke its own assignment." },
      { id: "agent-revoked", title: "Revoked and expired assignments", detail: "Confirm former, revoked, expired and suspended Agent assignments lose access." },
      { id: "agent-ops", title: "Operational workflows", detail: "Exercise only the assigned maintenance, inspection, complaint, booking and team-task actions." },
      { id: "agent-no-finance", title: "No owner or finance authority", detail: "Confirm an Agent cannot approve verification, change ownership, initiate payouts, approve refunds or execute payments." },
    ],
  },
  {
    id: "student",
    title: "Student workspace",
    description: "Discovery, bookings, payments, verification, messaging and tenant support.",
    icon: <GraduationCap className="h-5 w-5" />,
    home: "/student",
    routes: [
      { label: "Dashboard", href: "/student" },
      { label: "Find accommodation", href: "/search" },
      { label: "Bookings", href: "/student/bookings" },
      { label: "Payments", href: "/student/payments" },
      { label: "Verification", href: "/student/kyc" },
      { label: "Maintenance", href: "/student/maintenance" },
      { label: "Complaints", href: "/student/complaints" },
      { label: "Messages", href: "/student/messages" },
    ],
    checks: [
      { id: "student-discovery", title: "Property discovery", detail: "Search, filter, open listing details and confirm unavailable or unpublished inventory is not exposed." },
      { id: "student-booking", title: "Booking lifecycle", detail: "Create and review a TEST booking; verify status, dates, unit availability and booking ownership." },
      { id: "student-paystack", title: "Paystack TEST checkout", detail: "Use only Paystack TEST credentials and test cards; verify webhook, booking and ledger outcomes." },
      { id: "student-maintenance", title: "Tenant maintenance and complaints", detail: "Create a request, attach allowed evidence and follow its status and response timeline." },
      { id: "student-isolation", title: "Student data isolation", detail: "Confirm one student cannot read another student's bookings, messages, payments or private evidence." },
    ],
  },
];

const baseChecks: TestItem[] = [
  { id: "auth-login", title: "Authentication and session", detail: "Sign in, refresh, open a protected route, sign out and confirm the session is invalidated." },
  { id: "responsive", title: "Responsive and accessible layout", detail: "Check desktop, tablet and mobile widths, keyboard focus, labels, contrast and menu behaviour." },
  { id: "errors", title: "Loading, empty and error states", detail: "Check slow network, empty datasets, expired sessions and API errors; the UI must explain recovery." },
  { id: "no-prod-write", title: "Environment safety", detail: "Confirm all test credentials, bookings and payment activity are in TEST; do not use live keys or production data." },
];

export default function AdminTestingPage() {
  const router = useRouter();
  const { session, isLoading, signOut } = useAuth();
  const [completed, setCompleted] = React.useState<Record<string, boolean>>({});
  const [loaded, setLoaded] = React.useState(false);
  const [preflight, setPreflight] = React.useState<"idle" | "running" | "passed" | "failed">("idle");
  const [preflightMessage, setPreflightMessage] = React.useState("");

  const allChecks = React.useMemo(
    () => [...baseChecks, ...suites.flatMap((suite) => suite.checks)],
    [],
  );
  const doneCount = allChecks.filter((item) => completed[item.id]).length;
  const progress = allChecks.length ? Math.round((doneCount / allChecks.length) * 100) : 0;

  React.useEffect(() => {
    if (isLoading) return;
    if (!session) return;
    const role = session.role as UserRole;
    if (role !== "super_admin" && role !== "root_admin") {
      router.replace(homeRouteForRole(role));
      return;
    }
    try {
      const saved = window.localStorage.getItem("netlodge-test-centre-v1");
      if (saved) setCompleted(JSON.parse(saved) as Record<string, boolean>);
    } catch {
      setCompleted({});
    }
    setLoaded(true);
  }, [isLoading, session, router]);

  React.useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem("netlodge-test-centre-v1", JSON.stringify(completed));
    } catch {
      // The checklist remains usable for this session if browser storage is blocked.
    }
  }, [completed, loaded]);

  async function switchAccount() {
    const result = await signOut();
    if (!result.success) {
      setPreflight("failed");
      setPreflightMessage(result.error ?? "Could not sign out. Your current session is still active.");
    }
  }

  async function runSafePreflight() {
    if (!session) {
      setPreflight("failed");
      setPreflightMessage("Sign in again before running the authenticated API preflight.");
      return;
    }
    setPreflight("running");
    setPreflightMessage("");
    try {
      const preflightEndpoint = session.role === "root_admin" ? "/api/v1/admin/system-health" : "/api/v1/admin/overview";
      const response = await fetch(preflightEndpoint, {
        method: "GET",
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
      if (!response.ok) {
        setPreflight("failed");
        setPreflightMessage(body?.error?.message ?? `Admin overview returned HTTP ${response.status}`);
        return;
      }
      setPreflight("passed");
      setPreflightMessage("Authenticated " + (session.role === "root_admin" ? "root system-health" : "super-admin overview") + " API responded successfully. This check used GET only and made no data changes.");
    } catch {
      setPreflight("failed");
      setPreflightMessage("Could not reach the admin API. Check the deployment, session and network connection.");
    }
  }

  function toggleCheck(id: string) {
    setCompleted((current) => ({ ...current, [id]: !current[id] }));
  }

  if (isLoading || !session || !loaded) {
    return <div className="flex min-h-64 items-center justify-center text-sm text-muted-foreground">Preparing the test centre…</div>;
  }

  return (
    <div className="mx-auto max-w-7xl space-y-8">
      <WorkspaceHero
        eyebrow="Quality assurance"
        title="NetLodge test centre"
        description="A single place to open each role workspace, run safe preflight checks and track the end-to-end scenarios still to verify."
        note="This checklist is stored in this browser only. It does not mark automated or server-side tests as passed."
        action={<><Button type="button" size="sm" variant="outline" onClick={() => void switchAccount()}>Switch account</Button><Link href="/admin" className="inline-flex h-10 items-center gap-2 rounded-lg border px-4 text-sm font-semibold shadow-sm transition hover:-translate-y-0.5">Admin dashboard <ArrowRight className="h-4 w-4" /></Link></>}
      />

      <div className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
        <Card className="border-border/70 shadow-sm">
          <CardContent className="p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold">Testing progress</p>
                <p className="mt-1 text-sm text-muted-foreground">Manual checks marked complete in this browser.</p>
              </div>
              <div className="text-right">
                <p className="font-display text-3xl font-semibold tabular-nums">{progress}%</p>
                <p className="text-xs text-muted-foreground">{doneCount} of {allChecks.length} checks</p>
              </div>
            </div>
            <Progress value={progress} className="mt-4 h-2" />
            <div className="mt-4 flex flex-wrap gap-2">
              <Badge variant="outline" className="gap-1"><LockKeyhole className="h-3 w-3" /> TEST-safe checklist</Badge>
              <Badge variant="outline" className="gap-1"><ClipboardCheck className="h-3 w-3" /> Browser-local progress</Badge>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/70 shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base"><Activity className="h-4 w-4 text-primary" /> Safe admin preflight</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">Checks whether the current signed-in admin session can reach the admin overview API. It does not create or update records.</p>
            <Button onClick={runSafePreflight} disabled={preflight === "running"} className="w-full sm:w-auto">
              {preflight === "running" ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : <Activity className="mr-2 h-4 w-4" />}
              {preflight === "running" ? "Checking…" : "Run safe preflight"}
            </Button>
            {preflight !== "idle" ? (
              <div className={`rounded-xl border p-3 text-sm ${preflight === "passed" ? "border-emerald-500/30 bg-emerald-500/5 text-emerald-800 dark:text-emerald-200" : preflight === "failed" ? "border-destructive/30 bg-destructive/5 text-destructive" : "border-border"}`} role="status">
                <div className="flex items-center gap-2 font-semibold">
                  {preflight === "passed" ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4" />}
                  {preflight === "passed" ? "Passed" : "Needs attention"}
                </div>
                <p className="mt-1">{preflightMessage}</p>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Role workspaces</p>
            <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight">Open the product as each role</h2>
          </div>
          <p className="text-xs text-muted-foreground">Use Switch account to sign in with the matching TEST account before exercising role-specific actions. Your checklist progress is kept in this browser.</p>
        </div>
        <div className="grid gap-4 xl:grid-cols-2">
          {suites.map((suite) => (
            <Card key={suite.id} className="overflow-hidden border-border/70 shadow-sm">
              <CardHeader className="border-b border-border/60 bg-muted/25 pb-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">{suite.icon}</div>
                    <div>
                      <CardTitle className="text-base">{suite.title}</CardTitle>
                      <p className="mt-1 max-w-md text-xs leading-5 text-muted-foreground">{suite.description}</p>
                    </div>
                  </div>
                  <Button asChild size="sm" variant="outline">
                    <Link href={suite.home}>Open <ExternalLink className="ml-1.5 h-3.5 w-3.5" /></Link>
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-4 p-4 sm:p-5">
                <div className="flex flex-wrap gap-2">
                  {suite.routes.map((route) => (
                    <Link key={route.href} href={route.href} className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-3 py-1.5 text-xs font-medium transition hover:border-primary/40 hover:bg-primary/5 hover:text-primary">
                      {route.label}<ArrowRight className="h-3 w-3 opacity-50" />
                    </Link>
                  ))}
                </div>
                <div className="space-y-2">
                  {suite.checks.map((item) => (
                    <button key={item.id} type="button" onClick={() => toggleCheck(item.id)} className="flex w-full items-start gap-3 rounded-lg border border-transparent p-2 text-left transition hover:border-border hover:bg-muted/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      {completed[item.id] ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />}
                      <span className="min-w-0">
                        <span className={`block text-sm font-medium ${completed[item.id] ? "text-muted-foreground line-through" : ""}`}>{item.title}</span>
                        <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{item.detail}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section className="space-y-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Shared acceptance</p>
          <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight">Before calling a workflow complete</h2>
        </div>
        <Card className="border-border/70 shadow-sm">
          <CardContent className="divide-y divide-border/60 p-2 sm:p-3">
            {baseChecks.map((item) => (
              <button key={item.id} type="button" onClick={() => toggleCheck(item.id)} className="flex w-full items-start gap-3 rounded-lg p-3 text-left transition hover:bg-muted/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {completed[item.id] ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />}
                <span><span className={`block text-sm font-medium ${completed[item.id] ? "text-muted-foreground line-through" : ""}`}>{item.title}</span><span className="mt-1 block text-xs leading-5 text-muted-foreground">{item.detail}</span></span>
              </button>
            ))}
          </CardContent>
        </Card>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/25 bg-amber-500/5 p-4 text-sm">
        <div className="flex items-start gap-3">
          <FlaskConical className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div><p className="font-semibold">Keep all functional testing in TEST</p><p className="mt-1 text-xs leading-5 text-muted-foreground">This hub only opens pages, performs one read-only preflight and tracks manual checks. Use Paystack TEST credentials and TEST Supabase data for all writes. Never use real payment credentials here.</p></div>
        </div>
        <Button variant="outline" size="sm" onClick={() => { setCompleted({}); setPreflight("idle"); setPreflightMessage(""); }}>
          Reset checklist
        </Button>
      </div>
    </div>
  );
}
