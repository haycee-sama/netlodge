#!/usr/bin/env bash
# Run the Student API HTTP integration test against a local Next.js dev server.
set -e
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"
source scripts/tests/require-test-env.sh

# load env
set -a; source .env.local; set +a

# start dev server
./node_modules/.bin/next dev -p 3001 > /tmp/next-dev.log 2>&1 &
NEXT_PID=$!
trap 'kill -- -"$NEXT_PID" 2>/dev/null || true; wait "$NEXT_PID" 2>/dev/null || true' EXIT

# wait for ready
echo "waiting for server..."
for i in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w '%{http_code}' http://localhost:3001/api/v1/me 2>/dev/null || echo 000)
  if [ "$code" != "000" ]; then echo "server ready (HTTP $code) after ${i}s"; break; fi
  sleep 1
done

# run test
echo "=== running HTTP integration test ==="
npx tsx ./scripts/tests/http-student-api.test.ts
TEST_EXIT=$?
echo "test exit=$TEST_EXIT"
exit $TEST_EXIT
