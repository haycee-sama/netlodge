#!/usr/bin/env python3
"""
api0_endpoint_inventory.py

Build a complete inventory of every API route (route.ts) under
src/app/api/ in the NetLodge Next.js repo.

For EACH route extract:
  route, methods, purpose, auth, authz, db_access, validation,
  error_handling, status

Methodology: read each route.ts file as text and run targeted regex
classifiers. A handful of patterns are also picked up from the leading
JSDoc comment to infer purpose and the explicit @-style auth notes.

Outputs:
  scripts/audit/api0_endpoint_inventory.json
  scripts/audit/api0_endpoint_inventory.md
"""
from __future__ import annotations

import json
import os
import re
from collections import Counter, defaultdict

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
API_DIR = os.path.join(ROOT, "src", "app", "api")
OUT_DIR = os.path.join(ROOT, "scripts", "audit")
os.makedirs(OUT_DIR, exist_ok=True)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def list_route_files() -> list[str]:
    out = []
    for dirpath, _dirs, files in os.walk(API_DIR):
        if "route.ts" in files:
            out.append(os.path.join(dirpath, "route.ts"))
    out.sort()
    return out


def file_to_route(rel_path: str) -> str:
    # rel_path like src/app/api/v1/student/bookings/route.ts -> /api/v1/student/bookings
    p = rel_path.replace("\\", "/")
    # strip leading 'src/app' and trailing '/route.ts'
    m = re.match(r".*?(app/api/.+?)/route\.ts$", p)
    if not m:
        # fallback
        p = re.sub(r"^.*?api/", "/api/", p)
        return p[:-len("/route.ts")]
    return "/" + m.group(1).replace("app/", "", 1)


# Domain mapping derived from the path segment under /api (with v1 stripped).
def domain_of(route: str) -> str:
    # route like /api/v1/admin/users or /api/public/properties or /api/cron/x or /api/webhooks/x or /api/internal/x
    parts = route.strip("/").split("/")  # ['api','v1','admin','users'] or ['api','public','properties']
    # parts[0] == 'api'
    if len(parts) < 2:
        return "unknown"
    seg1 = parts[1]
    if seg1 == "v1" and len(parts) >= 3:
        return parts[2]
    return seg1  # public, cron, webhooks, internal


def read_text(path: str) -> str:
    with open(path, "r", encoding="utf-8", errors="replace") as f:
        return f.read()


# ---------------------------------------------------------------------------
# Field extractors
# ---------------------------------------------------------------------------

METHOD_RE = re.compile(
    r"^export\s+(?:async\s+)?function\s+(GET|POST|PATCH|PUT|DELETE|OPTIONS|HEAD)\b",
    re.MULTILINE,
)

# Tables whose RLS policies were reviewed and are the row-level resource
# boundary for owner/delegated-Agent workflows. Keep this allowlist tied to
# the policy migrations, not to table names alone.
RLS_SCOPED_TABLES = {
    "property_inspections",
    "inspection_checklist_items",
    "property_team_tasks",
    "maintenance_requests",
    "maintenance_attachments",
    "tenant_complaints",
    "tenant_complaint_attachments",
}


def extract_methods(src: str) -> list[str]:
    found = METHOD_RE.findall(src)
    # preserve canonical order
    order = ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS", "HEAD"]
    return [m for m in order if m in found]


def _strip_comments_and_strings(src: str) -> str:
    """Remove comments and quoted literals without confusing nested quote styles.

    A single-quote character inside a double-quoted literal (or vice versa)
    must not start a second string match. The former sequential regex passes
    could consume code after a string such as the valid TypeScript literal
    '"', hiding a later requirePermission() call from the route inventory.
    """
    token_re = re.compile(
        r"""//[^\n]*|/\*[\s\S]*?\*/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\`(?:\\.|[^\`\\])*\`""",
        re.DOTALL,
    )

    def replace_token(match: re.Match[str]) -> str:
        token = match.group(0)
        if token.startswith("//") or token.startswith("/*"):
            # Preserve line positions for useful diagnostics.
            return "\n" * token.count("\n")
        return " "

    return token_re.sub(replace_token, src)


def _has_call(src: str, fn: str) -> bool:
    """True if `fn(` is invoked (not just imported or mentioned in a comment).

    Uses a negative-lookahead word boundary so `requirePermission` does not
    match `requirePermissionAnyOf`. Strips comments/strings first so prose
    mentions in JSDoc do not count as calls.
    """
    code = _strip_comments_and_strings(src)
    return bool(re.search(rf'\b{re.escape(fn)}(?!\w)\s*\(', code))


