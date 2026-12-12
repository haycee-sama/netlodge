"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Search,
  Heart,
  CalendarCheck,
  CreditCard,
  Bell,
  LifeBuoy,
  User,
  ShieldCheck,
  Settings,
  Building2,
  Rocket,
  CalendarDays,
  Tag,
  Receipt,
  Banknote,
  Users,
  BadgeCheck,
  BarChart3,
  DoorOpen,
  ClipboardCheck,
  Briefcase,
  MessageSquare,
  MessageSquareWarning,
  ListTodo,
  Flag,
  Share2,
  LogOut,
  Menu,
  X,
  ChevronDown,
  ExternalLink,
  Home,
  Star,
  // Admin icons
  ListChecks,
  GraduationCap,
  ArrowUpCircle,
  History,
  Ticket,
  MessagesSquare,
  BookOpen,
  RotateCcw,
  Percent,
  Scale,
  AlertTriangle,
  ScrollText,
  KeyRound,
  UserCog,
  Wallet,
  MapPin,
  Sparkles,
  Megaphone,
  TrendingUp,
  ShieldAlert,
  Plug,
  Activity,
  LogIn,
  FileText,
  List,
  Wrench,
  Building,
  CalendarClock,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger, SheetTitle, SheetClose } from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Logo } from "@/components/shared/logo";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import { NotificationBell } from "@/components/shared/notification-bell";
// LanguageSwitcher removed from dashboard navbar — users change locale from /settings instead.
import { useAuth } from "@/lib/auth/auth-context";
import { useI18n } from "@/lib/i18n/context";
import {
  roleNavGroups,
  homeRouteForRole,
} from "@/lib/auth/permissions";
import type { NavFilterContext } from "@/lib/auth/permissions";
import type { UserRole } from "@/lib/types";
import {
  ADMIN_ROLES,
  roleLabel as formatRoleLabel,
} from "@/lib/types";
import { initials } from "@/lib/utils/format";

const iconMap: Record<string, React.ComponentType<{ className?: string }>> = {
  LayoutDashboard, Search, Heart, CalendarCheck, CreditCard, Bell, LifeBuoy,
  User, ShieldCheck, Settings, Building2, Rocket, CalendarDays, Tag, Receipt,
  Banknote, Users, BadgeCheck, BarChart3, DoorOpen, ClipboardCheck, Briefcase,
  MessageSquare, MessageSquareWarning, ListTodo, Flag, Share2,
  // Admin icons
  ListChecks, GraduationCap, ArrowUpCircle, History, Ticket, MessagesSquare,
  BookOpen, RotateCcw, Percent, Scale, AlertTriangle, ScrollText, KeyRound,
  UserCog, Wallet, MapPin, Sparkles, Megaphone, TrendingUp, ShieldAlert, Plug, Activity,
  LogIn, FileText, List,
  Wrench, Building, CalendarClock,
  Star,
};

interface RoleShellProps {
  role: UserRole;
  children: React.ReactNode;
}

