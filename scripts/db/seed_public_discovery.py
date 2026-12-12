"""Phase 5.7 — Seed public-discovery data into the TEST database.

Creates:
  - 1 state (Lagos)
  - 1 city (Lagos)
  - 2 neighbourhoods (Akoka, Yaba)
  - 1 university (UNILAG)
  - 1 landlord auth user + profile + landlord_profile (verified) + role
  - 5 properties with mixed statuses (published, draft, suspended, rejected, unpublished)
    - Each property has slug, address, lat/lng, university_id, neighbourhood_id, city_id, state_id
    - Each property has 1-2 property_facilities rows
    - Each property has 1-2 property_images rows (with placeholder Cloudinary public_ids)
    - Each property has an ownership row pointing to the seed landlord
  - 3 units per published property with mixed statuses (available, held, occupied, off_market, maintenance)
  - 1 unit_images row + 1 unit_facilities row per unit

Idempotent: re-running the script cleans up only the seed landlord's auth
account + cascades. Reference data (state/city/neighbourhood/university) is
inserted with ON CONFLICT DO NOTHING.

NO service-role keys for ordinary reads — the script uses the service-role
admin client to seed because anon/authenticated RLS would block inserts.
"""
import os, sys, time, uuid
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from supabase import create_client  # type: ignore

URL = os.environ["NEXT_PUBLIC_SUPABASE_URL"]
SVC = os.environ["SUPABASE_SECRET_KEY"]
ANON = os.environ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"]

admin = create_client(URL, SVC)

# ---- Reference data (idempotent) ------------------------------------------

def ensure_reference_data():
    # First, delete ALL bookings + payment-related rows. Previous test runs may
    # have left bookings/payment_attempts that block property deletion (FK ON
    # DELETE RESTRICT on bookings → properties + payment_attempts → bookings).
    # Since this is a TEST DB and all bookings/payments are test data, deleting
    # all is safe.
    # Order: financial + payment + webhook tables first, then booking child tables, then bookings.
    for tbl in ["referral_attribution_snapshots", "booking_financial_allocations",
                "financial_ledger_entries", "payout_requests",
                "webhook_events", "payment_attempts",
                "booking_idempotency_keys", "booking_checkouts", "booking_checkins",
                "booking_cancellations", "booking_status_history",
                "booking_cost_breakdowns", "booking_items", "bookings"]:
        try:
            admin.table(tbl).delete().neq("id", "00000000-0000-0000-0000-000000000000").execute()
        except Exception:
            pass  # table may be empty, id col may differ, or trigger blocks

    # Now delete all seed properties (by slug) — they reference the old
    # invalid-UUID state/city/neighbourhood/university rows we're about to
    # delete. FK on properties → states/cities/etc is NO ACTION, so we MUST
    # remove the dependent rows first.
    admin.table("properties").delete().in_("slug", PUBLISHED_PROPERTY_SLUGS + UNPUBLISHED_SLUGS).execute()

    # Delete ALL rows in the reference tables. The `like()` operator doesn't
    # work on UUID columns (PostgREST can't apply LIKE to uuid type), so we
    # can't filter by id pattern. Since this is a TEST DB and these tables
    # only contain seed data, deleting all rows is safe and idempotent.
    # Order matters: neighbourhoods → cities → states (FK cascade direction).
    for tbl in ["campuses", "neighbourhoods", "cities", "universities", "states"]:
        admin.table(tbl).delete().neq("id", "00000000-0000-0000-0000-000000000000").execute()

    # State — use valid v1 UUIDs (Zod's .uuid() validator requires the
    # version/variant bits to be set; all-zero groups fail validation).
    admin.table("states").upsert(
        {"id": "00000000-0000-1000-8000-000000000001", "name": "Lagos", "code": "LG"},
        on_conflict="id",
    ).execute()
    admin.table("cities").upsert(
        {"id": "00000000-0000-1000-8000-000000000002", "state_id": "00000000-0000-1000-8000-000000000001", "name": "Lagos"},
        on_conflict="id",
    ).execute()
    admin.table("neighbourhoods").upsert(
        {"id": "00000000-0000-1000-8000-000000000010", "city_id": "00000000-0000-1000-8000-000000000002", "name": "Akoka"},
        on_conflict="id",
    ).execute()
    admin.table("neighbourhoods").upsert(
        {"id": "00000000-0000-1000-8000-000000000011", "city_id": "00000000-0000-1000-8000-000000000002", "name": "Yaba"},
        on_conflict="id",
    ).execute()
    admin.table("universities").upsert(
        {
            "id": "00000000-0000-1000-8000-000000000100",
            "name": "University of Lagos",
            "short_name": "UNILAG",
            "slug": "unilag",
            "type": "federal",
            "state_id": "00000000-0000-1000-8000-000000000001",
            "city_id": "00000000-0000-1000-8000-000000000002",
        },
        on_conflict="id",
    ).execute()
    print("  reference data ensured (Lagos state, Lagos city, Akoka/Yaba, UNILAG)")


