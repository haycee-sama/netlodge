#!/usr/bin/env bash
# Run the Student API HTTP integration test against a disposable TEST database.
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"
source scripts/tests/require-test-env.sh

set -a
source .env.local
set +a

# Isolate Next.js and all child processes in their own process group. Killing
# only the launcher leaves workers alive and can poison the next suite on :3001.
setsid ./node_modules/.bin/next dev -p 3001 > /tmp/next-dev.log 2>&1 &
NEXT_PID=$!
cleanup() {
  kill -- "-$NEXT_PID" 2>/dev/null || true
  wait "$NEXT_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

echo "waiting for Student API test server..."
READY=false
for i in $(seq 1 60); do
  code="$(curl -s -o /dev/null -w '%{http_code}' http://localhost:3001/api/v1/me 2>/dev/null || true)"
  if [[ "$code" != "000" && -n "$code" ]]; then
    echo "server ready (HTTP $code) after ${i}s"
    READY=true
    break
  fi
  sleep 1
done
if [[ "$READY" != "true" ]]; then
  echo "Next.js did not become ready; server log follows:" >&2
  cat /tmp/next-dev.log >&2 || true
  exit 1
fi

echo "=== Student API HTTP integration test ==="
npx tsx ./scripts/tests/http-student-api.test.ts