export function RoleShell({ role, children }: RoleShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useI18n();
  const { session, isLoading, authError, retrySession, signOut } = useAuth();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);
  const [avatarUrl, setAvatarUrl] = React.useState<string | null>(null);

  React.useEffect(() => {
    setAvatarUrl(session?.avatarUrl ?? null);
  }, [session?.userId, session?.avatarUrl]);

  React.useEffect(() => {
    const handleAvatarUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ avatarUrl?: string | null }>).detail;
      if (detail && "avatarUrl" in (detail ?? {})) setAvatarUrl(detail.avatarUrl ?? null);
    };
    window.addEventListener("netlodge:avatar-updated", handleAvatarUpdate);
    return () => window.removeEventListener("netlodge:avatar-updated", handleAvatarUpdate);
  }, []);

  // Nav-filter context — currently only `landlordVerified` is populated.
  // Fetched once per landlord session via a lightweight count-only query
  // against the properties table. Other roles leave this empty.
  const [navFlags, setNavFlags] = React.useState<NavFilterContext>({});

  // Redirect to login if not signed in. Redirect to the user's own
  // dashboard if their role doesn't match this shell's role (e.g., a
  // student visiting /admin should be sent to /student). Admin roles
  // can preview each other's sections (e.g., super_admin visiting
  // /admin/finance) since they share the /admin prefix.
  React.useEffect(() => {
    if (isLoading || authError) return;
    if (!session) {
      router.replace(`/login?redirect=${pathname}`);
      return;
    }
    // Check if the user's role matches this shell. For admin roles,
    // allow cross-previewing within /admin. For marketplace roles,
    // redirect to the user's own dashboard.
    const isAdminShell = ADMIN_ROLES.includes(role as UserRole);
    const isUserAdmin = ADMIN_ROLES.includes(session.role as UserRole);

    if (isAdminShell && isUserAdmin) {
      // Admins can preview other admin sections — server-side RLS enforces actual data access.
      return;
    }

    if (session.role !== role) {
      // User is in the wrong shell — redirect to their own dashboard.
      const userHome = homeRouteForRole(session.role);
      router.replace(userHome);
    }
  }, [isLoading, authError, session, role, router, pathname]);

  // Landlord-only: fetch whether the landlord's own verification_status is
  // 'approved', so the role-shell can hide the "Get started" onboarding nav
  // item via `NavItem.hideWhen`. This is a head/count query against
  // landlord_profiles — no rows transferred — and runs once per session.
  // Failures default to `landlordVerified: false` so the "Get started" item
  // stays visible (safe fallback: better to show an unneeded checklist than
  // to hide a needed one).
  React.useEffect(() => {
    if (isLoading || !session) return;
    if (session.role !== "landlord") return;
    let cancelled = false;
    (async () => {
      try {
        const { createClient } = await import("@/lib/supabase/client");
        const supabase = createClient();
        const { count, error } = await supabase
          .from("landlord_profiles")
          .select("id", { count: "exact", head: true })
          .eq("user_id", session.userId)
          .eq("verification_status", "approved");
        if (cancelled) return;
        if (error) {
          setNavFlags((prev) => ({ ...prev, landlordVerified: false }));
          return;
        }
        setNavFlags((prev) => ({ ...prev, landlordVerified: (count ?? 0) > 0 }));
      } catch {
        if (!cancelled) {
          setNavFlags((prev) => ({ ...prev, landlordVerified: false }));
        }
      }
    })();
    return () => { cancelled = true; };
  }, [isLoading, session]);

  if (isLoading) return <WorkspaceLoadingScreen message="Preparing your workspace" />;

  if (authError) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-5 py-12">
        <section className="w-full max-w-md space-y-4 rounded-2xl border bg-card p-6 text-center shadow-sm" role="alert">
          <AlertTriangle className="mx-auto h-8 w-8 text-destructive" aria-hidden />
          <h1 className="text-lg font-semibold">We couldn’t verify your session</h1>
          <p className="text-sm text-muted-foreground">{authError}</p>
          <Button onClick={retrySession} className="w-full">Try again</Button>
        </section>
      </main>
    );
  }

  if (!session) {
    return null; // redirect in effect
  }

  // Route namespace controls access; the authenticated role controls navigation.
  // This prevents every /admin/* route from rendering the super-admin menu.
  const activeRole = session.role;

  // Show a loading state while redirecting mismatched users.
  const isAdminShell = ADMIN_ROLES.includes(role as UserRole);
  const isUserAdmin = ADMIN_ROLES.includes(session.role as UserRole);
  const roleMismatch = (isAdminShell && isUserAdmin) ? false : session.role !== role;
  if (roleMismatch) {
    return <WorkspaceLoadingScreen message="Taking you to your workspace" />;
  }

  const groups = roleNavGroups(activeRole);
  const roleLabel = formatRoleLabel(activeRole);

  // All administrative subroles use the same personal account surfaces.
  // Those pages are session-scoped: profile/preferences read the signed-in
  // identity, and notifications are filtered by auth.uid() under RLS. Keeping
  // these destinations shared avoids links to role-specific pages that do
  // not exist and does not grant platform configuration privileges.
  const notificationsHref = ADMIN_ROLES.includes(activeRole)
    ? "/admin/notifications"
    : `/${activeRole}/notifications`;

  const profileHref = ADMIN_ROLES.includes(activeRole)
    ? "/admin/profile"
    : `/${activeRole}/profile`;

  const settingsHref = ADMIN_ROLES.includes(activeRole)
    ? "/admin/settings"
    : `/${activeRole}/settings`;

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      const result = await signOut();
      if (!result.success) {
        // Sign-out failed — do not redirect. The user is still authenticated
        // server-side; redirecting would give a false sense of having signed
        // out while the session cookie persists.
        const { toast } = await import("sonner");
        toast.error(t("shell.couldNotSignOut"), {
          description: result.error ?? t("shell.couldNotSignOutDesc"),
        });
        return;
      }
      // Success — session is now null. The useEffect below will fire
      // and redirect to /login via router.replace(). We do NOT call
      // router.push() or router.refresh() here because:
      // 1. router.push("/") conflicts with the useEffect's router.replace()
      //    causing "This page couldn't load" errors on client-side transitions.
      // 2. router.refresh() can race with the useEffect's navigation.
      // The useEffect handles the redirect cleanly.
    } finally {
      setSigningOut(false);
    }
  }

  // Active-link check: a nav item is active if its href exactly matches the
  // pathname, OR the pathname starts with the href AND the href is not the
  // role's home route (so the home route only highlights on its own page).
  // FIX: When a child page is active, do NOT mark the parent as active.
  // Only mark a parent active if pathname === href (exact match).
  // This prevents "double focus" when e.g. Security Center > Login Events
  // both appear highlighted at the same time.
  const homeHref = homeRouteForRole(activeRole);
  function isActive(href: string): boolean {
    if (pathname === href) return true;
    if (href === homeHref) return false; // home only highlights on exact match
    // For parent routes (those that have children in the nav), only use
    // exact match — don't highlight on child pages.
    // We detect parent routes by checking if any other nav item's href
    // starts with this href + "/".
    const isParent = groups.some(g => g.items.some(i =>
      i.href !== href && i.href.startsWith(href + "/")
    ));
    if (isParent) return false; // parent only active on exact match
    return !!pathname?.startsWith(href + "/");
  }

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex h-20 items-center border-b border-sidebar-border/70 bg-gradient-to-r from-sidebar to-sidebar/80 px-6">
        <Link href="/" className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Logo />
          <span className="mt-1 block text-[9px] font-semibold uppercase tracking-[0.2em] text-sidebar-foreground/45">Property operations</span>
        </Link>
      </div>
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-5" aria-label={t("shell.mainNav")}>
        {groups.map((group, gi) => (
          <div key={gi} className="space-y-0.5">
            {group.label && (
              <p className="px-3 pb-2 pt-2 text-[10px] font-bold uppercase tracking-[0.16em] text-sidebar-foreground/40">
                {group.tKey ? t(group.tKey) : group.label}
              </p>
            )}
            {group.items
              .filter((item) => !item.hideWhen || !item.hideWhen(navFlags))
              .map((item) => {
                const Icon = iconMap[item.icon] ?? LayoutDashboard;
                const active = isActive(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      "group flex min-h-11 items-center gap-3 rounded-xl border border-transparent px-3 py-2.5 text-[13px] font-semibold transition-all duration-200",
                      active
                        ? "border-sidebar-primary/15 bg-sidebar-primary text-sidebar-primary-foreground shadow-[0_8px_20px_-14px_rgba(0,0,0,.55)]"
                        : "text-sidebar-foreground/75 hover:bg-sidebar-accent/80 hover:text-sidebar-accent-foreground",
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden />
                    <span className="flex-1">{item.tKey ? t(item.tKey) : item.label}</span>
                    {item.badge && <Badge variant="secondary" className="h-5 text-xs">{item.badge}</Badge>}
                  </Link>
                );
              })}
          </div>
        ))}
      </nav>
      <div className="border-t border-sidebar-border/80 p-4">
        <Link
          href="/"
          className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
        >
          <Home className="h-4 w-4" aria-hidden />
          {t("shell.viewSite")}
        </Link>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 border-r border-sidebar-border/80 bg-sidebar shadow-[8px_0_30px_-28px_rgba(0,0,0,0.3)] lg:block">
        {sidebar}
      </aside>

      {/* Mobile sidebar */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-72 p-0">
          <SheetTitle className="sr-only">{t("shell.mainNav")}</SheetTitle>
          {sidebar}
        </SheetContent>
      </Sheet>

      {/* Main column */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        <header className="sticky top-0 z-30 flex h-[4.5rem] items-center gap-3 overflow-x-hidden border-b border-border/70 bg-background/95 px-4 shadow-[0_8px_28px_-26px_rgba(8,38,31,.5)] backdrop-blur-xl sm:px-6">
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden shrink-0" aria-label={t("shell.openMenu")}>
                <Menu className="h-5 w-5" aria-hidden />
              </Button>
            </SheetTrigger>
          </Sheet>
          <div className="flex min-w-0 items-center gap-2 text-sm">
            <Badge
              variant="outline"
              className={cn(
                "gap-1.5 shrink-0",
                ADMIN_ROLES.includes(activeRole) && "border-primary/40 bg-primary/5 text-primary",
              )}
            >
              {ADMIN_ROLES.includes(activeRole) && <ShieldCheck className="h-3 w-3" aria-hidden />}
              <span className="hidden sm:inline">{roleLabel} workspace</span>
              <span className="sm:hidden">{roleLabel}</span>
            </Badge>
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
              <Link href="/">
                <Home className="mr-2 h-4 w-4" aria-hidden />
                {t("shell.viewSite")}
              </Link>
            </Button>
            <ThemeToggle compact />
            {/* Language switcher removed from dashboard navbar per user request.
                Users can change their locale from /settings → Language preference. */}
            <NotificationBell notificationsHref={notificationsHref} />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="gap-2 pl-1.5" aria-label={"Account menu for " + session.firstName + " " + session.lastName}>
                  <Avatar className="h-7 w-7">
                    {avatarUrl ? <AvatarImage key={avatarUrl} src={avatarUrl} alt={session.firstName + " " + session.lastName} /> : null}
                    <AvatarFallback className="bg-primary/10 text-primary text-xs font-semibold">
                      {initials(session.firstName, session.lastName)}
                    </AvatarFallback>
                  </Avatar>
                  <span className="hidden text-sm font-medium sm:inline">
                    {session.firstName}
                  </span>
                  <ChevronDown className="h-3 w-3 opacity-70" aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="space-y-0.5">
                  <div className="text-sm font-medium">{session.firstName} {session.lastName}</div>
                  <div className="truncate text-xs text-muted-foreground">{session.email}</div>
                  <div className="pt-1">
                    <Badge variant="outline" className="text-[10px]">{roleLabel}</Badge>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href={profileHref}>
                    <User className="mr-2 h-4 w-4" aria-hidden />
                    {t("shell.profile")}
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href={settingsHref}>
                    <Settings className="mr-2 h-4 w-4" aria-hidden />
                    {t("shell.settings")}
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleSignOut} disabled={signingOut} className="text-destructive focus:text-destructive">
                  <LogOut className="mr-2 h-4 w-4" aria-hidden />
                  {signingOut ? t("shell.signingOut") : t("shell.signOut")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main id="main" className="min-w-0 flex-1 overflow-x-hidden bg-[radial-gradient(ellipse_at_top_right,var(--muted),transparent_42%)] px-4 py-7 sm:px-6 sm:py-8 lg:px-9">
          {children}
        </main>
      </div>
    </div>
  );
}
