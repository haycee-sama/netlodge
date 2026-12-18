#!/usr/bin/env bash
set -e
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"
source scripts/tests/require-test-env.sh
set -a; source .env.local; set +a
# Ensure seed data is present (idempotent — reuses Phase 5.7 seed).
if [[ "${NETLODGE_SKIP_TEST_SEED:-false}" != "true" ]]; then
  python3 scripts/db/seed_public_discovery.py > /tmp/phase6-seed.log 2>&1
fi
setsid npx next dev -p 3001 > /tmp/next-dev.log 2>&1 &
NEXT_PID=$!
trap 'kill -- -"$NEXT_PID" 2>/dev/null || true; wait "$NEXT_PID" 2>/dev/null || true' EXIT
echo "waiting for server..."
READY=false
for i in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w '%{http_code}' http://localhost:3001/api/v1/me 2>/dev/null || echo 000)
  if [ "$code" != "000" ]; then echo "server ready after ${i}s"; READY=true; break; fi
  sleep 1
done

if [[ "$READY" != "true" ]]; then
  echo "Next.js did not become ready; server log follows:" >&2
  cat "/tmp/next-dev.log" >&2 || true
  exit 1
fi
echo "=== booking HTTP test ==="
npx tsx ./scripts/tests/http-booking-api.test.ts