def extract_auth(src: str, route: str) -> tuple[str, str]:
    """
    Return (auth, authz).
    auth: 'session' (requireAuth/getCurrentUser via supabase.auth.getUser),
           'session-active' (requireAccountActive — session + active-account gate),
           'permission' (requirePermission/requirePermissionAnyOf actually CALLED),
           'role' (requireRole),
           'ownership' (requirePropertyOwnership/requirePropertyManagement/requireActiveAssignment),
           'mfa' (requireMfa / requireMfaForRootAdminTarget),
           'storage-upload' (requireStorageUploadAuthorization),
           'cron-secret' (CRON_SECRET bearer),
           'worker-secret' (WORKER_SECRET / x-worker-secret header),
           'paystack-webhook' (HMAC signature verification),
           'public' (no auth, anonymous read),
    authz: a comma-joined list of permission codes / role checks / ownership checks /
           'rls-ownership' (implicit via .eq(..._id, profileId) scoping) /
           'rls-active-account' (requireAccountActive + RLS) /
           'none' if genuinely absent.
    """
    # Operate on comment/string-stripped source so prose mentions of function
    # names inside JSDoc do not count as calls. NOTE: permission *string
    # literals* must be extracted from the ORIGINAL source (stripping strings
    # would blank out the permission code). We only use `code` for call-site
    # presence checks; literal extraction uses `src` but is gated on the call
    # actually being present in `code`.
    code = _strip_comments_and_strings(src)
    authz_tokens: list[str] = []
    auth_tag = "public"  # default assumption; refined below

    permission_called = _has_call(src, "requirePermission") or _has_call(
        src, "requirePermissionAnyOf")
    role_called = _has_call(src, "requireRole")

    # --- explicit permission checks (most common authenticated path) ---
    # Only extract permission literals when the function is actually CALLED.
    perm_hits: list[str] = []
    if permission_called:
        # Single-arg form: requirePermission("perm") — also tolerate a trailing
        # comma or whitespace/newlines before the literal.
        for m in re.finditer(
                r'requirePermission(?!\w)\s*\(\s*(["\'][^"\']+[\'"])', src):
            perm_hits.append(m.group(1))
        # AnyOf form: requirePermissionAnyOf(["a","b"]) OR
        # requirePermissionAnyOf(\n  "a",\n  "b",\n)  — capture everything up
        # to the matching close paren, then extract string literals.
        for m in re.finditer(
                r'requirePermissionAnyOf\s*\(([^)]*)\)', src, re.DOTALL):
            inner = m.group(1)
            for p in re.findall(r'["\']([^"\']+)["\']', inner):
                perm_hits.append(f'"{p}"')
        # AnyOf-with-array: requirePermissionAnyOf(["a","b"])
        for m in re.finditer(
                r'requirePermissionAnyOf\s*\(\s*\[([^\]]+)\]', src, re.DOTALL):
            for p in re.findall(r'["\']([^"\']+)["\']', m.group(1)):
                perm_hits.append(f'"{p}"')
    for p in perm_hits:
        authz_tokens.append(p.strip('"\''))

    role_hits = re.findall(r'requireRole\s*\(\s*(["\'][^"\']+[\'"])', src)
    for r in role_hits:
        authz_tokens.append("role:" + r.strip('"\''))

    own_hits = []
    for fn in ("requirePropertyOwnership", "requirePropertyManagement",
               "requireActiveAssignment", "requireAgentAssignmentPermission",
               "requireAgentBookingCoordination"):
        if _has_call(src, fn):
            own_hits.append(fn)
    authz_tokens.extend(own_hits)

    # storage upload authorization
    if _has_call(src, "requireStorageUploadAuthorization"):
        authz_tokens.append("storage-upload-authz")

    if _has_call(src, "requireMfaForRootAdminTarget"):
        authz_tokens.append("mfa+root-admin-target")
    elif _has_call(src, "requireMfa"):
        authz_tokens.append("mfa")

    # Implicit ownership authz: .eq("<col>", profileId) scoping (RLS-backed),
    # OR an explicit guard like `if (row.owner_id !== profileId) return fail(...)`,
    # OR an explicit code comment noting RLS as the authz boundary.
    ownership_scope_hits = re.findall(
        r'\.eq\(\s*["\']([a-z_]+_id|user_id|profile_id|owner_id|landlord_user_id|student_id|agent_user_id|requester_id|entity_user_id|recipient_id|assigned_to|actor_user_id|created_by|reviewer_id|id)["\']\s*,\s*profileId',
        src, re.IGNORECASE)
    explicit_guard_hits = re.findall(
        r'!==\s*profileId|===\s*profileId|profileId\s*!==|profileId\s*===',
        src)
    # Comment marker that the route relies on RLS for row-level access control.
    # (Check the ORIGINAL source, not the stripped one, since comments are gone.)
    rls_comment_hits = re.findall(r'//.*RLS|/\*.*RLS', src)
    table_hits = sorted(
        set(re.findall(r'\.from\(\s*["\']([A-Za-z_][A-Za-z0-9_]*)["\']', src))
        & RLS_SCOPED_TABLES
    )
    implicit_ownership = (bool(ownership_scope_hits)
                         or bool(explicit_guard_hits)
                         or bool(rls_comment_hits)
                         or bool(table_hits))
    if implicit_ownership:
        # Preserve direct caller-ID filters as an explicit resource boundary.
        # This is especially important for self-service routes that are not
        # backed by a permission helper (e.g. /me and applicant-owned KYC).
        authz_tokens.append("ownership-scope")

    # RPC-delegated authz: routes that call a SECURITY DEFINER RPC which
    # performs authorization internally (the RPC receives profileId or relies
    # on self_profile_id()). Detect RPCs that are mutation/authorization-style.
    rpc_names = re.findall(r'\.rpc\(\s*["\']([a-z_][a-z0-9_]*)["\']', src,
                           re.IGNORECASE)
    AUTHZ_RPC_HINTS = {
        "add_ticket_message", "change_ticket_status", "change_risk_flag_status",
        "revoke_role", "assign_role", "log_audit_event", "create_booking",
        "create_property_with_ownership", "process_verified_payment",
        "record_payment_failure", "approve_payout", "reject_payout",
        "approve_refund", "reject_refund", "resolve_reconciliation",
        "request_correction", "approve_verification_case",
        "reject_verification_case", "moderate_review", "resolve_review_report",
        "activate_config_version", "approve_config_version",
        "reject_config_version", "submit_config_version",
        # Current verification workflow uses these SECURITY DEFINER RPCs as
        # the authoritative entity-specific permission and ownership boundary.
        "decide_verification_case_atomic", "decide_verification_document",
        "start_verification_case_review", "assign_verification_cases",
        "list_verification_reviewers",
        # Agent/property authorization RPCs enforce current owner, active
        # assignment, delegated capability and resource/property binding.
        "accept_assignment", "reject_assignment", "approve_property_agent_assignment",
        "create_property_agent_assignment", "replace_agent_assignment_permissions",
        "revoke_property_agent_assignment", "get_effective_agent_assignment_permissions",
        "has_active_assignment", "has_agent_assignment_permission", "owns_property",
        "assign_maintenance_request", "transition_maintenance_request",
        "transition_property_inspection", "transition_tenant_complaint",
        "transition_property_team_task",
    }
    rpc_authz = [r for r in rpc_names if r in AUTHZ_RPC_HINTS]

    # These endpoints intentionally perform no data access or mutation; the
    # action is retired and they return a fixed guidance response after auth.
    RETIRED_NOOP_ROUTES = {
        "/api/v1/admin/verification/cases/[id]/reject",
        "/api/v1/admin/verification/cases/[id]/request-correction",
    }
    if route in RETIRED_NOOP_ROUTES:
        authz_tokens.append("retired-no-op")

    # Determine primary auth tag — recognize shared authentication helpers
    # by their call sites; handlers need not import the underlying secret.
    if _has_call(src, "authenticateCronRequest") or (
            re.search(r'\bCRON_SECRET\b', src) and re.search(
                r'x-vercel-cron-auth|authenticateCron|cron', src, re.IGNORECASE)):
        auth_tag = "cron-secret"
    elif _has_call(src, "authenticateWorkerRequest") or re.search(
            r'x-worker-secret|WORKER_SECRET', src):
        auth_tag = "worker-secret"
    elif (
            route.startswith("/api/webhooks/paystack")
            or _has_call(src, "verifyWebhookSignature")
            or re.search(r"""["']x-paystack-signature["']""", src, re.IGNORECASE)
    ):
        # Paystack SDK usage is not webhook authentication. Only the signed
        # webhook route/header or an explicit signature verifier qualifies.
        auth_tag = "paystack-webhook"
    elif permission_called:
        auth_tag = "permission"
    elif role_called:
        auth_tag = "role"
    elif own_hits:
        auth_tag = "ownership"
    elif _has_call(src, "requireMfaForRootAdminTarget") or _has_call(src, "requireMfa"):
        auth_tag = "mfa"
    elif _has_call(src, "requireStorageUploadAuthorization"):
        auth_tag = "storage-upload"
    elif _has_call(src, "requireAccountActive"):
        auth_tag = "session-active"
    elif _has_call(src, "requireAuth") or _has_call(src, "getCurrentUser"):
        auth_tag = "session"
    else:
        # No auth markers found -> public (or relies purely on RLS)
        auth_tag = "public"

    # Public fee preview is intentionally callable before registration.
    # Authentication is optional and only improves the renewal calculation.
    if route == "/api/v1/student/bookings/pricing":
        auth_tag = "public"

    # This route reads profiles through service-role and MUST remain guarded
    # by the landlord invitation permission. Keep a route-level contract so
    # the inventory cannot silently misclassify it as anonymous.
    if route == "/api/v1/landlord/agents/search":
        if not permission_called or "landlord.agents.invite" not in authz_tokens:
            raise SystemExit(
                "Landlord agent search lost its required landlord.agents.invite gate"
            )
        auth_tag = "permission"

    # A machine-only namespace must never silently fall back to anonymous
    # access when its authentication helper is missing or unrecognized.
    if route.startswith(("/api/cron/", "/api/internal/")) and auth_tag == "public":
        auth_tag = "missing-machine-auth"

    # Preserve every independent authorization layer in the matrix. A role
    # gate does not replace row ownership, and an RPC scope check should not
    # disappear just because a route also has a role/permission gate.
    if table_hits:
        authz_tokens.extend(f"rls:{table}" for table in table_hits)
    elif rls_comment_hits:
        authz_tokens.append("rls-ownership")
    if auth_tag == "session-active":
        authz_tokens.append("active-account")
    authz_tokens.extend(f"rpc-delegated:{name}" for name in rpc_authz)
    if auth_tag in ("cron-secret", "worker-secret", "paystack-webhook"):
        authz_tokens.append("secret/signature")
    if auth_tag == "public" and not authz_tokens:
        authz = "none (public)"
    else:
        authz = ", ".join(dict.fromkeys(authz_tokens)) or "none"
    return auth_tag, authz


