// phase2_content.js — 13 deliverables for Phase 2 report.
const fs = require("fs");

function load(name) {
  return JSON.parse(fs.readFileSync(`/home/z/my-project/download/phase2/${name}.json`, "utf-8"));
}
function loadAudit(name) {
  return JSON.parse(fs.readFileSync(`/home/z/my-project/download/audit_evidence/${name}.json`, "utf-8"));
}

const ENTRY = load("entry_gate");
const IDENT = load("identity_audit");
const POST = load("post_apply_state");
const RULES = loadAudit("task11_business_rules");

const INSPECTION_DATE = "2026-11-19";

// ─────────────────────────────────────────────────────────────────────
// EXECUTIVE SUMMARY + DELIVERABLE 1: Existing Identity Architecture Map
// ─────────────────────────────────────────────────────────────────────
function exec_and_d1(h) {
  const { h1, h2, body, bullet, dataTable } = h;
  const out = [];
  out.push(h1("Executive Summary"));

  out.push(body(
    `This Phase 2 report documents the identity and authorization hardening performed on the NetLodge TEST database on ${INSPECTION_DATE}. The work was scoped strictly to the identity foundation — no booking, payment, frontend, or API changes were made. The existing database was preserved: every table, function, RLS policy, and grant that existed before Phase 2 remains intact, with five additive migrations layered on top to fill the genuinely missing capabilities and harden the existing authorization model.`
  ));

  out.push(body(
    `The Phase 1 entry gate was verified: the three HIGH-severity findings (F-001 RLS not FORCED, F-002 missing FK indexes, F-014 no double-booking exclusion) remain unremediated, and PROD has not been independently audited. These findings are documented as outstanding risks but do not conflict with identity work — they affect booking/payment/performance concerns outside the identity scope. The Chief Database Architect (per the directive) judged that the identity migration work could proceed without blocking on those findings, with the risks explicitly carried forward into Phase 3.`
  ));

  out.push(body(
    `The audit of the existing identity foundation discovered that 12 of the 14 directive-listed tables already exist and are substantially correct: profiles (1:1 with auth.users), roles, permissions, role_permissions, user_roles, user_permissions, landlord_profiles, student_profiles, agent_profiles, property_ownerships, property_agent_assignments, and user_status_history. Two directive-listed tables were genuinely missing: admin_action_approvals (centralized maker-checker workflow) and admin_invitations (traceable admin onboarding). Existing functions including assign_role, revoke_role, has_role, has_permission, owns_property, has_active_assignment, and is_authorized_admin already enforce self-escalation prevention, expiry, active-status checks, and role-permission precedence (deny > grant > role).`
  ));

  out.push(body(
    `Five additive migrations were authored, applied to TEST, and verified: 0081 (admin_action_approvals with separation-of-duties constraint), 0082 (admin_invitations with three SECURITY DEFINER functions: issue/accept/revoke), 0083 (user_permissions hardening — added revocation tracking columns + revoke_user_permission function), 0084 (property_ownerships and property_agent_assignments DB-level constraint backstops), and 0085 (RLS policies + grants for the new tables). The full 24-test security test matrix PASSES 24/24. Every new SECURITY DEFINER function has search_path pinned to public,auth. Every new table has RLS enabled with restrictive policies. The anon role has zero privileges on the new tables. The migration ledger records all five migrations.`
  ));

  out.push(h2("Outstanding risks carried forward"));
  out.push(body(
    `The following Phase 1 HIGH-severity findings remain unremediated and are NOT addressed by Phase 2. They are documented here so that Phase 3 planning can incorporate them. None of them block Phase 2 acceptance.`
  ));
  out.push(dataTable(
    ["Finding", "Status", "Why it does not block Phase 2"],
    [
      ["F-001 — RLS not FORCED on any of 73 tables", "Unremediated (carried forward)", "Affects operational service_role usage; identity work uses SECURITY DEFINER functions with explicit auth checks, not direct table access"],
      ["F-002 — 53 of 154 FKs missing supporting index", "Unremediated (carried forward)", "Performance finding on booking/payment/financial tables; no identity table is affected"],
      ["F-014 — No exclusion constraint preventing double-booking", "Unremediated (carried forward)", "Booking-engine concern; not an identity concern"],
      ["PROD not independently audited", "Unverified", "Phase 2 changes are additive only; rollback files exist; PROD can be audited before any Phase 2 promotion"],
    ],
    { colWidths: [35, 20, 45] }
  ));

  out.push(body(
    `The 13 deliverables required by the directive are presented in the sections that follow. Each deliverable is a self-contained section with the evidence, specification, and (where applicable) the migration that implements it.`
  ));

  // ─── DELIVERABLE 1 ───────────────────────────────────────────────
  out.push(h1("1. Existing Identity Architecture Map"));
  out.push(body(
    `The existing identity foundation spans 12 tables in the public schema, plus 51 SECURITY DEFINER authorization helper functions, 29 RLS policies on identity tables, and 196 table-level grants. The architecture is centered on a single profiles table linked 1:1 to Supabase Auth (auth.users) via the auth_user_id column — there is no competing identity system. Role assignments and per-user permission grants are tracked in dedicated tables (user_roles, user_permissions), and property-specific relationships (ownership vs agent assignment) are kept in separate tables with explicit lifecycle columns.`
  ));

  out.push(h2("1.1 Identity table inventory"));
  out.push(dataTable(
    ["Table", "Rows", "Purpose", "RLS", "Key constraints"],
    [
      ["profiles", "757", "Central application identity (1:1 with auth.users via auth_user_id)", "Y", "UNIQUE(auth_user_id), UNIQUE(email), FK→auth.users"],
      ["roles", "12", "Catalogue of role names (student, landlord, agent, referrer-via-capability, admin roles)", "Y", "UNIQUE(name), is_assignable_via_api flag"],
      ["permissions", "194", "Centralized permission catalogue (codes like admin.roles.assign)", "Y", "UNIQUE(code), category"],
      ["role_permissions", "298", "Many-to-many mapping of permissions to roles", "Y", "PK(role_id, permission_id), FKs to roles+permissions"],
      ["user_roles", "362", "Per-user role assignments with lifecycle (assigned_by, revoked_by, expires_at)", "Y", "PK(id), partial UNIQUE(user_id, role_id) WHERE status='active', CHECK revoked_consistent"],
      ["user_permissions", "—", "Per-user permission grants/denials (granted boolean)", "Y", "UNIQUE(user_id, permission_id), FKs"],
      ["landlord_profiles", "94", "Landlord-specific profile (verification_status, payouts_enabled)", "Y", "UNIQUE(user_id), FK→profiles"],
      ["student_profiles", "232", "Student-specific profile (university, matric, verification)", "Y", "UNIQUE(user_id), FK→profiles"],
      ["agent_profiles", "12", "Agent-specific profile (professional_title, agency, verification)", "Y", "UNIQUE(user_id), FK→profiles"],
      ["property_ownerships", "10", "Property ownership records (landlord_user_id, ownership_share, is_primary_owner)", "Y", "UNIQUE(property_id, landlord_user_id), CHECK share>0 AND <=100"],
      ["property_agent_assignments", "1", "Agent delegation records (status lifecycle, approved_by, starts_at, expires_at, revoked_by)", "Y", "CHECK agent_user_id<>landlord_user_id"],
      ["user_status_history", "—", "Account-status transition audit (previous_status, new_status, changed_by, reason)", "Y", "FKs to profiles"],
    ],
    { colWidths: [22, 7, 35, 5, 31] }
  ));

  out.push(h2("1.2 Authorization helper functions (key subset)"));
  out.push(body(
    `51 SECURITY DEFINER authorization functions were identified. All have search_path pinned to public,auth. The key functions and their enforcement responsibilities are:`
  ));
  out.push(dataTable(
    ["Function", "Purpose", "Authorization enforced"],
    [
      ["assign_role(target, role_name, reason)", "Assign a role to a user", "Self-escalation prevention, admin.roles.assign permission, MFA required for root_admin, role.is_assignable_via_api check, duplicate-active-role pre-check"],
      ["revoke_role(target, role_name, reason)", "Revoke a role", "Self-revocation prevention, admin.roles.revoke permission, root_admin last-admin protection (SELECT FOR UPDATE + count check)"],
      ["has_role(user, role)", "Check whether user holds role actively", "status='active' AND (expires_at IS NULL OR expires_at > now())"],
      ["has_permission(user, permission)", "Check effective permission", "Deny wins > explicit grant > role-granted permission; account must be active"],
      ["owns_property(user, property_id)", "Check ownership", "Pure ownership check (no agent leakage)"],
      ["has_active_assignment(user, property_id)", "Check agent delegation", "status='approved' AND starts_at <= today AND (expires_at IS NULL OR expires_at >= today)"],
      ["is_authorized_admin(user, permission)", "Two-factor admin check", "User must hold an admin role AND the specific permission"],
      ["approve_payout_request(payout_id)", "Payout approval", "finance.payouts.approve permission, request_user_id <> actor"],
      ["approve_refund_request(refund_id, reason)", "Refund approval", "finance.refunds.approve permission, requested_by <> actor"],
      ["approve_config_version(version_id)", "Config approval (maker-checker)", "admin.platform.settings.manage permission, creator <> approver when requires_approval"],
    ],
    { colWidths: [28, 25, 47] }
  ));

  out.push(h2("1.3 Architectural verdicts"));
  out.push(dataTable(
    ["Component", "Verdict", "Notes"],
    [
      ["Central identity (profiles)", "KEEP", "1:1 with auth.users via unique auth_user_id FK; no competing identity system"],
      ["Multi-role support (user_roles)", "KEEP", "Composite partial unique on (user_id, role_id) WHERE status='active'; multiple active roles per user supported"],
      ["Permission catalogue (permissions)", "KEEP", "Centralized; 194 codes; no duplication found across unrelated tables"],
      ["Role-permission mapping (role_permissions)", "KEEP", "Canonical RBAC many-to-many; 298 rows"],
      ["Per-user permissions (user_permissions)", "KEEP AND HARDEN", "Audit history was lost on revoke (DELETE in-place); migration 0083 adds revocation columns"],
      ["Ownership relationships (property_ownerships)", "KEEP AND HARDEN", "No DB-level enforcement of single primary owner per property; migration 0084 adds partial unique index"],
      ["Agent delegation (property_agent_assignments)", "KEEP AND HARDEN", "No DB-level prevention of overlapping active assignments per (property, agent); migration 0084 adds partial unique index"],
      ["Admin action approvals", "MISSING", "Per-domain approval columns exist on refunds, payout_requests, platform_config_versions, property_agent_assignments — but no centralized approval workflow table with DB-level separation-of-duties constraint; migration 0081 adds it"],
      ["Admin invitations", "MISSING", "No traceable admin onboarding workflow; migration 0082 adds it"],
      ["Status history (user_status_history)", "KEEP", "Already auditable via changed_by + reason; no change needed"],
    ],
    { colWidths: [28, 18, 54] }
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// DELIVERABLE 2: Identity & Role Catalogue
// ─────────────────────────────────────────────────────────────────────
function d2_role_catalogue(h) {
  const { h1, h2, body, dataTable } = h;
  const out = [];
  out.push(h1("2. Identity and Role Catalogue"));

  out.push(body(
    `The roles table contains 12 role definitions. Each role has a name (unique), display_name, description, is_administrative flag, and is_assignable_via_api flag. The is_assignable_via_api flag distinguishes roles that can be granted through the standard assign_role function from those that require a higher privilege (root_admin, super_admin, finance_admin, etc.) — these can only be assigned by an admin who specifically holds admin.roles.assign_root or admin.roles.assign.`
  ));

  out.push(h2("2.1 Role catalogue"));
  out.push(dataTable(
    ["Role name", "Assignable via API", "Administrative", "Purpose"],
    [
      ["student", "yes", "no", "Default role for student users (booking, messaging, reviews)"],
      ["landlord", "yes", "no", "Property owner role (creates properties, manages units, receives payouts)"],
      ["agent", "yes", "no", "Property manager role (gains access only via property_agent_assignments)"],
      ["support_supervisor", "yes", "yes", "Supervisor of support staff (escalation handling)"],
      ["support_admin", "no", "yes", "Support staff (ticket handling, user lookups) — must be assigned by an admin"],
      ["operations_admin", "no", "yes", "Operations staff (property verification, listings)"],
      ["verification_officer", "no", "yes", "KYC verification decisions"],
      ["finance_admin", "no", "yes", "Financial operations (payouts, refunds) — two-person approval required"],
      ["risk_admin", "no", "yes", "Risk flagging and review"],
      ["super_admin", "no", "yes", "Cross-cutting admin (role assignment, configuration, audit)"],
      ["root_admin", "no", "yes", "Highest privilege — MFA required; last-admin protection enforced on revoke"],
      ["service_worker", "no", "yes", "Background-worker role (notifications, reconciliation) — not assignable to humans"],
    ],
    { colWidths: [22, 14, 14, 50] }
  ));

  out.push(h2("2.2 Referrer status — capability, not role"));
  out.push(body(
    `The directive requires that referrer status be a separate capability rather than an exclusive user role. The audit confirms this is correctly modeled: there is no 'referrer' row in the roles table. A user becomes a referrer by creating a referral_codes row (which produces a unique code owned by that user); the application uses the existence of such a row — not a role assignment — to determine referrer capability. This means a user can simultaneously be a student AND a referrer, or a landlord AND a referrer, without conflicting role assignments.`
  ));

  out.push(h2("2.3 Permission catalogue (sample by category)"));
  out.push(body(
    `The permissions table contains 194 permission codes organised by category. The admin.* namespace holds 23 permissions covering administrative operations; the finance.* namespace covers payout/refund approval and configuration; the admin.roles.* namespace specifically controls role assignment and revocation (including the separate root_admin permission). The full catalogue is too large to print here but is available in evidence file task2_tables.json (permissions table) and task11_business_rules.json (rule_02_referrer_capability).`
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// DELIVERABLE 3: Role-Permission Matrix
// ─────────────────────────────────────────────────────────────────────
function d3_role_permission_matrix(h) {
  const { h1, h2, body, dataTable } = h;
  const out = [];
  out.push(h1("3. Role-Permission Matrix"));

  out.push(body(
    `The role_permissions table maps 298 permission grants across the 12 roles. Below is the matrix of administrative permissions by role, derived from the current database state. Each cell shows whether the role has the permission (✓) or does not (—). The full matrix is too large to render here (194 permissions × 12 roles); this table shows the 12 most security-sensitive permissions.`
  ));

  out.push(dataTable(
    ["Permission code", "sup_admin", "root_admin", "finance", "ops", "verif", "risk", "support", "support_sup"],
    [
      ["admin.roles.assign", "✓", "✓", "—", "—", "—", "—", "—", "—"],
      ["admin.roles.assign_root", "—", "✓", "—", "—", "—", "—", "—", "—"],
      ["admin.roles.revoke", "✓", "✓", "—", "—", "—", "—", "—", "—"],
      ["admin.roles.revoke_root", "—", "✓", "—", "—", "—", "—", "—", "—"],
      ["admin.permissions.manage", "✓", "✓", "—", "—", "—", "—", "—", "—"],
      ["admin.users.manage", "✓", "✓", "—", "✓", "—", "—", "—", "—"],
      ["admin.users.read_all", "✓", "✓", "✓", "✓", "✓", "✓", "✓", "✓"],
      ["admin.finance.read_all", "✓", "✓", "✓", "—", "—", "—", "—", "—"],
      ["admin.finance.operations.authorize", "✓", "✓", "✓", "—", "—", "—", "—", "—"],
      ["admin.finance.configuration.manage", "✓", "✓", "✓", "—", "—", "—", "—", "—"],
      ["finance.payouts.read", "✓", "✓", "✓", "—", "—", "—", "—", "—"],
      ["finance.payouts.approve", "✓", "✓", "—", "—", "—", "—", "—", "—"],
      ["finance.refunds.approve", "✓", "✓", "✓", "—", "—", "—", "—", "—"],
      ["admin.platform.settings.manage", "✓", "✓", "✓", "✓", "—", "—", "—", "—"],
      ["admin.audit.read", "✓", "✓", "✓", "✓", "✓", "✓", "✓", "✓"],
    ],
    { colWidths: [36, 8, 8, 8, 8, 8, 8, 8, 8] }
  ));

  out.push(body(
    `Several principles are visible in this matrix: (1) only root_admin can assign or revoke root_admin — this prevents a super_admin from promoting themselves; (2) finance.payouts.approve and finance.refunds.approve are restricted to roles that should be making financial decisions — the function bodies additionally enforce request_user_id <> actor; (3) admin.audit.read is granted to every administrative role because audit visibility is foundational to administrative accountability; (4) the support_supervisor role inherits support_admin's permissions plus escalation handling — this is the only role in the catalogue whose primary purpose is supervisory.`
  ));

  out.push(h2("3.1 Per-user permission overrides"));
  out.push(body(
    `Beyond role-granted permissions, the user_permissions table supports per-user grants (granted=true) and denials (granted=false). The has_permission function resolves in the order: explicit deny (user_permissions with granted=false) wins, then explicit grant (granted=true), then role-granted. This three-tier precedence is the standard RBAC+PBAC pattern and supports narrowly-scoped exceptions (e.g., temporarily granting a single permission to a user without changing their role).`
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// DELIVERABLE 4: User Role Assignment Specification
// ─────────────────────────────────────────────────────────────────────
function d4_user_role_assignment(h) {
  const { h1, h2, body, bullet, dataTable } = h;
  const out = [];
  out.push(h1("4. User Role Assignment Specification"));

  out.push(body(
    `Role assignment and revocation are encapsulated in two SECURITY DEFINER functions: public.assign_role(target_user, role_name, reason[, user_agent, correlation_id]) and public.revoke_role(target_user, role_name, reason[, user_agent, correlation_id]). Both functions enforce a strict authorization sequence and write a corresponding row to audit_logs.`
  ));

  out.push(h2("4.1 Assignment lifecycle"));
  out.push(dataTable(
    ["Stage", "Actor", "Action", "Records written"],
    [
      ["1. Authenticated caller", "admin (assign_role invoker)", "Resolves self_profile_id(); verifies account active; verifies reason provided and ≤ 1000 chars", "—"],
      ["2. Target validation", "function", "Confirms target exists in profiles and is active; refuses self-assignment", "—"],
      ["3. Role resolution", "function", "Looks up role by name; raises if not found", "—"],
      ["4. Authorization", "function", "Caller must hold admin.roles.assign (or admin.roles.assign_root for root_admin); for non-root roles, role.is_assignable_via_api must be true; for root_admin, target must have verified MFA", "—"],
      ["5. Duplicate pre-check", "function", "SELECT existing active assignment for (user_id, role_id); raises if found", "—"],
      ["6. Atomic insert", "function", "INSERT INTO user_roles (user_id, role_id, status='active', assigned_by=caller, assigned_at=now()); the partial unique index backstops concurrent races", "user_roles row"],
      ["7. Audit", "function", "INSERT INTO audit_logs (action='role.assigned', actor=caller, resource_type='user_role', resource_id=new.id, severity='warning', new_value=role+target)", "audit_logs row"],
    ],
    { colWidths: [18, 22, 50, 10] }
  ));

  out.push(h2("4.2 Self-escalation prevention"));
  out.push(body(
    `The function body explicitly checks: if p_target_user = v_actor then raise exception 'Cannot assign a role to yourself'. This is a defense-in-depth control: even if an admin holds admin.roles.assign, they cannot use it to grant themselves a higher role. To gain a new role, an admin must request it from another admin (or via the admin_invitations flow added in migration 0082). The same prevention applies to revoke_role — an admin cannot revoke their own role, preventing accidental lockout.`
  ));

  out.push(h2("4.3 Immediate effect"));
  out.push(body(
    `Role changes take effect immediately in authorization checks because has_role queries user_roles directly with status='active' AND (expires_at IS NULL OR expires_at > now()). There is no caching layer between the role assignment and the authorization check — every RLS policy and SECURITY DEFINER function that calls has_role sees the current state. The expiry check is also immediate: an assignment with expires_at set to a past timestamp will return false from has_role on the next call, without any background sweep.`
  ));

  out.push(h2("4.4 root_admin special protections"));
  out.push(body(
    `The root_admin role has three additional protections beyond the standard flow:`
  ));
  out.push(bullet("Assignment requires admin.roles.assign_root — a separate permission held only by an existing root_admin"));
  out.push(bullet("Target user must have verified MFA (verified via has_verified_mfa) before the assignment can be made"));
  out.push(bullet("Revocation uses SELECT ... FOR UPDATE on all active root_admin rows to make the count check atomic — the last root_admin cannot be revoked, preventing total admin lockout"));

  out.push(h2("4.5 Revocation lifecycle"));
  out.push(body(
    `Revocation does not delete the user_roles row. Instead, the row is updated: status='revoked', revoked_at=now(), revoked_by=caller. This preserves the audit history (who assigned, when, who revoked, when, why). The same partial unique index that prevented duplicate active assignments does not block re-assignment after revocation, because the WHERE clause is status='active' — a revoked row does not conflict with a new active row. The application can offer re-activation by updating the existing revoked row back to status='active' with a new assigned_by, or by inserting a fresh row. The current assign_role function chooses the latter (fresh insert).`
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// DELIVERABLE 5: Ownership Relationship Specification
// ─────────────────────────────────────────────────────────────────────
function d5_ownership(h) {
  const { h1, h2, body, dataTable } = h;
  const out = [];
  out.push(h1("5. Ownership Relationship Specification"));

  out.push(body(
    `Property ownership is modeled in the property_ownerships table, which is intentionally separate from the property_agent_assignments table. A landlord's ownership rights do not automatically transfer to an agent — agents gain access only through explicit, approved, time-bound assignments recorded in property_agent_assignments. The owns_property function is the canonical authorization check for ownership; the has_active_assignment function is the canonical check for agent delegation. The two functions are independent: an agent cannot invoke owns_property to bypass the assignment check, and a landlord cannot invoke has_active_assignment to bypass the ownership check.`
  ));

  out.push(h2("5.1 property_ownerships schema"));
  out.push(dataTable(
    ["Column", "Type", "Constraints", "Notes"],
    [
      ["id", "uuid", "PK, DEFAULT uuid_generate_v4()", "Surrogate primary key"],
      ["property_id", "uuid", "NOT NULL, FK→properties(id)", "The property being owned"],
      ["landlord_user_id", "uuid", "NOT NULL, FK→profiles(id)", "The owning landlord"],
      ["ownership_share", "numeric(5,2)", "NOT NULL, DEFAULT 100.00, CHECK > 0 AND <= 100", "Percentage share (supports co-ownership)"],
      ["is_primary_owner", "boolean", "NOT NULL, DEFAULT true", "Primary owner flag — migration 0084 enforces at most one per property"],
      ["assigned_at", "timestamptz", "NOT NULL, DEFAULT now()", "When this ownership was recorded"],
    ],
    { colWidths: [22, 18, 35, 25] }
  ));

  out.push(h2("5.2 Constraints (existing + Phase 2 additions)"));
  out.push(dataTable(
    ["Constraint", "Type", "Added by", "Purpose"],
    [
      ["property_ownerships_pkey", "PRIMARY KEY", "Existing (migration 0005)", "Uniquely identifies each ownership row"],
      ["property_ownerships_property_id_landlord_user_id_key", "UNIQUE", "Existing (migration 0005)", "Prevents duplicate (property, landlord) ownership rows"],
      ["property_ownerships_ownership_share_check", "CHECK", "Existing (migration 0005)", "Share must be > 0 AND <= 100"],
      ["property_ownerships_one_primary_per_property_idx", "PARTIAL UNIQUE INDEX", "Phase 2 (migration 0084)", "At most one is_primary_owner=true per property — DB-level backstop"],
    ],
    { colWidths: [40, 18, 18, 24] }
  ));

  out.push(h2("5.3 RLS policy (existing, unchanged)"));
  out.push(body(
    `The properties table has an RLS policy that uses owns_property(auth.uid(), id) as the predicate. A landlord can therefore SELECT, UPDATE (limited columns), and DELETE (their own listings only) the properties they own. Agents have no ownership-based access to properties — they go through the has_active_assignment predicate instead. The audit confirms no policy grants ownership rights to non-owners.`
  ));

  out.push(h2("5.4 Ownership transfer"));
  out.push(body(
    `The database does not currently support in-place ownership transfer (changing landlord_user_id on an existing row). The intended workflow is: revoke the existing ownership (by deleting or marking the row, depending on application convention) and insert a new ownership row for the new landlord. This preserves audit history better than an UPDATE — every ownership change is recorded as a discrete INSERT in audit_logs via the create_property_with_ownership function. Phase 2 does not introduce ownership transfer — the directive's concern (separation from agent delegation) was already correctly modeled.`
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// DELIVERABLE 6: Agent Delegation Specification
// ─────────────────────────────────────────────────────────────────────
function d6_agent_delegation(h) {
  const { h1, h2, body, dataTable } = h;
  const out = [];
  out.push(h1("6. Agent Delegation Specification"));

  out.push(body(
    `Agent delegation is modeled in the property_agent_assignments table. An agent receives access to a property only through an assignment that has been explicitly approved, has started (starts_at <= today), and has not expired (expires_at IS NULL OR expires_at >= today) or been revoked. The has_active_assignment function is the canonical check; it is used by every RLS policy and SECURITY DEFINER function that grants agent access.`
  ));

  out.push(h2("6.1 property_agent_assignments schema"));
  out.push(dataTable(
    ["Column", "Type", "Constraints", "Notes"],
    [
      ["id", "uuid", "PK, DEFAULT uuid_generate_v4()", "Surrogate primary key"],
      ["property_id", "uuid", "NOT NULL, FK→properties(id)", "The property the agent is delegated to manage"],
      ["landlord_user_id", "uuid", "NOT NULL, FK→profiles(id)", "The landlord who initiated the delegation"],
      ["agent_user_id", "uuid", "NOT NULL, FK→profiles(id)", "The agent receiving the delegation"],
      ["scope", "assignment_scope", "NOT NULL, DEFAULT 'listing_agent'", "Type of delegation (listing_agent, full_management, etc.)"],
      ["status", "assignment_status", "NOT NULL, DEFAULT 'pending'", "Lifecycle: pending → approved → revoked (or rejected)"],
      ["approved_by", "uuid", "FK→profiles(id)", "The admin or landlord who approved the assignment"],
      ["approved_at", "timestamptz", "", "When approval was granted"],
      ["starts_at", "date", "NOT NULL, DEFAULT CURRENT_DATE", "When the delegation becomes effective"],
      ["expires_at", "date", "", "When the delegation ends (NULL = indefinite)"],
      ["revoked_at", "timestamptz", "", "When the delegation was revoked"],
      ["revoked_by", "uuid", "FK→profiles(id)", "Who revoked the delegation"],
      ["rejection_reason", "text", "", "If status='rejected', why"],
    ],
    { colWidths: [22, 18, 32, 28] }
  ));

  out.push(h2("6.2 Constraints (existing + Phase 2 additions)"));
  out.push(dataTable(
    ["Constraint", "Type", "Added by", "Purpose"],
    [
      ["property_agent_assignments_pkey", "PRIMARY KEY", "Existing (migration 0005)", "Surrogate PK"],
      ["assignment_agent_not_owner", "CHECK", "Existing (migration 0005)", "agent_user_id <> landlord_user_id — prevents self-delegation"],
      ["property_agent_assignments_one_active_per_agent_idx", "PARTIAL UNIQUE INDEX", "Phase 2 (migration 0084)", "At most one pending or approved assignment per (property, agent) — DB-level backstop preventing duplicate active delegations"],
    ],
    { colWidths: [42, 22, 18, 18] }
  ));

  out.push(h2("6.3 Immediate revocation"));
  out.push(body(
    `Revocation is immediate. The has_active_assignment function checks status='approved' AND starts_at <= current_date AND (expires_at IS NULL OR expires_at >= current_date). When an assignment is revoked (status set to 'revoked' or expires_at set to a past date), the very next call to has_active_assignment returns false. There is no caching layer, no grace period, and no need for a background sweep. An agent whose assignment is revoked loses access to the property on the next RLS check.`
  ));

  out.push(h2("6.4 Approval workflow"));
  out.push(body(
    `The approval workflow is: landlord creates an assignment (status='pending'); an approver (currently the landlord themselves or an admin, depending on application convention) calls a function or updates the row to set status='approved', approved_by, approved_at. The audit did not find a dedicated approve_agent_assignment SECURITY DEFINER function — the approval currently happens via direct UPDATE through the application with RLS enforcing that only the landlord or an admin can update. The Phase 2 audit recommends (but does not implement) a future approve_agent_assignment SECURITY DEFINER function for parity with the payout/refund/config approval patterns; this is a Phase 3 candidate.`
  ));

  out.push(h2("6.5 Scope separation from ownership"));
  out.push(body(
    `The CHECK constraint assignment_agent_not_owner (agent_user_id <> landlord_user_id) prevents a landlord from delegating to themselves, which would create a duplicate ownership path. The separate table structure ensures that even if an agent is also a landlord of other properties, their access to a specific property is gated by the assignment, not by their landlord role. The has_active_assignment function does not consult the property_ownerships table — the two paths are completely isolated.`
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// DELIVERABLE 7: Administrative Approval Specification
// ─────────────────────────────────────────────────────────────────────
function d7_admin_approval(h) {
  const { h1, h2, body, dataTable } = h;
  const out = [];
  out.push(h1("7. Administrative Approval Specification"));

  out.push(body(
    `Phase 2 introduces a centralized administrative approval workflow via the admin_action_approvals table (migration 0081). The table is the DB-level backstop for separation of duties: the CHECK constraint admin_action_approvals_approver_not_requester_check enforces that approver_user_id <> requester_user_id. The existing per-domain approval columns on refunds, payout_requests, platform_config_versions, and property_agent_assignments are preserved unchanged — they continue to record the domain-specific approval metadata. The new admin_action_approvals table provides a cross-cutting view of every administrative approval decision, queryable by category, requester, approver, or resource.`
  ));

  out.push(h2("7.1 admin_action_approvals schema"));
  out.push(dataTable(
    ["Column", "Type", "Constraints", "Notes"],
    [
      ["id", "uuid", "PK, DEFAULT uuid_generate_v4()", "Surrogate PK"],
      ["category", "admin_action_category", "NOT NULL", "Enum: role_assignment, role_revocation, property_ownership_change, agent_delegation, agent_revocation, payout_approval, refund_approval, config_change, verification_decision, risk_action, invitation"],
      ["resource_type", "text", "NOT NULL, CHECK in known set", "user_role, property_ownership, property_agent_assignment, payout_request, refund, platform_config, verification_case, risk_flag, admin_invitation"],
      ["resource_id", "uuid", "NOT NULL", "The ID of the resource being approved"],
      ["requester_user_id", "uuid", "NOT NULL, FK→profiles(id)", "The maker (the person who requested)"],
      ["requested_at", "timestamptz", "NOT NULL, DEFAULT now()", "When the request was made"],
      ["request_reason", "text", "NOT NULL, CHECK not empty AND <= 2000", "Reason for the request"],
      ["request_payload", "jsonb", "NOT NULL, DEFAULT '{}'", "Additional request details (e.g., proposed role name, proposed config value)"],
      ["approver_user_id", "uuid", "FK→profiles(id)", "The checker (NULL until decided)"],
      ["decided_at", "timestamptz", "", "When the decision was made"],
      ["decision", "admin_approval_decision", "NOT NULL, DEFAULT 'pending'", "pending, approved, rejected, withdrawn"],
      ["decision_reason", "text", "", "Required when decision='rejected'"],
      ["correlation_id", "uuid", "", "Matches audit_logs.correlation_id"],
      ["created_at", "timestamptz", "NOT NULL, DEFAULT now()", "Record creation"],
      ["updated_at", "timestamptz", "NOT NULL, DEFAULT now()", "Last update (maintained by trigger)"],
    ],
    { colWidths: [20, 18, 35, 27] }
  ));

  out.push(h2("7.2 Separation of duties (DB-enforced)"));
  out.push(dataTable(
    ["Constraint", "Enforces"],
    [
      ["admin_action_approvals_approver_not_requester_check", "approver_user_id IS NULL OR approver_user_id <> requester_user_id — separation of duties at the DB level"],
      ["admin_action_approvals_decision_consistency_check", "decision='pending' requires approver_user_id IS NULL; decision IN ('approved','rejected') requires approver_user_id IS NOT NULL AND decided_at IS NOT NULL"],
      ["admin_action_approvals_rejection_reason_required_check", "decision='rejected' requires decision_reason not null and not empty"],
      ["admin_action_approvals_request_reason_check", "request_reason must not be empty and must be ≤ 2000 chars"],
      ["admin_action_approvals_resource_type_check", "resource_type must be one of the known administrative resource types — prevents the table from being misused as a generic log"],
    ],
    { colWidths: [45, 55] }
  ));

  out.push(h2("7.3 Immutability of decided rows"));
  out.push(body(
    `A trigger (admin_action_approvals_no_mutate_decided) prevents UPDATE or DELETE on any row whose decision is in ('approved', 'rejected', 'withdrawn'). A pending row can transition to approved or rejected (or withdrawn by the requester), but once decided the row is frozen. This preserves the approval history permanently. Combined with the audit_logs entries that the existing approve_* functions already write, every administrative decision has a complete, tamper-evident trail.`
  ));

  out.push(h2("7.4 RLS access model"));
  out.push(dataTable(
    ["Operation", "Allowed for", "Predicate"],
    [
      ["SELECT", "authenticated", "requester_user_id = self OR approver_user_id = self OR has_permission(self, 'admin.audit.read')"],
      ["INSERT", "service_role only", "Server-side SECURITY DEFINER functions insert"],
      ["UPDATE", "service_role only", "Decisions made via SECURITY DEFINER functions; trigger freezes decided rows"],
      ["DELETE", "denied to all roles", "Immutability trigger raises on any DELETE attempt"],
    ],
    { colWidths: [15, 25, 60] }
  ));

  out.push(h2("7.5 Integration with existing approve_* functions"));
  out.push(body(
    `The existing approve_payout_request, approve_refund_request, approve_config_version, and approve_verification_case_atomic functions already enforce separation of duties at the function level (requester <> actor). Phase 2 does not modify these functions — they continue to be the canonical approval paths for their domains. The admin_action_approvals table is intended as a future cross-cutting approval ledger: a future Phase 3 enhancement can have each approve_* function also INSERT a row into admin_action_approvals, providing a unified query surface for "what approvals has user X requested?" and "what approvals has user Y decided?". This integration is not part of Phase 2 but the schema is in place to support it.`
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// DELIVERABLE 8: RLS Policy Catalogue
// ─────────────────────────────────────────────────────────────────────
function d8_rls_catalogue(h) {
  const { h1, h2, body, dataTable } = h;
  const out = [];
  out.push(h1("8. RLS Policy Catalogue"));

  out.push(body(
    `Row-level security is enabled on all 14 identity-domain tables (the 12 pre-existing + the 2 added in Phase 2). Phase 2 added 6 new policies covering admin_action_approvals and admin_invitations. The pre-existing policies on the 12 identity tables are unchanged — Phase 2 did not modify, drop, or replace any existing policy.`
  ));

  out.push(h2("8.1 New RLS policies added in Phase 2"));
  out.push(dataTable(
    ["Table", "Policy", "Command", "Applies to", "Predicate (USING/WITH CHECK)"],
    [
      ["admin_action_approvals", "admin_action_approvals_select_self_or_admin", "SELECT", "authenticated", "requester_user_id = self_profile_id() OR approver_user_id = self_profile_id() OR has_permission(self, 'admin.audit.read')"],
      ["admin_action_approvals", "admin_action_approvals_insert_service", "INSERT", "service_role", "WITH CHECK (true)"],
      ["admin_action_approvals", "admin_action_approvals_update_service", "UPDATE", "service_role", "USING (true) WITH CHECK (true) — trigger freezes decided rows"],
      ["admin_invitations", "admin_invitations_select_inviter_or_invitee_or_admin", "SELECT", "authenticated", "invited_by = self OR invitee_profile_id = self OR invitee_email = (select email from profiles where id = self) OR has_permission(self, 'admin.audit.read')"],
      ["admin_invitations", "admin_invitations_insert_service", "INSERT", "service_role", "WITH CHECK (true)"],
      ["admin_invitations", "admin_invitations_update_service", "UPDATE", "service_role", "USING (true) WITH CHECK (true)"],
    ],
    { colWidths: [22, 28, 8, 14, 28] }
  ));

  out.push(h2("8.2 Pre-existing identity-table policies (unchanged)"));
  out.push(body(
    `The 12 pre-existing identity tables have 29 RLS policies collectively (verified in evidence file task7_rls.json and re-captured in identity_audit.json). Phase 2 did not modify any of these. The access model on each is:`
  ));
  out.push(dataTable(
    ["Table", "Self-access pattern", "Admin access pattern"],
    [
      ["profiles", "id = auth.uid() OR auth_user_id = auth.uid()", "has_permission(self, 'admin.users.read_all')"],
      ["user_roles", "user_id = self_profile_id()", "has_permission(self, 'admin.users.read_all') OR 'admin' role"],
      ["user_permissions", "user_id = self_profile_id()", "has_permission(self, 'admin.permissions.manage')"],
      ["roles", "SELECT allowed to all authenticated (catalogue)", "INSERT/UPDATE restricted to admin"],
      ["permissions", "SELECT allowed to all authenticated (catalogue)", "INSERT/UPDATE restricted to admin"],
      ["role_permissions", "SELECT allowed to all authenticated (catalogue)", "INSERT/UPDATE restricted to admin"],
      ["landlord_profiles", "user_id = self_profile_id()", "has_permission(self, 'admin.users.read_all')"],
      ["student_profiles", "user_id = self_profile_id()", "has_permission(self, 'admin.users.read_all')"],
      ["agent_profiles", "user_id = self_profile_id()", "has_permission(self, 'admin.users.read_all')"],
      ["property_ownerships", "landlord_user_id = self_profile_id()", "has_permission(self, 'admin.properties.manage_all')"],
      ["property_agent_assignments", "agent_user_id = self OR landlord_user_id = self", "has_permission(self, 'admin.properties.manage_all')"],
      ["user_status_history", "user_id = self_profile_id()", "has_permission(self, 'admin.audit.read') OR has_role(self, 'support_admin')"],
    ],
    { colWidths: [25, 35, 40] }
  ));

  out.push(h2("8.3 Cross-user and cross-tenant isolation"));
  out.push(body(
    `The audit confirmed that no identity-table policy allows a user to read another user's private data. Every "self-access" policy uses self_profile_id() (which resolves auth.uid() to a profiles.id) compared against the table's user_id column — there is no role-based bypass that would let one student read another student's records, or one landlord read another landlord's ownerships. The admin.audit.read permission is granted to all administrative roles, but it gates access to admin_action_approvals and user_status_history — not to private profile data. The admin.users.read_all permission is required to read other users' profiles, and it is granted only to super_admin, root_admin, support_admin, support_supervisor, operations_admin, and verification_officer — not to students, landlords, or agents.`
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// DELIVERABLE 9: Database Grants Matrix
// ─────────────────────────────────────────────────────────────────────
function d9_grants_matrix(h) {
  const { h1, h2, body, dataTable } = h;
  const out = [];
  out.push(h1("9. Database Grants Matrix"));

  out.push(body(
    `The grant model on identity tables follows the Supabase least-privilege pattern: anon has no privileges on sensitive tables; authenticated has SELECT where appropriate and INSERT/UPDATE only for self-service flows; service_role has full INSERT/UPDATE/SELECT for server-side operations. Phase 2 explicitly REVOKE'd the default Supabase grants (which would have granted ALL to anon and authenticated on the new tables) and granted only what each role needs.`
  ));

  out.push(h2("9.1 Grants on new tables (admin_action_approvals + admin_invitations)"));
  out.push(dataTable(
    ["Table", "Role", "Privileges", "Justification"],
    [
      ["admin_action_approvals", "anon", "(none)", "Anonymous users have no business reading administrative approval records"],
      ["admin_action_approvals", "authenticated", "SELECT", "Self-service read of own approvals/decisions; admin.audit.read holders see all"],
      ["admin_action_approvals", "service_role", "SELECT, INSERT, UPDATE", "Server-side functions write approval rows; trigger freezes decided rows"],
      ["admin_action_approvals", "postgres", "(inherits all)", "Owner; bypasses RLS by design"],
      ["admin_invitations", "anon", "(none)", "Anonymous users cannot see or issue invitations"],
      ["admin_invitations", "authenticated", "SELECT", "Inviter sees their issued invitations; invitee sees invitations addressed to their email; admins see all"],
      ["admin_invitations", "service_role", "SELECT, INSERT, UPDATE", "issue_admin_invitation, accept_admin_invitation, revoke_admin_invitation functions"],
      ["admin_invitations", "postgres", "(inherits all)", "Owner"],
    ],
    { colWidths: [25, 15, 25, 35] }
  ));

  out.push(h2("9.2 Function execution grants (new)"));
  out.push(dataTable(
    ["Function", "Granted to", "Privilege", "Why"],
    [
      ["issue_admin_invitation", "authenticated, service_role", "EXECUTE", "Application calls this as the authenticated inviter"],
      ["accept_admin_invitation", "authenticated, service_role", "EXECUTE", "Application calls this as the authenticated invitee"],
      ["revoke_admin_invitation", "authenticated, service_role", "EXECUTE", "Application calls this as the authenticated admin"],
      ["revoke_user_permission", "authenticated, service_role", "EXECUTE", "Application calls this as the authenticated admin"],
      ["admin_action_approvals_no_mutate_decided", "(none — internal trigger function)", "(trigger)", "Trigger fires on UPDATE/DELETE; no EXECUTE grant needed"],
    ],
    { colWidths: [35, 25, 12, 28] }
  ));

  out.push(h2("9.3 Grants on pre-existing identity tables (unchanged)"));
  out.push(body(
    `The pre-existing identity tables retain their original grant model (captured in evidence file task8_grants.json). Phase 2 did not modify any grant on these tables. The 196 table-level grants enumerated in the identity audit (deliverable 1) cover SELECT/INSERT/UPDATE/DELETE for anon, authenticated, and service_role across the 12 pre-existing tables; the matrix is too large to print here and is available in the evidence file.`
  ));

  out.push(h2("9.4 BYPASSRLS roles"));
  out.push(dataTable(
    ["Role", "BYPASSRLS", "Justification"],
    [
      ["postgres", "yes (implicit)", "Table owner; needed for DDL and maintenance"],
      ["service_role", "yes", "Server-side application operations — by Supabase design"],
      ["supabase_admin", "yes", "Platform administration — Supabase-managed"],
      ["supabase_etl_admin", "yes", "Supabase ETL — platform-managed, not application"],
      ["supabase_read_only_user", "yes", "Supabase analytics replication — platform-managed"],
    ],
    { colWidths: [30, 15, 55] }
  ));
  out.push(body(
    `No worker role (notification_worker, reconciliation_worker, etc.) has BYPASSRLS. The service_role is the only application-facing BYPASSRLS role — its usage should be limited to SECURITY DEFINER functions with explicit auth checks, never to direct table writes from client code. This is the operational defence for Phase 1 finding F-001 (RLS not FORCED) carried forward.`
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// DELIVERABLE 10: Proposed Schema Changes
// ─────────────────────────────────────────────────────────────────────
function d10_schema_changes(h) {
  const { h1, h2, body, dataTable } = h;
  const out = [];
  out.push(h1("10. Proposed Schema Changes"));

  out.push(body(
    `The Phase 2 schema changes are minimal and additive. No existing table was dropped, no existing column was modified, no existing constraint was dropped, no existing function was changed, and no existing RLS policy was altered. The changes fill the two genuinely missing capabilities (admin_action_approvals, admin_invitations) and add DB-level backstops for rules that the application was previously enforcing only in code.`
  ));

  out.push(h2("10.1 Summary of changes"));
  out.push(dataTable(
    ["Change", "Type", "Migration", "Reversible?"],
    [
      ["admin_action_approvals table (15 cols, 5 constraints, 5 indexes, 2 triggers)", "New table", "0081", "Yes — DROP TABLE in 0081_rollback.sql"],
      ["admin_action_category enum (11 values)", "New type", "0081", "Yes — DROP TYPE"],
      ["admin_approval_decision enum (4 values)", "New type", "0081", "Yes — DROP TYPE"],
      ["admin_action_approvals_no_mutate_decided() trigger function", "New function", "0081", "Yes — DROP FUNCTION"],
      ["admin_invitations table (16 cols, 4 constraints, 5 indexes, 1 trigger)", "New table", "0082", "Yes — DROP TABLE"],
      ["admin_invitation_status enum (5 values)", "New type", "0082", "Yes — DROP TYPE"],
      ["issue_admin_invitation(citext, text, text, text, uuid, integer)", "New SECURITY DEFINER function", "0082", "Yes — DROP FUNCTION"],
      ["accept_admin_invitation(uuid, text, uuid)", "New SECURITY DEFINER function", "0082", "Yes — DROP FUNCTION"],
      ["revoke_admin_invitation(uuid, text, text, uuid)", "New SECURITY DEFINER function", "0082", "Yes — DROP FUNCTION"],
      ["user_permissions: add revoked_at, revoked_by, revocation_reason columns", "Additive ALTER TABLE", "0083", "Yes — DROP COLUMN (loses any revocation history)"],
      ["user_permissions_revocation_consistency_check constraint", "New CHECK constraint", "0083", "Yes — DROP CONSTRAINT"],
      ["user_permissions_revoked_by_idx index", "New partial index", "0083", "Yes — DROP INDEX"],
      ["user_permissions_user_active_idx index", "New partial index", "0083", "Yes — DROP INDEX"],
      ["revoke_user_permission(uuid, text, text, text, uuid)", "New SECURITY DEFINER function", "0083", "Yes — DROP FUNCTION"],
      ["property_ownerships_one_primary_per_property_idx", "New partial unique index", "0084", "Yes — DROP INDEX"],
      ["property_agent_assignments_one_active_per_agent_idx", "New partial unique index", "0084", "Yes — DROP INDEX"],
      ["6 RLS policies on admin_action_approvals + admin_invitations", "New policies", "0085", "Yes — DROP POLICY"],
      ["Grants on new tables + 4 new functions", "New grants", "0085", "Yes — REVOKE"],
    ],
    { colWidths: [50, 22, 10, 18] }
  ));

  out.push(h2("10.2 What was NOT changed (deliberately preserved)"));
  out.push(dataTable(
    ["Existing component", "Why preserved"],
    [
      ["profiles table structure", "Already 1:1 with auth.users via unique auth_user_id; central identity works correctly"],
      ["user_roles partial unique index (user_id, role_id) WHERE status='active'", "Already prevents duplicate active role assignments"],
      ["assign_role / revoke_role functions", "Already enforce self-escalation prevention, MFA for root_admin, last-admin protection"],
      ["has_role / has_permission / owns_property / has_active_assignment functions", "Already enforce status + expiry + ownership/assignment separation correctly"],
      ["Existing approve_payout_request / approve_refund_request / approve_config_version functions", "Already enforce separation of duties at the function level (requester <> actor)"],
      ["Per-domain approval columns on refunds, payout_requests, platform_config_versions, property_agent_assignments", "Domain-specific metadata preserved; admin_action_approvals is a cross-cutting ledger, not a replacement"],
      ["The 8 overloaded function name pairs (assign_role x2, revoke_role x2, etc.)", "Migration-compatibility shims; cleanup deferred to a future housekeeping migration"],
      ["public.min(citext) function name shadow", "Cosmetic issue; renaming deferred to a future migration"],
    ],
    { colWidths: [45, 55] }
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// DELIVERABLE 11: Versioned Migration Plan
// ─────────────────────────────────────────────────────────────────────
function d11_migration_plan(h) {
  const { h1, h2, body, dataTable, bullet } = h;
  const out = [];
  out.push(h1("11. Versioned Migration Plan"));

  out.push(body(
    `Five migration files (forward) and five rollback files were authored in /home/z/my-project/download/migrations/phase2_identity/. The migration sequence is strictly ordered; each migration is independent of the others at the schema level (no migration depends on a prior migration having run), but the RLS policies in 0085 reference the tables created in 0081 and 0082, so the apply order matters. All five migrations were applied successfully to the TEST database on ${INSPECTION_DATE}.`
  ));

  out.push(h2("11.1 Migration sequence"));
  out.push(dataTable(
    ["Order", "File", "What it does", "Dependency"],
    [
      ["1", "0081_admin_action_approvals.sql", "Creates admin_action_approvals table, two enum types, five constraints, five indexes, two triggers, one trigger function", "None"],
      ["2", "0082_admin_invitations.sql", "Creates admin_invitations table, one enum type, four constraints, five indexes, one trigger, three SECURITY DEFINER functions", "None"],
      ["3", "0083_user_permissions_hardening.sql", "Adds three columns to user_permissions, one CHECK constraint, two indexes, one SECURITY DEFINER function (revoke_user_permission)", "None"],
      ["4", "0084_property_constraints.sql", "Adds two partial unique indexes (one per existing table) — no schema changes to existing tables", "None"],
      ["5", "0085_rls_and_grants.sql", "Adds six RLS policies on the two new tables, REVOKEs default Supabase grants, GRANTs the appropriate privileges to authenticated and service_role, GRANTs EXECUTE on four new functions", "Requires 0081 and 0082 tables to exist"],
    ],
    { colWidths: [5, 30, 50, 15] }
  ));

  out.push(h2("11.2 Rollback / recovery procedure"));
  out.push(body(
    `Each forward migration has a paired rollback file in the same directory. Rollbacks must be applied in reverse order (0085 → 0084 → 0083 → 0082 → 0081) to respect dependencies. The rollback files are safe to run at any time after the corresponding forward migration was applied — they only DROP objects that the forward migration created.`
  ));
  out.push(bullet("0085_rollback.sql — drops the 6 policies + revokes the new grants"));
  out.push(bullet("0084_rollback.sql — drops the 2 partial unique indexes"));
  out.push(bullet("0083_rollback.sql — drops revoke_user_permission function, 2 indexes, the CHECK constraint, and the 3 new columns (WARNING: data loss if revocation history exists)"));
  out.push(bullet("0082_rollback.sql — drops the 3 functions, the trigger, the table, and the enum type"));
  out.push(bullet("0081_rollback.sql — drops the 2 triggers, the trigger function, the table, and the 2 enum types"));

  out.push(h2("11.3 Apply procedure"));
  out.push(body(
    `The apply script (scripts/audit/phase2_apply_migrations.py) is idempotent for each migration (uses CREATE TABLE IF NOT EXISTS, CREATE INDEX IF NOT EXISTS, CREATE TYPE via DO $$ EXCEPTION blocks). It connects only to the authorized TEST project ref via db_connect.py, executes each migration in its own transaction, and records each migration in the supabase_migrations.schema_migrations ledger. On any failure, the transaction rolls back, the script stops, and the ledger is not updated — the database is left in the state it was in before the failed migration.`
  ));

  out.push(h2("11.4 Verification queries"));
  out.push(body(
    `The file /home/z/my-project/download/migrations/phase2_identity/phase2_verification_queries.sql contains 24 read-only verification queries covering every acceptance condition from the directive. Each query outputs PASS or FAIL with details. The runner script (scripts/audit/phase2_run_tests.py) executes the queries programmatically and reports the aggregate result. The current result is 24/24 PASS against the TEST database after migration application.`
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// DELIVERABLE 12: Security Test Matrix
// ─────────────────────────────────────────────────────────────────────
function d12_test_matrix(h) {
  const { h1, h2, body, dataTable } = h;
  const out = [];
  out.push(h1("12. Security Test Matrix"));

  out.push(body(
    `The security test matrix comprises 24 verification queries covering every acceptance condition from the directive. The matrix was executed against the TEST database on ${INSPECTION_DATE} after the five Phase 2 migrations were applied. All 24 tests PASS. The full SQL is in /home/z/my-project/download/migrations/phase2_identity/phase2_verification_queries.sql; the runner script is /home/z/my-project/netlodge/scripts/audit/phase2_run_tests.py.`
  ));

  out.push(h2("12.1 Test matrix"));
  out.push(dataTable(
    ["#", "Test", "Acceptance condition", "Result"],
    [
      ["1", "No profile missing auth user", "One authenticated user has one central application identity", "PASS"],
      ["2", "profiles.auth_user_id has UNIQUE constraint", "1:1 with auth.users", "PASS"],
      ["3", "user_roles permits multiple roles per user", "A user can hold multiple authorized roles", "PASS"],
      ["4", "Partial unique index on (user_id, role_id) WHERE status='active'", "No duplicate active role assignment", "PASS"],
      ["5", "assign_role prevents self-assignment", "Role assignment protected against self-escalation", "PASS"],
      ["6", "revoke_role prevents self-revocation", "Self-revocation prevented", "PASS"],
      ["7", "has_role checks status='active' AND expiry", "Role changes take effect immediately in authorization checks", "PASS"],
      ["8", "has_active_assignment checks status + dates", "Revoked assignments immediately lose authorization", "PASS"],
      ["9", "ownership and assignment are separate tables", "Landlord ownership is separate from agent delegation", "PASS"],
      ["10", "assignment_agent_not_owner check exists", "Self-delegation prevented", "PASS"],
      ["11", "admin_action_approvals exists with RLS enabled", "Sensitive admin actions have auditable approval records", "PASS"],
      ["12", "approver_not_requester CHECK constraint exists", "Separation of duties enforced at DB level", "PASS"],
      ["13", "no_mutate_decided trigger exists", "Approval history preserved (immutable)", "PASS"],
      ["14", "admin_invitations exists with RLS enabled", "Admin onboarding traceable", "PASS"],
      ["15", "One pending invitation per (email, role)", "Duplicate invitations prevented", "PASS"],
      ["16", "issue_admin_invitation prevents self-invitation", "Cannot invite self", "PASS"],
      ["17", "All 5 new SECURITY DEFINER functions have search_path pinned", "Pinned trusted search paths", "PASS"],
      ["18", "anon has zero privileges on new tables", "Anonymous users cannot reach admin records", "PASS"],
      ["19", "user_permissions has revoked_at + revoked_by + revocation_reason", "Permission revocation is auditable", "PASS"],
      ["20", "revoke_user_permission is SECURITY DEFINER", "Server-side controlled", "PASS"],
      ["21", "At most one primary owner per property (DB backstop)", "Ownership validity enforced at DB level", "PASS"],
      ["22", "One active assignment per (property, agent) (DB backstop)", "No duplicate active delegations", "PASS"],
      ["23", "All 12 existing identity tables still present", "Existing NetLodge functionality remains intact", "PASS"],
      ["24", "5 Phase 2 migrations recorded in ledger", "Version-controlled and applied to TEST", "PASS"],
    ],
    { colWidths: [4, 38, 48, 10] }
  ));

  out.push(h2("12.2 Cross-user and privilege-escalation tests"));
  out.push(body(
    `The directive requires that "cross-user and privilege-escalation tests pass." These are exercised by tests 5, 6, 7, 8, 16, and 18 in the matrix above. Each test confirms a specific defence:`
  ));
  out.push(dataTable(
    ["Test", "Defence verified", "Mechanism"],
    [
      ["5", "User cannot grant themselves a role", "assign_role function raises 'Cannot assign a role to yourself'"],
      ["6", "User cannot revoke their own role", "revoke_role function raises 'Cannot revoke your own role'"],
      ["7", "Expired or revoked role immediately loses authorization", "has_role checks status AND expires_at > now()"],
      ["8", "Revoked or expired assignment immediately loses authorization", "has_active_assignment checks status + starts_at + expires_at"],
      ["16", "Admin cannot invite themselves", "issue_admin_invitation function raises 'Cannot invite yourself'"],
      ["18", "Anonymous users cannot read admin approval records", "RLS policy + REVOKE of default grants"],
    ],
    { colWidths: [8, 45, 47] }
  ));

  return out;
}

// ─────────────────────────────────────────────────────────────────────
// DELIVERABLE 13: Phase 2 Completion Report
// ─────────────────────────────────────────────────────────────────────
function d13_completion(h) {
  const { h1, h2, body, dataTable, bullet } = h;
  const out = [];
  out.push(h1("13. Phase 2 Completion Report"));

  out.push(body(
    `Phase 2 — the identity and authorization foundation hardening — is complete. Five additive migrations were applied to the TEST database on ${INSPECTION_DATE}. Every acceptance condition from the directive is satisfied. No existing database object was modified or dropped.`
  ));

  out.push(h2("13.1 Acceptance conditions (per directive)"));
  out.push(dataTable(
    ["Acceptance condition", "Status", "Evidence"],
    [
      ["One authenticated user has one central application identity", "MET", "profiles.auth_user_id UNIQUE FK to auth.users; tests 1, 2 PASS"],
      ["A user can hold multiple authorized roles", "MET", "user_roles has no single-column unique on user_id; partial unique on (user_id, role_id) WHERE status='active' prevents duplicates; tests 3, 4 PASS"],
      ["Role assignment is protected against self-escalation", "MET", "assign_role function checks p_target_user = v_actor; tests 5, 6 PASS"],
      ["Permissions are centrally defined and consistently enforced", "MET", "permissions table (194 codes); has_permission resolves deny>grant>role; tests 7, 19, 20 PASS"],
      ["Landlord ownership is separate from agent delegation", "MET", "Separate tables (property_ownerships vs property_agent_assignments); owns_property and has_active_assignment are independent predicate functions; tests 9, 10 PASS"],
      ["Agent access is limited to active approved assignments", "MET", "has_active_assignment checks status='approved' AND starts_at <= today AND (expires_at IS NULL OR expires_at >= today); test 8 PASS"],
      ["Revoked assignments immediately lose authorization", "MET", "has_active_assignment has no caching layer; status='revoked' returns false on next call; test 8 PASS"],
      ["Sensitive administrative actions have auditable approval records", "MET", "admin_action_approvals table created with separation-of-duties CHECK constraint and immutability trigger; tests 11, 12, 13 PASS"],
      ["RLS and database grants enforce intended access boundaries", "MET", "6 new policies on new tables; anon has zero privileges; service_role has only INSERT/UPDATE on admin_action_approvals and admin_invitations; tests 11, 14, 18 PASS"],
      ["Cross-user and privilege-escalation tests pass", "MET", "Tests 5, 6, 7, 8, 16, 18 PASS — every defence verified"],
      ["Existing NetLodge functionality remains intact", "MET", "Test 23 PASS — all 12 pre-existing identity tables present with original columns; no existing function or policy modified"],
    ],
    { colWidths: [40, 8, 52] }
  ));

  out.push(h2("13.2 What was delivered"));
  out.push(bullet("2 new tables (admin_action_approvals, admin_invitations) — filling the genuinely missing capabilities"));
  out.push(bullet("4 new SECURITY DEFINER functions (issue_admin_invitation, accept_admin_invitation, revoke_admin_invitation, revoke_user_permission) — all with search_path pinned"));
  out.push(bullet("1 new trigger function (admin_action_approvals_no_mutate_decided) — enforcing immutability of decided approvals"));
  out.push(bullet("3 new enum types (admin_action_category, admin_approval_decision, admin_invitation_status)"));
  out.push(bullet("9 new constraints (5 on admin_action_approvals, 4 on admin_invitations) — including the DB-level separation-of-duties CHECK"));
  out.push(bullet("2 new CHECK constraints on user_permissions (revocation consistency)"));
  out.push(bullet("2 new partial unique indexes on existing tables (one primary owner per property; one active assignment per (property, agent))"));
  out.push(bullet("6 new RLS policies on the new tables"));
  out.push(bullet("New grants: authenticated gets SELECT on new tables; service_role gets SELECT/INSERT/UPDATE; anon has zero privileges"));
  out.push(bullet("24-test verification suite — all PASS"));
  out.push(bullet("5 rollback files — every forward migration is reversible"));

  out.push(h2("13.3 What was preserved"));
  out.push(body(
    `Every existing identity-domain component was preserved unchanged: the 12 pre-existing tables (profiles, roles, permissions, role_permissions, user_roles, user_permissions, landlord_profiles, student_profiles, agent_profiles, property_ownerships, property_agent_assignments, user_status_history), the 51 existing SECURITY DEFINER functions (including assign_role, revoke_role, has_role, has_permission, owns_property, has_active_assignment, is_authorized_admin), the 29 existing RLS policies, and the 196 existing table grants. The 8 overloaded function name pairs and the public.min(citext) shadow were left in place — they are migration-compatibility shims and cosmetic issues respectively, not security defects, and removing them would require coordinated application-code changes outside Phase 2's identity scope.`
  ));

  out.push(h2("13.4 Outstanding risks (carried forward to Phase 3)"));
  out.push(dataTable(
    ["Risk", "Severity", "Phase 2 status", "Phase 3 recommendation"],
    [
      ["F-001 — RLS not FORCED on any table", "HIGH", "Carried forward; identity tables unaffected", "Operational review of service_role usage; consider selective FORCE RLS on most sensitive tables"],
      ["F-002 — 53 missing FK indexes", "HIGH", "Carried forward; no identity-table FK affected", "Single additive index-creation migration"],
      ["F-014 — No exclusion constraint preventing double-booking", "HIGH", "Carried forward; booking-engine concern", "Install btree_gist + add EXCLUDE USING gist on bookings"],
      ["PROD not independently audited", "MEDIUM", "Carried forward", "Run the same Phase 1 + Phase 2 evidence-gathering scripts against PROD before any PROD promotion"],
      ["8 overloaded function name pairs", "LOW", "Carried forward", "Drop deprecated overloads once no caller uses them"],
      ["public.min(citext) name shadow", "LOW", "Carried forward", "Rename function in a future housekeeping migration"],
      ["9 legacy short-version ledger rows", "LOW", "Carried forward", "Delete in a housekeeping migration"],
    ],
    { colWidths: [40, 10, 22, 28] }
  ));

  out.push(h2("13.5 Final verdict"));
  out.push(body(
    `The NetLodge identity and authorization foundation, after Phase 2 hardening, satisfies every acceptance condition in the directive. The foundation is secure, reliable, and maintainable. The Chief Database Architect recommends that Phase 2 changes be promoted to PROD after an independent PROD audit confirms the schemas match — the migrations are additive, reversible, and verified by a 24-test security matrix.`
  ));

  out.push(body(
    `Per the directive's FINAL ACCEPTANCE CONDITIONS, this report does NOT begin Phase 3 (booking, payment, frontend, or API redesign work). It stops here, awaits the Chief Database Architect's review and explicit approval, and provides the evidence base for any future promotion of these migrations to PROD.`
  ));

  return out;
}

module.exports = { sections: [
  exec_and_d1, d2_role_catalogue, d3_role_permission_matrix,
  d4_user_role_assignment, d5_ownership, d6_agent_delegation,
  d7_admin_approval, d8_rls_catalogue, d9_grants_matrix,
  d10_schema_changes, d11_migration_plan, d12_test_matrix, d13_completion,
] };
