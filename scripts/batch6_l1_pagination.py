#!/usr/bin/env python3
"""Batch 6 L-1: convert inline per_page Zod schemas to paginationQuerySchema.

For each route: add paginationQuerySchema to the @/lib/api/validation import,
replace the `z.object({ page, per_page, <rest> })` block with
`paginationQuerySchema.extend({ <rest> })`, and rewrite parsed.data.per_page ->
parsed.data.perPage. Conservative: only touches files whose schema block
matches the known shape; aborts a file on any mismatch.
"""
import re, sys

FILES = [
    "src/app/api/v1/student/payments/route.ts",
    "src/app/api/v1/verification/cases/route.ts",
    "src/app/api/v1/landlord/bookings/route.ts",
    "src/app/api/v1/agent/bookings/route.ts",
    "src/app/api/v1/agent/properties/route.ts",
    "src/app/api/v1/agent/assignments/route.ts",
]

# Matches:  <name> = z.object({\n  page: z.coerce.number().int().min(1).default(1),\n  per_page: z.coerce.number().int().min(1).max(50).default(20),\n  <REST>\n}).strict();
SCHEMA_RE = re.compile(
    r"(?P<name>\w+) = z\.object\(\{\s*\n"
    r"\s*page: z\.coerce\.number\(\)\.int\(\)\.min\(1\)\.default\(1\),\s*\n"
    r"\s*per_page: z\.coerce\.number\(\)\.int\(\)\.min\(1\)\.max\(50\)\.default\(20\),\s*\n"
    r"(?P<rest>.*?)\n"
    r"\}\)\.strict\(\);",
    re.DOTALL,
)

for f in FILES:
    s = open(f).read()
    orig = s

    # 1. schema replacement
    m = SCHEMA_RE.search(s)
    if not m:
        print(f"SKIP {f}: schema block not matched", file=sys.stderr)
        continue
    rest = m.group("rest").rstrip()
    name = m.group("name")
    if rest:
        new_block = f"{name} = paginationQuerySchema.extend({{\n{rest}\n}}).strict();"
    else:
        new_block = f"{name} = paginationQuerySchema.extend({{}}).strict();"
    s = s[:m.start()] + new_block + s[m.end():]

    # 2. import: add paginationQuerySchema to the @/lib/api/validation import line,
    #    or add a new import line if none exists.
    val_import_re = re.compile(r'(import \{[^}]*\} from "@/lib/api/validation";)')
    mv = val_import_re.search(s)
    if mv:
        imp = mv.group(1)
        if "paginationQuerySchema" not in imp:
            new_imp = imp.replace("{ ", "{ paginationQuerySchema, ") if "{ " in imp else imp.replace("{", "{ paginationQuerySchema,")
            s = s.replace(imp, new_imp, 1)
    else:
        # add after the first @/lib import
        s = re.sub(r'(import \{[^}]*\} from "@/lib/api/[^"]+";)',
                   r'\1\nimport { paginationQuerySchema } from "@/lib/api/validation";',
                   s, count=1)

    # 3. rewrite parsed.data.per_page -> parsed.data.perPage
    s = s.replace("parsed.data.per_page", "parsed.data.perPage")

    if s == orig:
        print(f"NOCHANGE {f}", file=sys.stderr)
    else:
        open(f, "w").write(s)
        print(f"OK {f}")