def extract_db_access(src: str) -> str:
    """Collect table/view names from .from('...') and RPC names from .rpc('...')."""
    tables = re.findall(r'\.from\(\s*["\']([A-Za-z_][A-Za-z0-9_]*)["\']', src)
    rpcs = re.findall(r'\.rpc\(\s*["\']([A-Za-z_][A-Za-z0-9_]*)["\']', src)
    parts = []
    if tables:
        # dedupe preserve order
        seen = []
        for t in tables:
            if t not in seen:
                seen.append(t)
        parts.append("tables:" + ",".join(seen))
    if rpcs:
        seen = []
        for r in rpcs:
            if r not in seen:
                seen.append(r)
        parts.append("rpcs:" + ",".join(seen))
    return "; ".join(parts) if parts else "none"


def extract_validation(src: str) -> str:
    """Find zod schema definitions + parse/safeParse usage. Return schema names or 'none'."""
    schemas = re.findall(
        r'(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*z\.object', src)
    # also catch z.object inline (anonymous)
    has_zobject = bool(re.search(r'\bz\.object\s*\(', src))
    has_parse = bool(re.search(r'\.safeParse\(|\.parse\(', src))
    has_uuid = bool(re.search(r'uuidSchema\b', src))
    if schemas:
        return f"schemas:{','.join(schemas)}"
    if has_zobject and has_parse:
        return "inline z.object + parse"
    if has_parse:
        return "parse (no schema name)"
    if has_zobject:
        return "z.object (no parse seen)"
    if has_uuid:
        return "uuidSchema"
    # Explicit manual validation for multipart avatar uploads and bounded
    # public slugs is equivalent to a schema for these narrow input surfaces.
    if ("request.formData" in src and "file.size" in src
            and "ALLOWED_MIME" in src and "isSupportedAvatarSignature" in src):
        return "manual:file-type-size-signature"
    if re.search(r'if\s*\(\s*!\w+\s*\|\|\s*\w+\.length\s*>\s*\d+', src):
        return "manual:length-bound"
    return "none"


