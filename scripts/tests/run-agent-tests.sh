#!/usr/bin/env bash
set -e
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"
source scripts/tests/require-test-env.sh
set -a; source .env.local; set +a
./node_modules/.bin/next dev -p 3001 > /tmp/next-dev.log 2>&1 &
NEXT_PID=$!
trap 'kill -- -"$NEXT_PID" 2>/dev/null || true; wait "$NEXT_PID" 2>/dev/null || true' EXIT
echo "waiting for server..."
for i in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w '%{http_code}' http://localhost:3001/api/v1/me 2>/dev/null || echo 000)
  if [ "$code" != "000" ]; then echo "server ready after ${i}s"; break; fi
  sleep 1
done
echo "=== agent HTTP test ==="
set +e
npx tsx ./scripts/tests/http-agent-api.test.ts
TEST_STATUS=$?
set -e
if [[ "$TEST_STATUS" -ne 0 ]]; then
  echo "=== Agent API server diagnostics (sanitized RPC error records) ==="
  grep -aF "Agent property submission RPC failed" /tmp/next-dev.log || true
  echo "=== Agent API server log tail ==="
  tail -n 100 /tmp/next-dev.log || true
fi
echo "Agent HTTP test process exit status: $TEST_STATUS"
exit "$TEST_STATUS"
