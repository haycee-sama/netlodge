/**
 * Permission model.
 *
 * The frontend uses these helpers to decide which UI affordances to *show*.
 * The backend MUST enforce the same rules independently — the frontend never
 * grants privileges.
 *
 * Role taxonomy:
 *  - Marketplace roles: student, landlord, agent
 *  - Administrative roles: verification_officer, support_staff, finance_admin,
 *    super_admin
 *
 * Each administrative role is deny-by-default for everything outside its
 * whitelist. High-risk actions (issuing refunds, approving payouts, changing
 * another admin's permissions) additionally require server-side reauth and
 * audit logging — those guards live in the production adapter, not here.
 */

import type { AgentDelegatedPermission, UserRole } from "@/lib/types";
import type { TranslationKey } from "@/lib/i18n/dictionaries";

export type Action =
  // Marketplace — properties & inventory
  | "property:create"
  | "property:edit_own"
  | "property:edit_assigned"
  | "property:delete"
  | "property:view_all"
  | "room:create"
  | "room:bulk_edit"
  | "room:price_override"
  | "floor:manage"
  // Marketplace — bookings
  | "booking:view_own"
  | "booking:view_assigned"
  | "booking:view_all"
  | "booking:cancel"
  | "availability:manage"
  // Verification (marketplace side)
  | "verification:submit"
  // Verification (officer side)
  | "verification:review"
  | "verification:approve"
  | "verification:reject"
  | "verification:assign"
  | "verification:escalate"
  | "verification:record_inspection"
  | "verification:view_history"
  | "verification:request_documents"
  // Operations administration
  | "operations:properties:view_all"
  | "operations:properties:moderate"
  | "operations:properties:suspend"
  | "operations:units:read_all"
  | "operations:users:read_basic"
  | "operations:users:flag"
  | "operations:users:suspend"
  | "operations:bookings:read_all"
  | "operations:bookings:investigate"
  | "operations:reports:read"
  | "operations:analytics:read"
  | "operations:support:escalate"
  // Risk administration
  | "risk:users:flag"
  | "risk:users:read_flagged"
  | "risk:users:restrict"
  | "risk:bookings:investigate"
  | "risk:payments:investigate"
  | "risk:referrals:investigate"
  | "risk:properties:investigate"
  | "risk:bank_changes:review"
  | "risk:cases:manage"
  | "risk:reports:read"
  | "risk:flags:read"
  | "risk:flags:investigate"
  | "risk:flags:resolve"
  | "security:read"
  | "compliance:read"
  | "compliance:manage"
  // Support
  | "support:view_own"
  | "support:view_all"
  | "support:assign"
  | "support:reply_as_staff"
  | "support:escalate"
  | "support:manage_kb"
  // Finance
  | "payout:configure_account"
  | "payout:view"
  | "payout:view_all"
  | "payout:approve"
  | "payout:reject"
  | "payout:reverse"
  | "finance:view_own"
  | "finance:view_assigned"
  | "finance:view_all"
  | "finance:refund:approve"
  | "finance:refund:reject"
  | "finance:reconcile"
  | "finance:view_audit"
  // Super admin
  | "admin:manage_users"
  | "admin:manage_roles"
  | "admin:manage_staff"
  | "admin:manage_settings"
  | "admin:view_audit"
  | "admin:manage_integrations"
  | "admin:view_reports"
  | "admin:manage_universities"
  | "admin:manage_facilities"
  | "admin:manage_commissions"
  | "admin:manage_notifications"
  // Marketplace — staff
  | "staff:manage"
  | "enquiry:manage"
  | "referral:view"
  | "inspection:record";

/* ------------------------------------------------------------------ Marketplace */

const LANDLORD_ACTIONS: Action[] = [
  "property:create",
  "property:edit_own",
  "property:delete",
  "room:create",
  "room:bulk_edit",
  "room:price_override",
  "floor:manage",
  "booking:view_own",
  "booking:cancel",
  "availability:manage",
  "verification:submit",
  "payout:configure_account",
  "payout:view",
  "finance:view_own",
  "support:view_own",
  "staff:manage",
];