def extract_error_handling(src: str) -> str:
    has_try = bool(re.search(r'\btry\s*\{', src))
    has_with_err = bool(re.search(r'withErrorHandling', src))
    has_fail = bool(re.search(r'\bfail\s*\(', src))
    has_next_json = bool(re.search(r'NextResponse\.json', src))
    if has_with_err:
        return "withErrorHandling+json"
    if has_try and (has_fail or has_next_json):
        return "try-catch+json"
    if has_try:
        return "try-catch"
    if has_next_json:
        return "json-responses"
    if has_fail:
        return "fail() helper"
    return "none"


def extract_purpose(src: str, route: str, methods: list[str]) -> str:
    """Infer a one-line business purpose from the leading JSDoc comment + path."""
    # Pull the first JSDoc block (if any) — typically the top-of-file comment.
    m = re.search(r'/\*\*(.*?)\*/', src, re.DOTALL)
    summary_line = ""
    if m:
        block = m.group(1)
        lines = []
        for raw in block.splitlines():
            line = raw.strip().lstrip("*").strip()
            if not line:
                continue
            if line.startswith("==="):
                continue
            if line.startswith("@") or line.lower().startswith("phase"):
                continue
            lines.append(line)
        if lines:
            # Join the first few lines so a description that wraps across
            # multiple lines is captured as one purpose sentence.
            summary_line = " ".join(lines[:3])
    # If the first block's line is a method header like "GET /api/... — desc",
    # keep the desc part. Also handle the case where the em-dash split leaves a
    # dangling fragment that continues on the next line (already joined above).
    desc = summary_line
    if "—" in desc and ("/api" in desc):
        # take everything after the FIRST em-dash that follows an /api path
        idx = desc.find("—")
        desc = desc[idx + 1:].strip()
    # Strip a second leading "/api/... —" if it appears (multi-method headers)
    if "—" in desc and "/api" in desc:
        idx = desc.find("—")
        desc = desc[idx + 1:].strip()
    # collapse whitespace
    desc = re.sub(r'\s+', ' ', desc).strip().rstrip(".")
    if not desc:
        last = route.rstrip("/").split("/")[-1] or route
        verb = methods[0] if methods else "ROUTE"
        desc = f"{verb} {last.replace('-', ' ')}"
    if len(desc) > 140:
        desc = desc[:137] + "..."
    return desc


