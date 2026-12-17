#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"

# Shared TEST requires explicit opt-in because this fixture seeds and cleans TEST data.
# Live Paystack credentials are never accepted by this runner.
source scripts/tests/require-test-env.sh
set -a
source .env.local
set +a

if [[ "${PAYSTACK_SECRET_KEY:-}" != sk_test_* ]]; then
  echo "ERROR: PAYSTACK_SECRET_KEY must be a Paystack TEST key (sk_test_*)." >&2
  exit 2
fi

if [[ "${NETLODGE_SKIP_TEST_SEED:-false}" != "true" ]]; then
  python3 scripts/db/seed_public_discovery.py > /tmp/e2e-paystack-seed.log 2>&1
fi

setsid npx next dev -p 3001 > /tmp/e2e-paystack-next.log 2>&1 &
NEXT_PID=$!
trap 'kill -- -"$NEXT_PID" 2>/dev/null || true; wait "$NEXT_PID" 2>/dev/null || true' EXIT

READY=false
for i in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w '%{http_code}' http://localhost:3001/api/v1/me 2>/dev/null || echo 000)
  if [[ "$code" != "000" ]]; then
    echo "Next.js ready after ${i}s (HTTP ${code})"
    READY=true
    break
  fi
  sleep 1
done

if [[ "$READY" != "true" ]]; then
  echo "ERROR: Next.js did not become ready; log follows." >&2
  cat /tmp/e2e-paystack-next.log >&2 || true
  exit 1
fi

exec npx tsx scripts/tests/e2e-paystack-real.test.ts
