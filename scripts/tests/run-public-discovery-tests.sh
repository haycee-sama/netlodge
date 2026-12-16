#!/usr/bin/env bash
set -e
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"
source scripts/tests/require-test-env.sh
set -a; source .env.local; set +a
# Ensure seed data is present.
python3 scripts/db/seed_public_discovery.py > /tmp/phase57-seed.log 2>&1 || true
# Start dev server
setsid npx next dev -p 3001 > /tmp/next-dev.log 2>&1 &
NEXT_PID=$!
trap "kill -- -$NEXT_PID 2>/dev/null; wait $NEXT_PID 2>/dev/null" EXIT
echo "waiting for server..."
for i in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w '%{http_code}' http://localhost:3001/api/v1/me 2>/dev/null || echo 000)
  if [ "$code" != "000" ]; then echo "server ready after ${i}s"; break; fi
  sleep 1
done
echo "=== public-discovery HTTP test ==="
npx tsx ./scripts/tests/http-public-discovery.test.ts
