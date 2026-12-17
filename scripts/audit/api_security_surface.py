#!/usr/bin/env python3
"""Static security inventory for every Next.js API route handler.

This is a review aid, not a replacement for RLS or behavioral tests. It reports
authentication, rate limiting, service-role use and audit markers, and fails
on direct raw-error response leaks or service-role routes with no visible gate.
"""
from __future__ import annotations

import os
import re
import sys
from collections import Counter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
API_DIR = os.path.join(ROOT, "src", "app", "api")
METHOD_RE = re.compile(r"^export\s+(?:async\s+)?function\s+(GET|POST|PATCH|PUT|DELETE|OPTIONS|HEAD)\b", re.M)
AUTH_RE = re.compile(r"\b(requireAuth|requireAccountActive|requirePermission|requirePermissionAnyOf|requireRole|requireMfa|requireMfaForRootAdminTarget|requireActiveAssignment|requireAgentAssignmentPermission|requireAgentBookingCoordination|requirePropertyOwnership|requirePropertyManagement|requireStorageUploadAuthorization|authenticateCronRequest|authenticateWorkerRequest|verifyWebhookSignature|getCurrentUser|getUser|getClaims)\s*\(")
RATE_RE = re.compile(r"\b(enforceRateLimit|rateLimit|withRateLimit)\s*\(")
MUTATION_RATE_RE = re.compile(r"""enforceRateLimit\s*\([\s\S]{0,300}?,\s*["']mutation["']""")
SERVICE_RE = re.compile(r"\b(serviceClient|createServiceRoleClient|createAdminClient)\s*\(|SUPABASE_SECRET_KEY|SUPABASE_SERVICE_ROLE_KEY")
AUDIT_RE = re.compile(r"\b(log_audit_event|audit_logs|auditLog|writeAudit|auditEvent|recordAudit)\b")
RAW_LEAK_PATTERNS = [
    re.compile(r"\b(?:error|err|e)\.message\b"),
    re.compile(r"\b(?:error|err|e)\.stack\b"),
    re.compile(r"JSON\.stringify\s*\(\s*(?:error|err|e)\s*\)"),
]

def route_files():
    for base, _, files in os.walk(API_DIR):
        if "route.ts" in files:
            yield os.path.join(base, "route.ts")

def classify(path: str, src: str):
    rel = os.path.relpath(path, API_DIR).replace(os.sep, "/")
    parts = rel.split("/")
    machine = parts[0] in {"cron", "internal", "webhooks"}
    public = parts[0] == "public" or parts[0] in {"chat", "csp-report"}
    auth = bool(AUTH_RE.search(src))
    rate = bool(RATE_RE.search(src))
    mutation_rate = bool(MUTATION_RATE_RE.search(src))
    service = bool(SERVICE_RE.search(src))
    audit = bool(AUDIT_RE.search(src))
    methods = ",".join(METHOD_RE.findall(src)) or "-"
    leaks = [pattern.pattern for pattern in RAW_LEAK_PATTERNS if pattern.search(src)]
    # Only count a leak when the raw error value is used in a response or a
    # public return object. Internal logging is separately reviewed.
    response_context = bool(re.search(
        r"(?:NextResponse|Response)\.json\s*\([\s\S]{0,500}?(?:error|detail|message)\s*:\s*(?:error|err|e)\.message",
        src,
    ))
    # API response helpers are just as public as Response.json. Catch raw
    # database/provider diagnostics passed through fail()/ok() as well.
    # fail() is safe only while its central implementation maps error codes
    # to fixed public messages and discards caller-supplied messages/details.
    # Record raw diagnostic arguments separately; main() verifies that contract.
    raw_fail_input = bool(re.search(
        r"\bfail\s*\([\s\S]{0,350}?(?:error|err|e)\.(?:message|details|hint|stack)",
        src,
    ))
    raw_leak = response_context
    # Raw provider/database diagnostics are not safe even in route logs: they
    # may contain table names, SQL fragments, submitted values or provider data.
    raw_diagnostic_log = bool(re.search(
        r"console\.(?:error|warn|log)\s*\([^;]{0,600}?(?:error|err|e)\.(?:message|details|hint|stack)",
        src,
    ))
    return {
        "route": "/api/" + rel.removesuffix("/route.ts"),
        "methods": methods,
        "machine": machine,
        "public": public,
        "auth": auth,
        "rate": rate,
        "mutation_rate": mutation_rate,
        "service": service,
        "audit": audit,
        "raw_leak": raw_leak,
        "raw_fail_input": raw_fail_input,
        "raw_diagnostic_log": raw_diagnostic_log,
        "leak_patterns": leaks if raw_leak else [],
    }