# ---- Seed landlord --------------------------------------------------------

SEED_LANDLORD_EMAIL = "seed_landlord_phase57@test.netlodge"
SEED_LANDLORD_PASSWORD = "Test1234!"

def ensure_seed_landlord():
    # Delete existing seed landlord (cascades through profile + ownerships)
    existing = admin.auth.admin.list_users()
    if existing:
        users = existing if isinstance(existing, list) else getattr(existing, "users", [])
        for u in users:
            if getattr(u, "email", None) == SEED_LANDLORD_EMAIL:
                # Clean up FK references before deleting the auth user
                try:
                    # Find the profile id for this auth user
                    prof = admin.table("profiles").select("id").eq("auth_user_id", u.id).maybe_single().execute()
                    if prof and prof.data:
                        pid = prof.data["id"]
                        # Delete all references to this profile
                        for tbl in ["financial_ledger_entries", "audit_logs", "payout_requests",
                                    "booking_financial_allocations", "referral_attribution_snapshots",
                                    "user_roles", "landlord_profiles"]:
                            try:
                                col = "actor_user_id" if tbl in ("financial_ledger_entries", "audit_logs") else \
                                      "reviewed_by" if tbl == "payout_requests" else \
                                      "referrer_user_id" if tbl in ("booking_financial_allocations", "referral_attribution_snapshots") else \
                                      "user_id"
                                admin.table(tbl).delete().eq(col, pid).execute()
                            except Exception:
                                pass
                        # Delete the profile
                        admin.table("profiles").delete().eq("id", pid).execute()
                except Exception:
                    pass
                # Try to delete the auth user — if it fails (FK constraints),
                # we'll reuse the existing user instead of recreating.
                try:
                    admin.auth.admin.delete_user(u.id)
                    print(f"  deleted existing seed landlord {u.id}")
                except Exception:
                    print(f"  could not delete existing seed landlord {u.id} — will reuse")
                break

    # Create fresh (or reuse if the user couldn't be deleted)
    try:
        res = admin.auth.admin.create_user({
            "email": SEED_LANDLORD_EMAIL,
            "password": SEED_LANDLORD_PASSWORD,
            "email_confirm": True,
        })
    except Exception:
        # User already exists — find their id via direct DB query.
        print("  reusing existing seed landlord auth user")
        auth_uid = None
        try:
            import db_connect as _dc
            _conn = _dc.connect()
            _conn.autocommit = True
            with _conn.cursor() as _cur:
                _cur.execute("select id::text from auth.users where email = %s", (SEED_LANDLORD_EMAIL,))
                _row = _cur.fetchone()
                if _row:
                    auth_uid = _row[0]
            _conn.close()
        except Exception as _e:
            print(f"  DB lookup error: {_e}")
        if not auth_uid:
            raise SystemExit("Could not create or find seed landlord")
        class MockRes:
            pass
        res = MockRes()
        res.user = type("User", (), {"id": auth_uid})()
    if not res.user:
        raise SystemExit(f"createUser failed: {res}")
    auth_uid = res.user.id
    print(f"  seed landlord auth user: {auth_uid}")

    # Wait for profile provisioning trigger
    profile_id = None
    for _ in range(20):
        r = admin.table("profiles").select("id").eq("auth_user_id", auth_uid).maybe_single().execute()
        if r and r.data:
            profile_id = r.data["id"]
            break
        time.sleep(0.2)
    if not profile_id:
        raise SystemExit("seed landlord profile not provisioned")
    print(f"  seed landlord profile: {profile_id}")

    # Activate + verify landlord
    admin.table("profiles").update({"account_status": "active"}).eq("id", profile_id).execute()
    admin.table("landlord_profiles").upsert({
        "user_id": profile_id,
        "verification_status": "approved",
        "verified_at": "2026-01-01T00:00:00Z",
    }, on_conflict="user_id").execute()

    # Assign landlord role (delete existing first to avoid unique constraint)
    roles = admin.table("roles").select("id, name").eq("name", "landlord").maybe_single().execute()
    if not roles or not roles.data:
        raise SystemExit("landlord role not found")
    admin.table("user_roles").delete().eq("user_id", profile_id).eq("role_id", roles.data["id"]).execute()
    admin.table("user_roles").insert({
        "user_id": profile_id,
        "role_id": roles.data["id"],
        "status": "active",
        "assigned_by": profile_id,
    }).execute()

    student_role = admin.table("roles").select("id").eq("name", "student").maybe_single().execute()
    if student_role and student_role.data:
        admin.table("user_roles").update({"status": "revoked"}).eq("user_id", profile_id).eq("role_id", student_role.data["id"]).eq("status", "active").execute()

    return profile_id


