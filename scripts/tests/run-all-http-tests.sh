#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"

if [[ ! -f .env.local ]]; then
  echo "ERROR: .env.local is required for live TEST integration suites." >&2
  echo "Use TEST Supabase credentials only; never point this runner at production." >&2
  exit 2
fi

mapfile -t RUNNERS < <(find scripts/tests -maxdepth 1 -type f -name 'run-*.sh' ! -name 'run-all-http-tests.sh' | sort)
if [[ ${#RUNNERS[@]} -eq 0 ]]; then
  echo "ERROR: no scripts/tests/run-*.sh runners found." >&2
  exit 2
fi

echo "Running ${#RUNNERS[@]} TEST HTTP suites sequentially."
echo "Each suite manages its own Next.js server and TEST fixtures."
for runner in "${RUNNERS[@]}"; do
  echo
  echo "===== ${runner} ====="
  bash "$runner"
done

echo
echo "All TEST HTTP suites completed successfully."
