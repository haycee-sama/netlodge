#!/usr/bin/env bash
set -e
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"
source scripts/tests/require-test-env.sh
set -a; source .env.local; set +a
setsid npx next dev -p 3001 > /tmp/next-dev-p14.log 2>&1 &
NEXT_PID=$!
trap "kill -- -$NEXT_PID 2>/dev/null; wait $NEXT_PID 2>/dev/null" EXIT
echo "waiting for server..."
for i in $(seq 1 60); do
  code=$(curl -s -o /dev/null -w '%{http_code}' http://localhost:3001/api/v1/me 2>/dev/null || echo 000)
  if [ "$code" != "000" ]; then echo "server ready (HTTP $code) after ${i}s"; break; fi
  sleep 1
done
echo "=== running Phase 14 security coverage test ==="
npx tsx ./scripts/tests/http-phase14-security-coverage.test.ts
TEST_EXIT=$?
echo "test exit=$TEST_EXIT"
exit $TEST_EXIT
