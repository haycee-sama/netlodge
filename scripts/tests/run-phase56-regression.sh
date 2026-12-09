#!/usr/bin/env bash
# Phase 5.6 — Full regression runner.
# Runs every DB-level + HTTP-level suite and tallies pass/fail counts.
# Mathematically reconciles the final total.
set +e
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"
set -a; source .env.local; set +a

echo "############################################################"
echo "# Phase 5.6 — Full Regression Suite"
echo "# TEST project: mmepornkpjfuvsmbzrlg"
echo "# $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "############################################################"

declare -a RESULTS=()
TOTAL_PASS=0
TOTAL_FAIL=0

run_db_suite() {
  local name="$1"
  local script="$2"
  echo ""
  echo "===== [DB] $name ====="
  python3 "$script" > "/tmp/reg-${name}.log" 2>&1
  local rc=$?
  local pass=$(grep -oE '[0-9]+ passed' "/tmp/reg-${name}.log" | grep -oE '^[0-9]+' | tail -1)
  local fail=$(grep -oE '[0-9]+ failed' "/tmp/reg-${name}.log" | grep -oE '^[0-9]+' | tail -1)
  pass=${pass:-0}; fail=${fail:-0}
  if [ $rc -ne 0 ] && [ "$pass" = "0" ] && [ "$fail" = "0" ]; then
    fail=1
    echo "  CRASH (rc=$rc) — see /tmp/reg-${name}.log"
  else
    echo "  PASS=$pass  FAIL=$fail  (rc=$rc)"
  fi
  TOTAL_PASS=$((TOTAL_PASS + pass))
  TOTAL_FAIL=$((TOTAL_FAIL + fail))
  RESULTS+=("DB  | $name | P=$pass | F=$fail | rc=$rc")
}

run_http_suite() {
  local name="$1"
  local script="$2"
  echo ""
  echo "===== [HTTP] $name ====="
  # Start dev server once per HTTP suite (each suite kills it via trap).
  npx tsx "$script" > "/tmp/reg-${name}.log" 2>&1
  local rc=$?
  local pass=$(grep -oE '[0-9]+ passed' "/tmp/reg-${name}.log" | grep -oE '^[0-9]+' | tail -1)
  local fail=$(grep -oE '[0-9]+ failed' "/tmp/reg-${name}.log" | grep -oE '^[0-9]+' | tail -1)
  pass=${pass:-0}; fail=${fail:-0}
  if [ $rc -ne 0 ] && [ "$pass" = "0" ] && [ "$fail" = "0" ]; then
    fail=1
    echo "  CRASH (rc=$rc) — see /tmp/reg-${name}.log"
  else
    echo "  PASS=$pass  FAIL=$fail  (rc=$rc)"
  fi
  TOTAL_PASS=$((TOTAL_PASS + pass))
  TOTAL_FAIL=$((TOTAL_FAIL + fail))
  RESULTS+=("HTTP| $name | P=$pass | F=$fail | rc=$rc")
}

# --- DB-level suites ---
run_db_suite "schema_test"            "scripts/db/schema_test.py"
run_db_suite "security_test"          "scripts/db/security_test.py"
run_db_suite "audit_probe"            "scripts/db/audit_probe.py"
run_db_suite "remediation_test"       "scripts/db/remediation_test.py"
run_db_suite "post_remediation_audit" "scripts/db/post_remediation_audit.py"
run_db_suite "api_authorization_test" "scripts/db/api_authorization_test.py"

# --- HTTP-level suites ---
# Start a shared dev server for HTTP suites to save startup time.
npx next dev -p 3001 > /tmp/next-dev.log 2>&1 &
NEXT_PID=$!
trap "kill $NEXT_PID 2>/dev/null; wait $NEXT_PID 2>/dev/null" EXIT
echo ""
echo "Waiting for shared dev server..."
for i in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w '%{http_code}' http://localhost:3001/api/v1/me 2>/dev/null || echo 000)
  if [ "$code" != "000" ]; then echo "server ready (HTTP $code) after ${i}s"; break; fi
  sleep 1
done

run_http_suite "http-student-api"        "scripts/tests/http-student-api.test.ts"
run_http_suite "http-landlord-api"       "scripts/tests/http-landlord-api.test.ts"
run_http_suite "http-landlord-images"    "scripts/tests/http-landlord-images.test.ts"
run_http_suite "http-unit-images"        "scripts/tests/http-unit-images.test.ts"
run_http_suite "http-agent-api"          "scripts/tests/http-agent-api.test.ts"
run_http_suite "http-verification-api"   "scripts/tests/http-verification-api.test.ts"
run_http_suite "http-admin-api"          "scripts/tests/http-admin-api.test.ts"
run_http_suite "favourites-concurrency"  "scripts/tests/favourites-concurrency.test.ts"
run_http_suite "rate-limit"              "scripts/tests/rate-limit.test.ts"
run_http_suite "http-role-mgmt"          "scripts/tests/http-role-mgmt.test.ts"
run_http_suite "http-public-discovery"   "scripts/tests/http-public-discovery.test.ts"
run_http_suite "http-booking-api"        "scripts/tests/http-booking-api.test.ts"
run_http_suite "http-payment-api"        "scripts/tests/http-payment-api.test.ts"
run_http_suite "http-finance-api"        "scripts/tests/http-finance-api.test.ts"
run_http_suite "http-financial-integrity" "scripts/tests/http-financial-integrity.test.ts"

# --- Reconciliation ---
echo ""
echo "############################################################"
echo "# Phase 5.6 Regression Reconciliation"
echo "############################################################"
for r in "${RESULTS[@]}"; do echo "  $r"; done
echo ""
echo "  TOTAL PASS = $TOTAL_PASS"
echo "  TOTAL FAIL = $TOTAL_FAIL"
echo "  GRAND TOTAL CHECKS = $((TOTAL_PASS + TOTAL_FAIL))"
echo "############################################################"
if [ "$TOTAL_FAIL" -eq 0 ]; then
  echo "# STATUS: ALL PASS"
  exit 0
else
  echo "# STATUS: FAILURES PRESENT"
  exit 1
fi