const AGENT_ACTIONS: Action[] = [
  "verification:submit",
  "booking:view_assigned",
  "enquiry:manage",
  "referral:view",
  "support:view_own",
];

const STUDENT_ACTIONS: Action[] = ["booking:view_own", "support:view_own", "verification:submit"];

/* ------------------------------------------------------------------ Verification Officer */

const VERIFICATION_OFFICER_ACTIONS: Action[] = [
  "verification:review",
  "verification:assign",
  "verification:reject",
  "verification:view_history",
  "verification:request_documents",
];

/* ------------------------------------------------------------------ Support Staff */

const SUPPORT_STAFF_ACTIONS: Action[] = [
  "support:view_all",
  "support:assign",
  "support:reply_as_staff",
  "support:escalate",
];

const SUPPORT_SUPERVISOR_ACTIONS: Action[] = [
  ...SUPPORT_STAFF_ACTIONS,
  "risk:flags:read",
  "risk:flags:investigate",
  "risk:flags:resolve",
  "security:read",
];

const OPERATIONS_ADMIN_ACTIONS: Action[] = [
  "operations:properties:view_all",
  "operations:properties:moderate",
  "operations:properties:suspend",
  "operations:units:read_all",
  "operations:users:read_basic",
  "operations:users:flag",
  "operations:users:suspend",
  "operations:bookings:read_all",
  "operations:bookings:investigate",
  "operations:reports:read",
  "operations:analytics:read",
  "operations:support:escalate",
  "security:read",
  "compliance:read",
  "compliance:manage",
];

const RISK_ADMIN_ACTIONS: Action[] = [
  "risk:users:flag",
  "risk:users:read_flagged",
  "risk:users:restrict",
  "risk:bookings:investigate",
  "risk:payments:investigate",
  "risk:referrals:investigate",
  "risk:properties:investigate",
  "risk:bank_changes:review",
  "risk:cases:manage",
  "risk:reports:read",
  "risk:flags:read",
  "risk:flags:investigate",
  "risk:flags:resolve",
  "security:read",
  "compliance:read",
];

/* ------------------------------------------------------------------ Finance Administrator */

const FINANCE_ADMIN_ACTIONS: Action[] = [
  "finance:view_all",
  "payout:view_all",
  "payout:approve",
  "payout:reject",
  "payout:reverse",
  "finance:refund:approve",
  "finance:refund:reject",
  "finance:reconcile",
  "finance:view_audit",
  "booking:view_all",
  "property:view_all",
];

/* ------------------------------------------------------------------ Super Administrator */

/**
 * Super admins have the broadest access, but they still do NOT get every
 * action — for example, they cannot fabricate payments or delete audit logs.
 * Those operations are simply not exposed as Actions at all.
 */
const SUPER_ADMIN_ACTIONS: Action[] = [
  // Inherit the finance admin's read access
  "finance:view_all",
  "payout:view_all",
  "finance:view_audit",
  "booking:view_all",
  "property:view_all",
  // Inherit verification oversight; final approval is reserved for
  // super_admin/root_admin, never the verification_officer role.
  "verification:review",
  "verification:assign",
  "verification:approve",
  "verification:view_history",
  "verification:escalate",
  // Inherit support oversight
  "support:view_all",
  // User & role management
  "admin:manage_users",
  "admin:manage_roles",
  "admin:manage_staff",
  "admin:manage_settings",
  "admin:view_audit",
  "admin:manage_integrations",
  "admin:view_reports",
  "admin:manage_universities",
  "admin:manage_facilities",
  "admin:manage_commissions",
  "admin:manage_notifications",
  ...OPERATIONS_ADMIN_ACTIONS,
  ...RISK_ADMIN_ACTIONS,
  ...SUPPORT_SUPERVISOR_ACTIONS,
  ...VERIFICATION_OFFICER_ACTIONS,
  ...FINANCE_ADMIN_ACTIONS,
];