def main():
    rows = []
    for path in sorted(route_files()):
        with open(path, encoding="utf-8", errors="replace") as f:
            rows.append(classify(path, f.read()))

    domains = Counter(row["route"].split("/")[2] if row["route"].split("/")[2] != "v1" else row["route"].split("/")[3] for row in rows)
    protected = [r for r in rows if not r["machine"] and not r["public"]]
    auth_unguarded = [r for r in protected if not r["auth"]]
    machine_unguarded = [r for r in rows if r["machine"] and not r["auth"]]
    service_unguarded = [r for r in rows if r["service"] and not (r["auth"] or (r["public"] and r["rate"]))]
    missing_rate = [r for r in protected if not r["rate"]]
    raw_leaks = [r for r in rows if r["raw_leak"]]
    raw_fail_inputs = [r for r in rows if r["raw_fail_input"]]
    raw_diagnostic_logs = [r for r in rows if r["raw_diagnostic_log"]]
    response_helper = open(os.path.join(ROOT, "src", "lib", "api", "response.ts"), encoding="utf-8").read()
    fail_helper_redacts = (
        bool(re.search(r"message:\s*publicMessageFor\(code\)", response_helper))
        and "Never reflect caller-supplied messages or details" in response_helper
    )
    mutation_missing_rate = [r for r in protected if any(m in r["methods"].split(",") for m in ("POST", "PATCH", "PUT", "DELETE")) and not r["mutation_rate"]]
    proxy_path = os.path.join(ROOT, "src", "proxy.ts")
    with open(proxy_path, encoding="utf-8") as proxy_file:
        proxy_source = proxy_file.read()
    csrf_guard = all(token in proxy_source for token in ("sec-fetch-site", "request.nextUrl.origin", "machineEndpoint"))

    print(f"API ROUTE SECURITY INVENTORY: {len(rows)} handlers")
    print("BY DOMAIN: " + ", ".join(f"{k}={v}" for k, v in sorted(domains.items())))
    print(f"PROTECTED ROUTES: {len(protected)}; with visible auth helper: {sum(1 for r in protected if r['auth'])}; missing visible auth: {len(auth_unguarded)}")
    print(f"MACHINE ROUTES WITHOUT SECRET/SIGNATURE AUTH: {len(machine_unguarded)}")
    print(f"RATE LIMIT: {sum(1 for r in rows if r['rate'])} routes; protected without visible rate limiter: {len(missing_rate)}")
    print(f"PROTECTED MUTATIONS WITHOUT FAIL-CLOSED MUTATION TIER: {len(mutation_missing_rate)}")
    print(f"SERVICE-ROLE ROUTES: {sum(1 for r in rows if r['service'])}; unguarded service-role routes: {len(service_unguarded)}")
    print(f"ROUTES WITH AUDIT MARKERS: {sum(1 for r in rows if r['audit'])}")
    print(f"DIRECT RAW-ERROR RESPONSE LEAKS: {len(raw_leaks)}")
    print(f"ROUTES PASSING DIAGNOSTICS TO fail() (central sanitizer checked): {len(raw_fail_inputs)}")
    print(f"CENTRAL fail() MESSAGE/DETAILS SANITIZER: {'present' if fail_helper_redacts else 'MISSING'}")
    print(f"ROUTES LOGGING RAW ERROR DIAGNOSTICS: {len(raw_diagnostic_logs)}")
    print(f"CENTRAL API CSRF ORIGIN GUARD: {'present' if csrf_guard else 'MISSING'}")

    for label, selected in (
        ("PROTECTED ROUTES WITHOUT VISIBLE AUTH", auth_unguarded),
        ("MACHINE ROUTES WITHOUT SECRET/SIGNATURE AUTH", machine_unguarded),
        ("PROTECTED ROUTES WITHOUT RATE LIMITER", missing_rate),
        ("PROTECTED MUTATIONS WITHOUT FAIL-CLOSED MUTATION TIER", mutation_missing_rate),
        ("SERVICE-ROLE ROUTES WITHOUT VISIBLE AUTH GATE", service_unguarded),
        ("RAW ERROR RESPONSE LEAKS (including fail helper)", raw_leaks),
        ("ROUTES LOGGING RAW ERROR DIAGNOSTICS", raw_diagnostic_logs),
    ):
        print(f"\n{label}:")
        for row in selected:
            print(f"  {row['methods']:18} {row['route']}")

    if raw_leaks or raw_diagnostic_logs or service_unguarded or auth_unguarded or machine_unguarded or not csrf_guard or (raw_fail_inputs and not fail_helper_redacts):
        sys.exit(1)

if __name__ == "__main__":
    main()
