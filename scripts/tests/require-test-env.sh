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

SUPABASE_URL="${NEXT_PUBLIC_SUPABASE_URL:-}"
case "$SUPABASE_URL" in
  "http://127.0.0.1:54321"|"http://localhost:54321")
    if [[ "${NETLODGE_ALLOW_LOCAL_TEST_DB:-false}" != "true" ]]; then
      echo "ERROR: local Supabase is allowed only when NETLODGE_ALLOW_LOCAL_TEST_DB=true." >&2
      exit 2
    fi
    ;;
  "https://mmepornkpjfuvsmbzrlg.supabase.co")
    if [[ "${NETLODGE_ALLOW_SHARED_TEST_DB:-false}" != "true" ]]; then
      echo "ERROR: refusing to run destructive fixtures against the shared TEST project by default." >&2
      echo "Use a disposable local Supabase database, or explicitly set NETLODGE_ALLOW_SHARED_TEST_DB=true after reviewing fixture cleanup." >&2
      exit 2
    fi
    ;;
  *)
    echo "ERROR: refusing to run NetLodge integration fixtures." >&2
    echo "Only the disposable local Supabase API or the explicitly opted-in NetLodge TEST project is allowed." >&2
    exit 2
    ;;
esac

: "${NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:?Missing TEST Supabase publishable key}"
: "${SUPABASE_SECRET_KEY:?Missing TEST Supabase secret key}"
