#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"
source scripts/tests/require-test-env.sh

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
