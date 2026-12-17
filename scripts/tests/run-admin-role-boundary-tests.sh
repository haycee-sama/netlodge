#!/usr/bin/env bash
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"
source scripts/tests/require-test-env.sh
set -a
source .env.local
set +a
setsid npx next dev -p 3001 > "/tmp/netlodge-admin-role-boundaries.log" 2>&1 &
NEXT_PID=$!
trap 'kill -- -"$NEXT_PID" 2>/dev/null || true; wait "$NEXT_PID" 2>/dev/null || true' EXIT
READY=false
for i in $(seq 1 60); do
  code="$(curl -s -o /dev/null -w '%{http_code}' http://localhost:3001/api/v1/me 2>/dev/null || echo 000)"
  if [[ "$code" != "000" ]]; then echo "Next.js server ready after ${i}s"; READY=true; break; fi
  sleep 1
done

if [[ "$READY" != "true" ]]; then
  echo "Next.js did not become ready; server log follows:" >&2
  cat "/tmp/netlodge-admin-role-boundaries.log" >&2 || true
  exit 1
fi
if npx tsx "scripts/tests/http-admin-role-boundaries.test.ts"; then
  exit 0
else
  status=$?
  echo "Sanitized API/Risk diagnostics from the local Next.js server:" >&2
  grep -E '\\[api\\] unhandled route error|\\[risk\\.flag\\.(create|status|note)\\.rpc\\]' /tmp/netlodge-admin-role-boundaries.log | tail -n 120 >&2 || true
  exit "$status"
fi