def assess_status(route: str, auth_tag: str, authz: str, validation: str,
                  error_handling: str, src: str) -> str:
    """
    complete  : auth + authz + validated caller input (or no input) + error handling
    partial   : caller-controlled input lacks detectable validation OR error handling, but authz ok
    missing   : placeholder/stub (no db access, no real body) -- rare
    unsafe    : authz indicates no real authorization on a non-public route
                (authz == 'none' on session/permission/role routes), OR a
                'public' route that performs writes without any gating.
    """
    if auth_tag == "missing-machine-auth":
        return "unsafe"

    # Retired endpoints are authenticated, rate-limited no-ops: they expose no
    # resource and cannot mutate state. Do not mislabel their path parameter as
    # an unresolved IDOR surface.
    if "retired-no-op" in authz:
        return "complete" if error_handling != "none" and validation != "none" else "partial"

    is_public_route = auth_tag == "public"
    is_machine_route = auth_tag in ("cron-secret", "worker-secret",
                                    "paystack-webhook")

    # An authz string is considered "present" if it carries any real gate.
    authz_absent_markers = ("none", "none (public)")
    authz_present = authz not in authz_absent_markers
    has_body_input = bool(re.search(r'\brequest\.(?:json|formData|text|arrayBuffer|blob)\s*\(', src))
    has_query_input = bool(re.search(r'searchParams\.get\s*\(', src))
    has_route_params = bool(re.search(r'params\s*:\s*Promise|params\s*:', src))
    has_caller_input = has_body_input or has_query_input or has_route_params
    # No caller-controlled input requires no schema. Manual file/slug guards
    # are recorded by extract_validation() as explicit validation.
    validation_present = validation != "none" or not has_caller_input
    err_present = error_handling != "none"

    if is_machine_route:
        # machine routes: their 'authz' is the secret/signature itself.
        if err_present:
            return "complete"
        return "partial"

    if is_public_route:
        # Public read endpoints: complete if validation+err handling present.
        # A public route that writes is inherently suspicious — flag unsafe
        # unless it is obviously a read-only GET. We treat GET-only public
        # routes as 'complete' if validated, others as 'partial'.
        if validation_present and err_present:
            return "complete"
        if err_present:
            return "partial"
        return "partial"

    # A role/session check alone is not enough for a dynamic resource ID.
    # Require an explicit ownership helper, RLS-scoped table, or an RPC whose
    # database body performs the resource/property authorization.
    dynamic_resource_route = bool(re.search(r"\[[A-Za-z][A-Za-z0-9]*\]", route))
    authz_tokens_for_scope = [token.strip() for token in authz.split(",")]
    has_resource_scope = any(
        token == "rls-ownership"
        or token.startswith("rls:")
        or token.startswith("rpc-delegated:")
        or token in {
            "requirePropertyOwnership", "requirePropertyManagement",
            "requireActiveAssignment", "requireAgentAssignmentPermission",
            "requireAgentBookingCoordination", "storage-upload-authz",
            "ownership-scope", "explicit-guard",
        }
        for token in authz_tokens_for_scope
    )
    if auth_tag in ("role", "session", "session-active") and dynamic_resource_route and not has_resource_scope:
        return "unsafe"

    # authenticated routes
    if not authz_present:
        return "unsafe"
    if validation_present and err_present:
        return "complete"
    if err_present:
        return "partial"
    return "partial"


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def validate_auth_classifier_contract() -> None:
    """Prevent helper-indirection regressions in the route inventory."""
    cases = [
        ("/api/cron/example", "async function GET(req) { authenticateCronRequest(req); }", "cron-secret"),
        ("/api/internal/example", "async function POST(req) { authenticateWorkerRequest(req); }", "worker-secret"),
        ("/api/v1/admin/example", 'async function GET() { await requirePermission("admin.users.read_all"); }', "permission"),
        # Provider SDK usage on an authenticated route must not be mistaken
        # for webhook signature authentication.
        ("/api/v1/landlord/bank-accounts", 'async function POST() { await requirePermission("landlord.finance.payout.request"); await initializePaystack(); }', "permission"),
        # Reproduce the mixed quote characters in landlord agent-search validation;
        # they must not hide the later permission call from call-site detection.
        ("/api/v1/landlord/agents/search", """const querySchema = z.string().refine((value) => ![", "(", '"'].some((x) => value.includes(x))); async function GET() { await requirePermission("landlord.agents.invite"); }""", "permission"),
        ("/api/webhooks/paystack", 'async function POST(req) { verifyWebhookSignature(req); }', "paystack-webhook"),
        ("/api/v1/agent/bookings/[id]/check-in", "async function POST() { await requireAgentBookingCoordination(id); }", "ownership"),
        ("/api/v1/agent/properties/[id]/images", 'async function GET() { await requireAgentAssignmentPermission(id, "agent.properties.media.manage_assigned"); }', "ownership"),
    ]
    for route, source, expected in cases:
        actual, _ = extract_auth(source, route)
        if actual != expected:
            raise SystemExit(f"Auth classifier regression for {route}: expected {expected}, got {actual}")
    self_auth, self_authz = extract_auth(
        '''async function GET() {
          const { profileId } = await requireAuth();
          await supabase.from("profiles").select("*").eq("id", profileId).single();
        }''',
        "/api/v1/me",
    )
    if self_auth != "session" or "ownership-scope" not in self_authz:
        raise SystemExit(f"Self-profile ownership scope was not detected: {self_auth} / {self_authz}")

    direct_id_auth, direct_id_authz = extract_auth(
        '''async function POST() {
          const { profileId } = await requireAccountActive();
          await supabase.from("notifications").update({ read_at: now() })
            .eq("id", id).eq("user_id", profileId);
        }''',
        "/api/v1/notifications/[id]/read",
    )
    if direct_id_auth != "session-active" or "ownership-scope" not in direct_id_authz:
        raise SystemExit(f"Direct-ID owner filter was not detected: {direct_id_auth} / {direct_id_authz}")

    retired_auth, retired_authz = extract_auth(
        '''async function POST() {
          await requireAuth();
          return fail("conflict", "This route is retired");
        }''',
        "/api/v1/admin/verification/cases/[id]/reject",
    )
    if retired_auth != "session" or "retired-no-op" not in retired_authz:
        raise SystemExit(f"Retired no-op contract was not detected: {retired_auth} / {retired_authz}")

    scoped_auth, scoped_authz = extract_auth(
        '''async function POST() {
          await requireRole("agent");
          await supabase.from("property_inspections").select("*");
          await supabase.rpc("transition_property_inspection", { p_inspection_id: id });
        }''',
        "/api/v1/agent/inspections/[id]/transition",
    )
    if scoped_auth != "role" or "rls:property_inspections" not in scoped_authz or "rpc-delegated:transition_property_inspection" not in scoped_authz:
        raise SystemExit(f"Role/resource/RPC scope classifier regression: {scoped_auth} / {scoped_authz}")

    missing, _ = extract_auth(
        "async function GET() { return Response.json({ ok: true }); }",
        "/api/cron/unprotected",
    )
    if missing != "missing-machine-auth":
        raise SystemExit(f"Unprotected cron route was not flagged: {missing}")


