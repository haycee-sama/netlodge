#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"

# The shared TEST project is destructive-fixture protected by this explicit opt-in.
# Live Paystack credentials are never accepted by this runner.
source scripts/tests/require-test-env.sh

if [[ "${PAYSTACK_SECRET_KEY:-}" != sk_test_* ]]; then
  echo "ERROR: PAYSTACK_SECRET_KEY must be a Paystack TEST key (sk_test_*)." >&2
  exit 2
fi

exec npx tsx scripts/tests/e2e-paystack-real.test.ts