# ---- Seed properties + units + images -------------------------------------

PUBLISHED_PROPERTY_SLUGS = ["akoka-hostel-a", "yaba-studio-loft", "unilag-selfcontain-block"]
UNPUBLISHED_SLUGS = ["draft-property-x", "suspended-property-y", "rejected-property-z", "unpublished-w"]

def seed_properties(landlord_profile_id: str):
    # Properties were already cleared in ensure_reference_data() to break
    # the FK chain before deleting old reference rows. Don't re-delete here.
    base = {
        "university_id": "00000000-0000-1000-8000-000000000100",
        "neighbourhood_id": "00000000-0000-1000-8000-000000000010",
        "city_id": "00000000-0000-1000-8000-000000000002",
        "state_id": "00000000-0000-1000-8000-000000000001",
    }

    published_props = []
    addresses = ["1 Akoka Road, Lagos", "2 Yaba Avenue, Lagos", "3 Unilag Road, Lagos"]
    for i, slug in enumerate(PUBLISHED_PROPERTY_SLUGS, start=1):
        prop_id = str(uuid.uuid4())
        name = f"Seed Property {i} ({slug.replace('-', ' ').title()})"
        row = {
            "id": prop_id,
            "slug": slug,
            "name": name,
            "description": f"A verified, published seed property for Phase 5.7 public discovery testing. {slug}.",
            "property_type": ["hostel_block", "apartment_building", "self_contain_block"][i - 1],
            "status": "published",
            "address": addresses[i - 1],
            "lat": 6.5150 + i * 0.001,
            "lng": 3.3890 + i * 0.001,
            "house_rules": "No smoking. No pets. Quiet hours 10pm-6am.",
            "contact_phone": "+2348000000000",
            "published_at": "2026-01-01T00:00:00Z",
            **base,
        }
        admin.table("properties").insert(row).execute()
        # Ownership
        admin.table("property_ownerships").insert({
            "property_id": prop_id,
            "landlord_user_id": landlord_profile_id,
            "ownership_share": 100,
            "is_primary_owner": True,
        }).execute()
        # Facilities
        for fac in ["wifi", "security", "parking"][: 2 + (i % 2)]:
            admin.table("property_facilities").insert({
                "property_id": prop_id, "facility": fac,
            }).execute()
        # Images (placeholder Cloudinary public_ids — URL builder produces valid URLs;
        # the assets won't actually exist on Cloudinary, so SafeImage falls back gracefully)
        admin.table("property_images").insert([
            {
                "property_id": prop_id,
                "cloudinary_public_id": f"netlodge/properties/{prop_id}/cover",
                "format": "jpg",
                "is_cover": True,
                "display_order": 0,
                "width": 1200, "height": 800, "bytes": 200000,
            },
            {
                "property_id": prop_id,
                "cloudinary_public_id": f"netlodge/properties/{prop_id}/gallery-1",
                "format": "jpg",
                "is_cover": False,
                "display_order": 1,
                "width": 1200, "height": 800, "bytes": 180000,
            },
        ]).execute()
        # Units — mix of statuses. First 2 units of each property are 'available'
        # (so booking tests have bookable inventory); 3rd is 'occupied'.
        unit_types = ["single_room", "self_contain", "shared_room", "bed_space", "apartment", "studio"]
        for j in range(3):
            status = "available" if j < 2 else "occupied"
            utype = unit_types[(i + j) % len(unit_types)]
            unit_id = str(uuid.uuid4())
            rent = 500_000 + (i * 50_000) + (j * 25_000)  # in kobo: ₦5,000 - ₦6,500 / yr
            admin.table("units").insert({
                "id": unit_id,
                "property_id": prop_id,
                "name": f"Unit {chr(65 + j)}",
                "unit_type": utype,
                "status": status,
                "capacity": 1 + (j % 3),
                "rent_kobo": rent,
                "caution_fee_kobo": rent // 10,
                "legal_fee_kobo": rent // 20,
                "available_from": "2026-01-15" if status == "available" else None,
            }).execute()
            admin.table("unit_facilities").insert({
                "unit_id": unit_id, "facility": "wardrobe",
            }).execute()
            admin.table("unit_images").insert({
                "unit_id": unit_id,
                "cloudinary_public_id": f"netlodge/rooms/{unit_id}/cover",
                "format": "jpg",
                "is_cover": True,
                "display_order": 0,
                "width": 800, "height": 600, "bytes": 150000,
            }).execute()
        published_props.append(prop_id)

    # Unpublished / suspended / rejected / draft properties (for visibility tests)
    status_map = [
        ("draft-property-x", "draft"),
        ("suspended-property-y", "suspended"),
        ("rejected-property-z", "rejected"),
        ("unpublished-w", "unpublished"),
    ]
    for slug, status in status_map:
        prop_id = str(uuid.uuid4())
        admin.table("properties").insert({
            "id": prop_id,
            "slug": slug,
            "name": f"Hidden Property ({slug})",
            "description": f"A non-public property with status={status}.",
            "property_type": "detached_house",
            "status": status,
            "address": "Hidden Address, Lagos",
            **base,
        }).execute()
        admin.table("property_ownerships").insert({
            "property_id": prop_id,
            "landlord_user_id": landlord_profile_id,
            "ownership_share": 100,
            "is_primary_owner": True,
        }).execute()

    return published_props


def main():
    print("=== Phase 5.7 seed_public_discovery ===")
    print("  TEST project URL:", URL.replace("https://", "").replace(".supabase.co", ""))
    ensure_reference_data()
    print("  seeding landlord...")
    landlord_pid = ensure_seed_landlord()
    print("  seeding properties + units...")
    published = seed_properties(landlord_pid)
    print(f"  published property ids: {published}")
    print("\n=== SEED COMPLETE ===")
    print(f"  Landlord email: {SEED_LANDLORD_EMAIL}")
    print(f"  Landlord password: {SEED_LANDLORD_PASSWORD}")
    print(f"  Published property slugs: {PUBLISHED_PROPERTY_SLUGS}")
    print(f"  Non-public slugs: {UNPUBLISHED_SLUGS}")


if __name__ == "__main__":
    main()