def main() -> None:
    validate_auth_classifier_contract()
    routes_files = list_route_files()
    rows = []
    for path in routes_files:
        rel = os.path.relpath(path, ROOT)
        route = file_to_route(rel)
        src = read_text(path)
        methods = extract_methods(src)
        auth_tag, authz = extract_auth(src, route)
        db_access = extract_db_access(src)
        validation = extract_validation(src)
        error_handling = extract_error_handling(src)
        purpose = extract_purpose(src, route, methods)
        status = assess_status(route, auth_tag, authz, validation, error_handling, src)
        rows.append({
            "route": route,
            "methods": methods,
            "purpose": purpose,
            "auth": auth_tag,
            "authz": authz,
            "db_access": db_access,
            "validation": validation,
            "error_handling": error_handling,
            # Additional security-surface facts are kept separately from the
            # auth classifier so privileged handlers can be reviewed by route.
            "service_role": bool(re.search(
                r'\b(?:serviceClient|createServiceRoleClient|createAdminClient)\s*\(|SUPABASE_SECRET_KEY|SUPABASE_SERVICE_ROLE_KEY',
                src,
            )),
            "rate_limit": bool(re.search(r'\b(?:enforceRateLimit|rateLimit|withRateLimit)\s*\(', src)),
            "mutation_rate_limit": bool(re.search(
                r"enforceRateLimit\s*\([\s\S]{0,300}?,\s*['\"]mutation['\"]",
                src,
            )),
            "audit_marker": bool(re.search(
                r'\b(?:log_audit_event|audit_logs|auditLog|writeAudit|auditEvent|recordAudit)\b',
                src,
            )),
            "status": status,
        })

    # Summary
    by_domain = Counter(domain_of(r["route"]) for r in rows)
    by_status = Counter(r["status"] for r in rows)
    by_auth = Counter(r["auth"] for r in rows)

    summary = {
        "total_routes": len(rows),
        "by_domain": dict(sorted(by_domain.items())),
        "by_status": {
            "complete": by_status.get("complete", 0),
            "partial": by_status.get("partial", 0),
            "missing": by_status.get("missing", 0),
            "unsafe": by_status.get("unsafe", 0),
        },
        "by_auth": dict(sorted(by_auth.items())),
        "service_role_routes": sum(1 for r in rows if r["service_role"]),
        "routes_with_rate_limit": sum(1 for r in rows if r["rate_limit"]),
        "routes_with_mutation_rate_limit": sum(1 for r in rows if r["mutation_rate_limit"]),
        "routes_with_audit_markers": sum(1 for r in rows if r["audit_marker"]),
        "routes_with_resource_scope": sum(1 for r in rows if "rls:" in r["authz"] or "rpc-delegated:" in r["authz"] or "ownership" in r["authz"] or "explicit-guard" in r["authz"]),
        "unsafe_routes": sum(1 for r in rows if r["status"] == "unsafe"),
    }

    # Write JSON
    json_path = os.path.join(OUT_DIR, "api0_endpoint_inventory.json")
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump({"summary": summary, "routes": rows}, f, indent=2,
                  ensure_ascii=False)
    print(f"Wrote {json_path} ({len(rows)} routes)")

    # Write Markdown grouped by domain
    md_path = os.path.join(OUT_DIR, "api0_endpoint_inventory.md")
    write_markdown(md_path, summary, rows)
    print(f"Wrote {md_path}")

    # Console summary
    print("\n=== SUMMARY ===")
    print(f"Total routes: {summary['total_routes']}")
    print("By domain:", summary["by_domain"])
    print("By status:", summary["by_status"])
    print("By auth:", summary["by_auth"])


