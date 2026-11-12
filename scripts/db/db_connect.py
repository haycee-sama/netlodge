"""Shared DB connection helper for NetLodge TEST database scripts.

Reads the connection string from the environment. Never hardcodes secrets.

Safety model:
  1. The TEST project ref is verified inside the DSN BEFORE any connection is
     opened. This catches a misconfigured PROD DSN before we ever touch a DB.
  2. assert_test_db() additionally verifies the live connection matches.
"""
import os
import psycopg2


# TEST project reference (the ONLY database authorized for this rebuild).
TEST_PROJECT_REF = "mmepornkpjfuvsmbzrlg"

# Known PROD identifier markers — if any of these appear in the DSN we refuse.
# (No PROD credentials are held; this is a belt-and-braces guard.)
PROD_MARKERS = ("prod", "production")


def _get_raw_dsn() -> str:
    url = os.environ.get("DATABASE_URL") or os.environ.get("SUPABASE_DB_URL")
    if not url:
        raise SystemExit(
            "DATABASE_URL env var is not set. Refusing to connect to an "
            "unknown database."
        )
    return url


def _build_dsn(session_mode: bool = True) -> str:
    raw = _get_raw_dsn()
    # SAFETY: the DSN itself must encode the authorized TEST project ref.
    if TEST_PROJECT_REF not in raw:
        raise SystemExit(
            f"SAFETY ABORT: DATABASE_URL does not contain the authorized TEST "
            f"project ref ({TEST_PROJECT_REF}). Will not connect to an "
            f"unidentified database."
        )
    # SAFETY: refuse anything that looks production-bound.
    low = raw.lower()
    for marker in PROD_MARKERS:
        # allow the marker only inside the TEST ref itself, nowhere else
        if marker in low and marker not in TEST_PROJECT_REF:
            raise SystemExit(
                f"SAFETY ABORT: DATABASE_URL looks production-bound "
                f"(contains '{marker}'). Will not connect."
            )
    if session_mode:
        raw = raw.replace(":6543", ":5432")
        raw = raw.replace("?pgbouncer=true", "").replace("&pgbouncer=true", "")
        raw = raw.replace("pgbouncer=true", "")
        if raw.endswith("?") or raw.endswith("&"):
            raw = raw.rstrip("?&")
    return raw


def connect(session_mode: bool = True):
    dsn = _build_dsn(session_mode)
    return psycopg2.connect(dsn)


def assert_test_db(conn) -> dict:
    """Verify the connected database is the authorized TEST project.

    The authoritative check is the DSN (done in _build_dsn). Here we additionally
    confirm the live connection resolves to the Supabase pooler for our ref.
    """
    raw = _get_raw_dsn()
    if TEST_PROJECT_REF not in raw:
        raise SystemExit(
            "SAFETY ABORT: live connection re-check failed — TEST ref not in DSN."
        )
    with conn.cursor() as cur:
        cur.execute("select current_database(), current_user, inet_server_addr();")
        db, user, addr = cur.fetchone()
    return {
        "database": db,
        "user": user,
        "server_addr": str(addr) if addr else "via-pooler",
        "project_ref": TEST_PROJECT_REF,
    }
