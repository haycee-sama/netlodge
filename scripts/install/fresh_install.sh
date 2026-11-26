#!/usr/bin/env bash
# NetLodge Fresh Database Installation — Canonical Automation Script
# Phase 10 Workstream G
#
# Performs a complete fresh-install of the NetLodge database schema against an
# empty Supabase project, with zero application data seeding.
#
# Usage:
#   scripts/install/fresh_install.sh <DATABASE_URL>
#
# Prerequisites (documented in the runbook):
#   - PostgreSQL 14+ (tested on 17.12)
#   - Empty target database (no existing public-schema objects)
#   - DATABASE_URL with direct connection (port 5432, NOT pgbouncer 6543)
#   - psycopg2 + pgserver (for the bundled psql) installed
#
# The script:
#   1. Verifies the target is empty
#   2. Applies all 116 forward migrations via scripts/install/migrate.py --apply
#   3. Runs zero-seed verification
#   4. Reports PASS/FAIL
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "Usage: $0 <DATABASE_URL>"
  echo "Example: $0 postgresql://postgres.REF:PASSWORD@aws-0-REGION.pooler.supabase.com:5432/postgres"
  exit 1
fi

DSN="$1"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

echo "=== NetLodge Fresh Database Installation ==="
echo "Target: $DSN"
echo "Repository: $PROJECT_ROOT"
echo ""

# 1. Verify target is empty
echo "--- Step 1: Verify target database is empty ---"
python3 "$SCRIPT_DIR/verify_empty.py" "$DSN" || {
  echo "FAIL: Target database is not empty. Aborting."
  exit 1
}

# 2. Apply migrations
echo ""
echo "--- Step 2: Apply all forward migrations ---"
python3 "$SCRIPT_DIR/migrate.py" "$DSN" --apply || {
  echo "FAIL: Migration application failed. See output above."
  echo "To retry: fix the error, then re-run this script (it resumes from the last applied migration)."
  exit 1
}

# 3. Verify zero-seed condition
echo ""
echo "--- Step 3: Verify zero application records ---"
python3 "$SCRIPT_DIR/verify_zero_seed.py" "$DSN" || {
  echo "FAIL: Zero-seed verification failed. Application data was seeded."
  exit 1
}

# 4. Structural + security verification
echo ""
echo "--- Step 4: Structural + security verification ---"
python3 "$SCRIPT_DIR/verify_schema.py" "$DSN" || {
  echo "FAIL: Schema verification failed."
  exit 1
}

echo ""
echo "=== Fresh installation COMPLETE ==="
echo "The NetLodge database schema has been installed with zero application records."
echo ""
echo "Optional next steps:"
echo "  - Populate reference catalogues: psql '$DSN' -f supabase/bootstrap/reference_data.sql"
echo "    (NOT required for the schema; run only when going live)"
echo "  - Create the first administrator (documented separately in the bootstrap procedure)"