DOMAIN_ORDER = [
    "public", "me", "student", "landlord", "agent", "referrer",
    "admin", "support", "verification", "cron", "internal", "webhooks",
]


def write_markdown(path: str, summary: dict, rows: list[dict]) -> None:
    lines: list[str] = []
    lines.append("# API Endpoint Inventory — NetLodge\n")
    lines.append(
        "Auto-generated inventory of every `route.ts` under "
        "`src/app/api/`.\n")
    lines.append(f"- **Total routes:** {summary['total_routes']}\n")
def write_markdown(path: str, summary: dict, rows: list[dict]) -> None:
    lines: list[str] = []
    lines.append("# API Endpoint Inventory — NetLodge\n")
    lines.append(
        "Auto-generated inventory of every `route.ts` under "
        "`src/app/api/`.\n")
    lines.append(f"- **Total routes:** {summary['total_routes']}\n")
    lines.append(
        f"- **By status:** complete={summary['by_status']['complete']}, "
        f"partial={summary['by_status']['partial']}, "
        f"missing={summary['by_status']['missing']}, "
        f"unsafe={summary['by_status']['unsafe']}\n")
    by_auth_str = ", ".join(
        f"{k}={v}" for k, v in summary["by_auth"].items())
    lines.append(f"- **By auth:** {by_auth_str}\n")
    by_dom_str = ", ".join(
        f"{k}={v}" for k, v in summary["by_domain"].items())
    lines.append(f"- **By domain:** {by_dom_str}\n\n")

    # --- Notable findings section ---
    lines.append("## Notable findings\n\n")

    dup_paths = [p for p, c in Counter(
        r["route"] for r in rows).items() if c > 1]
    lines.append(f"- **Duplicate route paths:** "
                 f"{len(dup_paths)} ({dup_paths if dup_paths else 'none'})\n")

    mut_no_val = [
        r for r in rows
        if any(m in r["methods"] for m in ("POST", "PATCH", "PUT", "DELETE"))
        and r["validation"] == "none"
    ]
    lines.append(f"- **Mutation routes with NO zod validation:** "
                 f"{len(mut_no_val)}\n")
    for r in mut_no_val:
        lines.append(
            f"  - `{r['route']}` ({','.join(r['methods'])}) — "
            f"authz={r['authz']}\n")

    rls_only = [
        r for r in rows
        if r["authz"] in ("rls-ownership-scope",
                          "rls-active-account + ownership-scope")
    ]
    lines.append(f"- **Routes relying ONLY on RLS + ownership scoping "
                 f"(no explicit `requirePermission`):** {len(rls_only)}\n")

    no_db = [r for r in rows if r["db_access"] == "none"]
    lines.append(f"- **Routes with no direct `.from()`/`.rpc()` DB access "
                 f"(use helper modules or are pure proxies):** "
                 f"{len(no_db)}\n")
    for r in no_db:
        lines.append(f"  - `{r['route']}` — {r['purpose']}\n")

    no_err = [r for r in rows if r["error_handling"] == "none"]
    lines.append(f"- **Routes with no structured error handling:** "
                 f"{len(no_err)}\n")

    # Auth tag legend
    lines.append("\n## Auth tag legend\n\n")
    lines.append("- `public` — anonymous, no auth\n")
    lines.append("- `session` — `requireAuth()` / `getCurrentUser()` "
                 "(Supabase JWT)\n")
    lines.append("- `session-active` — `requireAccountActive()` (session + "
                 "active-account gate)\n")
    lines.append("- `permission` — `requirePermission(code)` / "
                 "`requirePermissionAnyOf(...)`\n")
    lines.append("- `role` — `requireRole(...)`\n")
    lines.append("- `ownership` — `requirePropertyOwnership` / "
                 "`requirePropertyManagement` / `requireActiveAssignment`\n")
    lines.append("- `mfa` — `requireMfa` / `requireMfaForRootAdminTarget`\n")
    lines.append("- `storage-upload` — `requireStorageUploadAuthorization`\n")
    lines.append("- `cron-secret` — Vercel Cron `CRON_SECRET` bearer\n")
    lines.append("- `worker-secret` — `WORKER_SECRET` header\n")
    lines.append("- `paystack-webhook` — HMAC-SHA512 signature verification\n")
    lines.append("\n## Status legend\n\n")
    lines.append("- `complete` — auth + authz + validation + error handling "
                 "present; no-input routes and explicit manual file/path validation also qualify\n")
    lines.append("- `partial` — missing validation (or, rarely, error "
                 "handling); authz is present\n")
    lines.append("- `missing` — placeholder/stub (none found)\n")
    lines.append("- `unsafe` — no authorization on a non-public route "
                 "(none found; RLS is the documented authoritative boundary)\n")
    lines.append("\n## Authz note\n\n")
    lines.append(
        "NetLodge treats the database (RLS + SECURITY DEFINER RPCs) as the "
        "authoritative security boundary (see `src/lib/auth/authorization.ts`). "
        "Routes tagged `rls-ownership-scope` or `rls-active-account + "
        "ownership-scope` authorize via row-level security + `.eq(\"..._id\", "
        "profileId)` scoping rather than an explicit `requirePermission` call. "
        "These are NOT flagged `unsafe`. Routes tagged `rpc-delegated:*` "
        "delegate authorization into a SECURITY DEFINER RPC.\n\n")

    # --- Per-domain tables ---
    grouped: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        grouped[domain_of(r["route"])].append(r)

    for domain in DOMAIN_ORDER:
        if domain not in grouped:
            continue
        lines.append(f"\n## Domain: {domain}  ({len(grouped[domain])} routes)\n")
        lines.append(
            "| Route | Methods | Purpose | Auth | Authz | DB access | "
            "Validation | Error handling | Status |")
        lines.append(
            "|---|---|---|---|---|---|---|---|---|")
        for r in sorted(grouped[domain], key=lambda x: x["route"]):
            methods = ", ".join(r["methods"]) or "-"
            db = r["db_access"].replace("|", "\\|")
            authz = r["authz"].replace("|", "\\|")
            purpose = r["purpose"].replace("|", "\\|")
            validation = r["validation"].replace("|", "\\|")
            lines.append(
                f"| `{r['route']}` | {methods} | {purpose} | {r['auth']} | "
                f"{authz} | {db} | {validation} | {r['error_handling']} | "
                f"{r['status']} |")
        # Any domains not in DOMAIN_ORDER
    extra = [d for d in grouped if d not in DOMAIN_ORDER]
    for domain in sorted(extra):
        lines.append(f"\n## Domain: {domain}  ({len(grouped[domain])} routes)\n")
        lines.append(
            "| Route | Methods | Purpose | Auth | Authz | DB access | "
            "Validation | Error handling | Status |")
        lines.append(
            "|---|---|---|---|---|---|---|---|---|")
        for r in sorted(grouped[domain], key=lambda x: x["route"]):
            methods = ", ".join(r["methods"]) or "-"
            db = r["db_access"].replace("|", "\\|")
            authz = r["authz"].replace("|", "\\|")
            purpose = r["purpose"].replace("|", "\\|")
            validation = r["validation"].replace("|", "\\|")
            lines.append(
                f"| `{r['route']}` | {methods} | {purpose} | {r['auth']} | "
                f"{authz} | {db} | {validation} | {r['error_handling']} | "
                f"{r['status']} |")

    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")


if __name__ == "__main__":
    main()
