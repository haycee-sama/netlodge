#!/usr/bin/env bash
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"
source scripts/tests/require-test-env.sh
if [[ ! -f .env.local ]]; then
  echo "ERROR: .env.local is required. Use NetLodge TEST credentials only." >&2
  exit 2
fi
set -a
source .env.local
set +a
if [[ "${NEXT_PUBLIC_SUPABASE_URL:-}" != *"mmepornkpjfuvsmbzrlg"* && ! ( "${NEXT_PUBLIC_SUPABASE_URL:-}" == *"127.0.0.1"* && "${NETLODGE_ALLOW_LOCAL_TEST_DB:-}" == "true" ) ]]; then
  echo "ERROR: refusing to run Phase 3 integration tests against a non-TEST Supabase project." >&2
  exit 2
fi
setsid ./node_modules/.bin/next dev -p 3001 > /tmp/netlodge-phase3-next.log 2>&1 &
NEXT_PID=$!
cleanup() {
  kill -- -"$NEXT_PID" 2>/dev/null || true
  wait "$NEXT_PID" 2>/dev/null || true
}
trap cleanup EXIT
SERVER_READY=false
for i in $(seq 1 60); do
  code="$(curl -s -o /dev/null -w '%{http_code}' http://localhost:3001/api/v1/me 2>/dev/null || echo 000)"
  if [[ "$code" != "000" ]]; then
    echo "Next.js server ready after ${i}s (HTTP $code)"
    SERVER_READY=true
    break
  fi
  sleep 1
done
if [[ "$SERVER_READY" != true ]]; then
  echo "ERROR: Next.js server did not become ready on port 3001." >&2
  tail -n 120 /tmp/netlodge-phase3-next.log || true
  exit 1
fi
set +e
npx tsx ./scripts/tests/http-phase3-operations.test.ts
TEST_STATUS=$?
set -e
if [[ "$TEST_STATUS" -ne 0 ]]; then
  echo "=== Phase 3 API server diagnostics ==="
  tail -n 120 /tmp/netlodge-phase3-next.log || true
fi
exit "$TEST_STATUS"
