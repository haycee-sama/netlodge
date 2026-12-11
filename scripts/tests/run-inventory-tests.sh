#!/usr/bin/env bash
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"
source scripts/tests/require-test-env.sh
set -a; source .env.local; set +a
python3 scripts/db/seed_public_discovery.py > /tmp/netlodge-inventory-seed.log 2>&1
npx tsx ./scripts/tests/http-inventory-atomicity.test.ts
