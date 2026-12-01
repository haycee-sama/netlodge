#!/usr/bin/env python3
"""Batch 6 L-1: resolve per_page alias in the remaining uniform Zod routes.

For routes that do:
    const parsed = <schema>.safeParse(...);
    if (!parsed.success) return fail(...);   # single-line guard
    ...
    const from = (parsed.data.page - 1) * parsed.data.perPage;
    ...
    pagination: { page: parsed.data.page, perPage: parsed.data.perPage, total: ... }

insert `const { page, perPage } = { page: parsed.data.page, perPage: parsed.data.per_page ?? parsed.data.perPage };`
after the guard, and rewrite parsed.data.perPage -> perPage, parsed.data.page -> page
(only in the GET handler region — stop at the next `export`).
"""
import re, sys

FILES = [
    "src/app/api/v1/student/payments/route.ts",
    "src/app/api/v1/verification/cases/route.ts",
    "src/app/api/v1/landlord/bookings/route.ts",
    "src/app/api/v1/agent/bookings/route.ts",
    "src/app/api/v1/agent/assignments/route.ts",
]

for f in FILES:
    s = open(f).read()
    orig = s

    # Find the GET handler's parse+guard. Two guard shapes:
    #   (a) if (!parsed.success) return fail("validation_failed", ...);\n
    #   (b) if (!parsed.success) {\n      return fail(...);\n    }\n
    # Insert resolution after the guard.
    guard_a = re.compile(r'(if \(!parsed\.success\) return fail\([^;]+;\n)')
    guard_b = re.compile(r'(if \(!parsed\.success\) \{\n\s+return fail\([^;]+;\n\s+\}\n)')
    m = guard_a.search(s) or guard_b.search(s)
    if not m:
        print(f"SKIP-NOGUARD {f}", file=sys.stderr); continue
    insert = m.group(0) + "    // L-1: honor the legacy per_page alias when present.\n    const page = parsed.data.page;\n    const perPage = parsed.data.per_page ?? parsed.data.perPage;\n"
    s = s[:m.end()] + "\n    // L-1: honor the legacy per_page alias when present.\n    const page = parsed.data.page;\n    const perPage = parsed.data.per_page ?? parsed.data.perPage;\n" + s[m.end():]

    # Now rewrite parsed.data.perPage -> perPage and parsed.data.page -> page,
    # but ONLY within the GET handler (before the next `export function`/`export const`/`export async function`).
    # Split at the next export after the insertion point.
    insert_end = m.end() + len("\n    // L-1: honor the legacy per_page alias when present.\n    const page = parsed.data.page;\n    const perPage = parsed.data.per_page ?? parsed.data.perPage;\n")
    rest = s[insert_end:]
    # find next export
    em = re.search(r'\nexport (async )?(function|const) ', rest)
    if em:
        handler_region = rest[:em.start()]
        after = rest[em.start():]
        handler_region = handler_region.replace("parsed.data.perPage", "perPage").replace("parsed.data.page", "page")
        s = s[:insert_end] + handler_region + after
    else:
        # no further export; rewrite whole rest
        s = s[:insert_end] + rest.replace("parsed.data.perPage", "perPage").replace("parsed.data.page", "page")

    if s == orig:
        print(f"NOCHANGE {f}", file=sys.stderr)
    else:
        open(f, "w").write(s)
        print(f"OK {f}")