const ROLE_ACTIONS: Record<UserRole, Action[]> = {
  student: STUDENT_ACTIONS,
  landlord: LANDLORD_ACTIONS,
  agent: AGENT_ACTIONS,
  verification_officer: VERIFICATION_OFFICER_ACTIONS,
  support_staff: SUPPORT_STAFF_ACTIONS,
  finance_admin: FINANCE_ADMIN_ACTIONS,
  operations_admin: OPERATIONS_ADMIN_ACTIONS,
  support_supervisor: SUPPORT_SUPERVISOR_ACTIONS,
  risk_admin: RISK_ADMIN_ACTIONS,
  root_admin: SUPER_ADMIN_ACTIONS,
  super_admin: SUPER_ADMIN_ACTIONS,
};

/**
 * Returns true if `role` is permitted to perform `action`.
 *
 * This is a UI affordance check only. The backend MUST enforce the same rules
 * independently (via Supabase RLS policies + server-action guards).
 */
export function can(role: UserRole | undefined, action: Action): boolean {
  if (!role) return false;
  const allowed = ROLE_ACTIONS[role];
  return allowed ? allowed.includes(action) : false;
}

/* ------------------------------------------------------------------ Routes */

/** Home route for a given role, used after sign-in.
 *
 *  Phase 1 fix: added routes for root_admin, risk_admin, operations_admin,
 *  and support_supervisor — previously fell through to `default: "/student"`,
 *  which sent these admins to the student dashboard. */
export function homeRouteForRole(role: UserRole): string {
  switch (role) {
    case "landlord":
      return "/landlord";
    case "agent":
      return "/agent";
    case "verification_officer":
      return "/admin/verification";
    case "support_staff":
    case "support_supervisor":
      return "/admin/support";
    case "finance_admin":
      return "/admin/finance";
    case "operations_admin":
      return "/admin/operations";
    case "risk_admin":
      return "/admin/risk";
    case "super_admin":
    case "root_admin":
      return "/admin";
    case "student":
    default:
      return "/student";
  }
}

/* ------------------------------------------------------------------ Navigation */

/**
 * Optional nav-filter context. Built by the role-shell at runtime from
 * session-derived state (e.g. whether the landlord has any approved
 * property). Predicates in `NavItem.hideWhen` receive this object.
 *
 * All fields are optional so non-landlord roles can call `hideWhen`
 * predicates without supplying fields they don't use.
 */
export interface NavFilterContext {
  /**
   * True when the landlord has at least one property whose
   * `verification_status === 'approved'`. Used to hide the "Get started"
   * onboarding nav item once the landlord has successfully completed
   * verification at least once. Note: this does NOT suppress the
   * per-property verification step inside the new-property wizard —
   * that flow runs independently of nav visibility.
   */
  landlordVerified?: boolean;
}

/** Sidebar navigation items per role — see shared/role-shell.tsx for usage. */
export interface NavItem {
  href: string;
  label: string;
  icon: string;
  badge?: string;
  tKey?: TranslationKey;
  /**
   * Optional predicate. When provided and returns true, the role-shell
   * skips rendering this nav item. Evaluated against a `NavFilterContext`
   * built from the live session + a lightweight Supabase count query.
   */
  hideWhen?: (ctx: NavFilterContext) => boolean;
}

/** Optional nav-group label, used to render collapsible groups in the sidebar. */
export interface NavGroup {
  label?: string;
  items: NavItem[];
  tKey?: TranslationKey;
}

export function roleNavItems(role: UserRole): NavItem[] {
  return roleNavGroups(role).flatMap((g) => g.items);
}

