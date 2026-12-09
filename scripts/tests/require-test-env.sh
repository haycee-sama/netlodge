#!/usr/bin/env bash
# Refuse to run integration/regression fixtures unless they target the dedicated
# NetLodge TEST Supabase project. This guard is intentionally exact-match.
# This file is sourced; do not change the caller's errexit/nounset settings.

REPO_ROOT="${REPO_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
cd "$REPO_ROOT"

if [[ ! -f .env.local ]]; then
  echo "ERROR: .env.local is required for TEST integration suites." >&2
  exit 2
fi

set -a
# shellcheck disable=SC1091
source .env.local
set +a

if [[ "${NEXT_PUBLIC_SUPABASE_URL:-}" != "https://mmepornkpjfuvsmbzrlg.supabase.co" ]]; then
  echo "ERROR: refusing to run NetLodge integration fixtures." >&2
  echo "NEXT_PUBLIC_SUPABASE_URL must be exactly https://mmepornkpjfuvsmbzrlg.supabase.co (NetLodge TEST)." >&2
  exit 2
fi

: "${NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:?Missing TEST Supabase publishable key}"
: "${SUPABASE_SECRET_KEY:?Missing TEST Supabase secret key}"