/** Grouped nav items — admin roles use groups; marketplace roles do not. */
export function roleNavGroups(role: UserRole): NavGroup[] {
  switch (role) {
    case "student":
      return [
        { label: "Workspace", items: [
          { href: "/student", label: "Dashboard", icon: "LayoutDashboard", tKey: "nav.student.dashboard" },
        ]},
        { label: "Accommodation", items: [
          // Find accommodation uses the public search page, which adapts to signed-in students.
          { href: "/search", label: "Find accommodation", icon: "Search", tKey: "nav.student.findAccommodation" },
          { href: "/student/favourites", label: "Saved", icon: "Heart", tKey: "nav.student.saved" },
          { href: "/student/bookings", label: "Bookings", icon: "CalendarCheck", tKey: "nav.student.bookings" },
          { href: "/student/maintenance", label: "Maintenance", icon: "Wrench", tKey: "nav.student.maintenance" },
          { href: "/student/complaints", label: "Complaints", icon: "MessageSquareWarning" },
        ]},
        { label: "Finance", items: [
          { href: "/student/payments", label: "Payments", icon: "CreditCard", tKey: "nav.student.payments" },
          { href: "/student/refunds", label: "Refunds", icon: "RotateCcw", tKey: "nav.student.refunds" },
          { href: "/student/bank-details", label: "Refund destination", icon: "Banknote" },
        ]},
        { label: "Communication", items: [
          { href: "/student/messages", label: "Messages", icon: "MessageSquare", tKey: "nav.student.messages" },
          { href: "/student/notifications", label: "Notifications", icon: "Bell", tKey: "nav.student.notifications" },
          { href: "/student/support", label: "Support", icon: "LifeBuoy", tKey: "nav.student.support" },
        ]},
        { label: "Account", items: [
          { href: "/student/kyc", label: "Verification", icon: "BadgeCheck", tKey: "nav.student.kyc" },
          { href: "/student/reviews", label: "Reviews", icon: "Star" },
          { href: "/student/referrals", label: "Refer friends", icon: "Share2", tKey: "nav.student.referrals" },
          { href: "/student/security", label: "Security", icon: "ShieldCheck", tKey: "nav.student.security" },
          { href: "/student/settings", label: "Settings", icon: "Settings", tKey: "nav.student.settings" },
        ]},
      ];
    case "landlord":
      return [
        { label: "Workspace", items: [
          { href: "/landlord", label: "Dashboard", icon: "LayoutDashboard", tKey: "nav.landlord.dashboard" },
          {
            href: "/landlord/onboarding",
            label: "Get started",
            icon: "Rocket",
            tKey: "nav.landlord.getStarted",
            hideWhen: (ctx) => ctx.landlordVerified === true,
          },
        ]},
        { label: "Portfolio", items: [
          { href: "/landlord/properties", label: "Properties", icon: "Building2", tKey: "nav.landlord.properties" },
          { href: "/landlord/bookings", label: "Bookings", icon: "CalendarCheck", tKey: "nav.landlord.bookings" },
          { href: "/landlord/availability", label: "Availability", icon: "CalendarDays", tKey: "nav.landlord.availability" },
          { href: "/landlord/staff", label: "Agents", icon: "Users", tKey: "nav.landlord.staff" },
        ]},
        { label: "Property operations", items: [
          { href: "/landlord/maintenance", label: "Maintenance", icon: "Wrench" },
          { href: "/landlord/inspections", label: "Inspections", icon: "ClipboardCheck" },
          { href: "/landlord/complaints", label: "Complaints", icon: "MessageSquareWarning" },
          { href: "/landlord/team-tasks", label: "Team tasks", icon: "ListTodo" },
        ]},
        { label: "Finance", items: [
          { href: "/landlord/transactions", label: "Transactions", icon: "Receipt", tKey: "nav.landlord.transactions" },
          { href: "/landlord/payouts", label: "Payouts", icon: "Banknote", tKey: "nav.landlord.payouts" },
          { href: "/landlord/bank-details", label: "Payout references", icon: "Wallet", tKey: "nav.landlord.bankDetails" },
        ]},
        { label: "Communication & account", items: [
          { href: "/landlord/verification", label: "Verification", icon: "BadgeCheck", tKey: "nav.landlord.verification" },
          { href: "/landlord/reports", label: "Reports", icon: "BarChart3", tKey: "nav.landlord.reports" },
          { href: "/landlord/messages", label: "Messages", icon: "MessageSquare", tKey: "nav.landlord.messages" },
          { href: "/landlord/reviews", label: "Reviews", icon: "Star", tKey: "nav.landlord.reviews" },
          { href: "/landlord/support", label: "Support", icon: "LifeBuoy", tKey: "nav.landlord.support" },
          { href: "/landlord/notifications", label: "Notifications", icon: "Bell", tKey: "nav.landlord.notifications" },
          { href: "/landlord/referrals", label: "Refer friends", icon: "Share2", tKey: "nav.landlord.referrals" },
          { href: "/landlord/settings", label: "Settings", icon: "Settings", tKey: "nav.landlord.settings" },
        ]},
      ];
    case "agent":
      return [
        { label: "Workspace", items: [
          { href: "/agent", label: "Dashboard", icon: "LayoutDashboard", tKey: "nav.agent.dashboard" },
          { href: "/agent/assignments", label: "Assignments", icon: "Briefcase", tKey: "nav.agent.assignments" },
          { href: "/agent/properties", label: "Properties", icon: "Building2", tKey: "nav.agent.properties" },
        ]},
        { label: "Property operations", items: [
          { href: "/agent/maintenance", label: "Maintenance", icon: "Wrench" },
          { href: "/agent/inspections", label: "Inspections", icon: "ClipboardCheck" },
          { href: "/agent/complaints", label: "Complaints", icon: "MessageSquareWarning" },
          { href: "/agent/team-tasks", label: "Team tasks", icon: "ListTodo" },
          { href: "/agent/bookings", label: "Bookings", icon: "CalendarCheck", tKey: "nav.agent.bookings" },
        ]},
        { label: "Communication & earnings", items: [
          { href: "/agent/messages", label: "Messages", icon: "MessageSquare", tKey: "nav.agent.messages" },
          { href: "/agent/support", label: "Support", icon: "LifeBuoy", tKey: "nav.agent.support" },
          { href: "/agent/notifications", label: "Notifications", icon: "Bell", tKey: "nav.agent.notifications" },
          { href: "/agent/commissions", label: "Commissions", icon: "Percent", tKey: "nav.agent.commissions" },
          { href: "/agent/payouts", label: "Payouts", icon: "Banknote", tKey: "nav.agent.payouts" },
          { href: "/agent/bank-details", label: "Bank details", icon: "Wallet", tKey: "nav.agent.bankDetails" },
          { href: "/agent/verification", label: "Verification", icon: "BadgeCheck", tKey: "nav.agent.verification" },
          { href: "/agent/referrals", label: "Referrals", icon: "Share2", tKey: "nav.agent.referrals" },
        ]},
        { label: "Account", items: [
          { href: "/agent/settings", label: "Settings", icon: "Settings", tKey: "nav.agent.settings" },
        ]},
      ];
    case "verification_officer":
      return [{ items: [
        { href: "/admin/verification", label: "Dashboard", icon: "LayoutDashboard", tKey: "shell.dashboard" },
        { href: "/admin/verification/queue", label: "Review queue", icon: "ListChecks", tKey: "nav.verificationOfficer.reviewQueue" },
      ]}];
    case "support_staff":
      return [{ items: [
        { href: "/admin/support", label: "Dashboard", icon: "LayoutDashboard", tKey: "shell.dashboard" },
        { href: "/admin/support/tickets", label: "Tickets", icon: "Ticket", tKey: "nav.supportStaff.tickets" },
        { href: "/admin/support/escalations", label: "Escalations", icon: "ArrowUpCircle", tKey: "nav.supportStaff.escalations" },
        { href: "/admin/support/reports", label: "Reports", icon: "BarChart3", tKey: "nav.supportStaff.reports" },
      ]}];
    case "support_supervisor":
      return [
        { label: "Support oversight", items: [
          { href: "/admin/support", label: "Dashboard", icon: "LayoutDashboard", tKey: "shell.dashboard" },
          { href: "/admin/support/tickets", label: "Tickets", icon: "Ticket", tKey: "nav.supportStaff.tickets" },
          { href: "/admin/support/escalations", label: "Escalations", icon: "ArrowUpCircle", tKey: "nav.supportStaff.escalations" },
          { href: "/admin/support/reports", label: "Reports", icon: "BarChart3", tKey: "nav.supportStaff.reports" },
        ]},
        { label: "Security oversight", items: [
          { href: "/admin/risk/flags", label: "Risk signals", icon: "Flag" },
          { href: "/admin/audit-logs", label: "Security audit", icon: "ScrollText" },
        ]},
      ];
    case "operations_admin":
      return [{ items: [
        { href: "/admin/operations", label: "Dashboard", icon: "LayoutDashboard" },
        { href: "/admin/reviews", label: "Review moderation", icon: "Star" },
        { href: "/admin/review-reports", label: "Reported reviews", icon: "AlertTriangle" },
      ]}];
    case "risk_admin":
      return [{ items: [
        { href: "/admin/risk", label: "Dashboard", icon: "LayoutDashboard" },
        { href: "/admin/risk/flags", label: "Risk flags", icon: "Flag" },
      ]}];
    case "root_admin":
    case "root_admin":
      return [{ items: [
        { href: "/admin", label: "Dashboard", icon: "LayoutDashboard" },
        { href: "/admin/root-governance", label: "Root governance", icon: "ShieldCheck" },
        { href: "/admin/system-health", label: "System health", icon: "Activity" },
      ]}];
    case "super_admin":
      return [{ items: [
        { href: "/admin", label: "Dashboard", icon: "LayoutDashboard" },
        { href: "/admin/testing", label: "Test centre", icon: "Activity" },
        { href: "/admin/users", label: "Users", icon: "Users" },
        { href: "/admin/roles", label: "Roles", icon: "KeyRound" },
        { href: "/admin/audit-logs", label: "Audit logs", icon: "ScrollText" },
        { href: "/admin/verification", label: "Verification", icon: "BadgeCheck" },
        { href: "/admin/verification/queue", label: "Review queue", icon: "ListChecks" },
        { href: "/admin/support", label: "Support", icon: "LifeBuoy" },
        { href: "/admin/support/tickets", label: "Tickets", icon: "Ticket" },
        { href: "/admin/finance", label: "Finance", icon: "Wallet" },
        { href: "/admin/finance/transactions", label: "Transactions", icon: "Search" },
        { href: "/admin/finance/refunds", label: "Refunds", icon: "RotateCcw" },
        { href: "/admin/finance/payouts", label: "Payouts", icon: "Banknote" },
        { href: "/admin/finance/commissions", label: "Commissions", icon: "Percent" },
        { href: "/admin/finance/reconciliation", label: "Reconciliation", icon: "Scale" },
        { href: "/admin/finance/ledger", label: "Ledger", icon: "BookOpen" },
        { href: "/admin/finance/payment-exceptions", label: "Exceptions", icon: "AlertTriangle" },
        { href: "/admin/operations", label: "Operations", icon: "Wrench" },
        { href: "/admin/reviews", label: "Review moderation", icon: "Star" },
        { href: "/admin/review-reports", label: "Reported reviews", icon: "AlertTriangle" },
        { href: "/admin/risk", label: "Risk dashboard", icon: "AlertTriangle" },
        { href: "/admin/risk/flags", label: "Risk flags", icon: "Flag" },
        { href: "/admin/config", label: "Configuration", icon: "Settings" },
      ]}];
    case "finance_admin":
      return [{ items: [
        { href: "/admin/finance", label: "Dashboard", icon: "LayoutDashboard", tKey: "shell.dashboard" },
        { href: "/admin/finance/transactions", label: "Transactions", icon: "Search" },
        { href: "/admin/finance/payment-exceptions", label: "Payment exceptions", icon: "AlertTriangle" },
        { href: "/admin/finance/refunds", label: "Refunds", icon: "RotateCcw" },
        { href: "/admin/finance/payouts", label: "Payouts", icon: "Banknote" },
        { href: "/admin/finance/commissions", label: "Commissions", icon: "Percent" },
        { href: "/admin/finance/reconciliation", label: "Reconciliation", icon: "Scale" },
        { href: "/admin/finance/ledger", label: "Ledger", icon: "BookOpen" },
      ]}];
    default:
      return [];
  }
}

/**
 * Assignment-scoped operational capabilities for an Agent. These values are
 * supplied by the server for the selected property; they are not role grants.
 */
export function agentHasDelegatedPermission(
  permissions: readonly AgentDelegatedPermission[],
  permission: AgentDelegatedPermission,
): boolean {
  return permissions.includes(permission);
}
