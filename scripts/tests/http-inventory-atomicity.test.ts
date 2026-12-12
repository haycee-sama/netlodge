/**
 * Database regression tests for landlord bulk inventory atomicity.
 *
 * This suite runs only against a disposable/local TEST database. It deliberately
 * sends an insert-time-invalid date after a valid first room so PostgreSQL must
 * roll back already-issued floor/room INSERT statements in the RPC transaction.
 */
import { createClient } from "@supabase/supabase-js";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const SVC = process.env.SUPABASE_SECRET_KEY!;
const admin = createClient(URL, SVC, { auth: { persistSession: false } });
const user = createClient(URL, ANON, { auth: { persistSession: false } });

let passed = 0;
let failed = 0;
function check(label: string, condition: boolean, detail = "") {
  if (condition) { passed++; console.log(`  PASS  ${label}`); }
  else { failed++; console.error(`  FAIL  ${label} ${detail}`); }
}

async function countFor(propertyId: string) {
  const [floors, units] = await Promise.all([
    admin.from("floors").select("id", { count: "exact", head: true }).eq("property_id", propertyId),
    admin.from("units").select("id", { count: "exact", head: true }).eq("property_id", propertyId),
  ]);
  if (floors.error || units.error) throw new Error(floors.error?.message || units.error?.message);
  return { floors: floors.count ?? 0, units: units.count ?? 0 };
}

async function main() {
  const email = "seed_landlord_phase57@test.netlodge";
  const password = "Test1234!";
  const { error: signInError } = await user.auth.signInWithPassword({ email, password });
  if (signInError) throw new Error(`Could not sign in as seeded landlord: ${signInError.message}`);

  const { data: landlord } = await admin.from("profiles").select("id").eq("email", email).single();
  if (!landlord) throw new Error("Seed landlord profile not found");
  const { data: ownership, error: ownershipError } = await admin.from("property_ownerships")
    .select("property_id").eq("landlord_user_id", landlord.id).eq("is_primary_owner", true).limit(1).single();
  if (ownershipError || !ownership) throw new Error(ownershipError?.message || "Seed landlord property not found");
  const propertyId = ownership.property_id as string;
  const before = await countFor(propertyId);
  const runSuffix = Date.now().toString();
  const floorBase = 50 + (Date.now() % 40);

  console.log("=== Bulk inventory transaction atomicity ===");

  // First room is valid; the second date passes JSON/RPC pre-validation but
  // fails during INSERT after the floor and first room have already been added.
  const insertFailure = await user.rpc("bulk_create_property_inventory", {
    p_property_id: propertyId,
    p_floors: [{
      label: `Atomic rollback test floor ${runSuffix}`,
      level: floorBase,
      position: 990,
      units: [
        { name: `Atomic rollback valid room ${runSuffix}`, unit_type: "single_room", capacity: 1, rent_kobo: 500000, available_from: "2030-01-01" },
        { name: `Atomic rollback invalid-date room ${runSuffix}`, unit_type: "single_room", capacity: 1, rent_kobo: 500000, available_from: "2030-99-99" },
      ],
    }],
  });
  check("insert-time invalid room is rejected", !!insertFailure.error, insertFailure.error?.message ?? "RPC unexpectedly succeeded");
  const afterInsertFailure = await countFor(propertyId);
  check("failed room insert rolls back its floor and prior room inserts",
    afterInsertFailure.floors === before.floors && afterInsertFailure.units === before.units,
    `before=${JSON.stringify(before)} after=${JSON.stringify(afterInsertFailure)}`);

  const invalidFloor = await user.rpc("bulk_create_property_inventory", {
    p_property_id: propertyId,
    p_floors: [{
      label: `Out of range floor ${runSuffix}`, level: -6,
      units: [{ name: `Out of range floor room ${runSuffix}`, unit_type: "single_room", capacity: 1, rent_kobo: 500000 }],
    }],
  });
  check("floor below table minimum is rejected by RPC", !!invalidFloor.error, invalidFloor.error?.message ?? "RPC unexpectedly succeeded");
  const afterInvalidFloor = await countFor(propertyId);
  check("invalid floor leaves floors and units unchanged",
    afterInvalidFloor.floors === before.floors && afterInvalidFloor.units === before.units,
    `before=${JSON.stringify(before)} after=${JSON.stringify(afterInvalidFloor)}`);

  // Successful control case confirms same-property floor_id relationships.
  const valid = await user.rpc("bulk_create_property_inventory", {
    p_property_id: propertyId,
    p_floors: [
      { label: `Atomic success floor A ${runSuffix}`, level: floorBase + 1, position: 991,
        units: [{ name: `Atomic success room A ${runSuffix}`, unit_type: "single_room", capacity: 1, rent_kobo: 510000 }] },
      { label: `Atomic success floor B ${runSuffix}`, level: floorBase + 2, position: 992,
        units: [{ name: `Atomic success room B ${runSuffix}`, unit_type: "self_contain", capacity: 2, rent_kobo: 610000 }] },
    ],
  });
  check("valid bulk upload succeeds", !valid.error, valid.error?.message ?? "");
  const payload = valid.data as { floors?: Array<{ id: string }>; rooms?: Array<{ id: string; floor_id: string }> } | null;
  if (payload?.floors?.length === 2 && payload.rooms?.length === 2) {
    const floorIds = payload.floors.map(f => f.id);
    const roomIds = payload.rooms.map(r => r.id);
    const { data: createdRooms, error: roomLookupError } = await admin.from("units")
      .select("id,property_id,floor_id").in("id", roomIds);
    check("every created room references a floor from the same property",
      !roomLookupError && createdRooms?.length === 2 &&
      createdRooms.every(room => room.property_id === propertyId && !!room.floor_id && floorIds.includes(room.floor_id)),
      roomLookupError?.message ?? JSON.stringify(createdRooms));

    // Remove only fixtures created by this suite; never delete pre-existing units.
    await admin.from("units").delete().in("id", roomIds);
    await admin.from("floors").delete().in("id", floorIds);
    const afterCleanup = await countFor(propertyId);
    check("successful fixture cleanup restores baseline inventory",
      afterCleanup.floors === before.floors && afterCleanup.units === before.units,
      `before=${JSON.stringify(before)} after=${JSON.stringify(afterCleanup)}`);
  } else {
    check("valid bulk upload returns floor and room identifiers", false, JSON.stringify(valid.data));
  }

  await user.auth.signOut();
  console.log(`\n==== INVENTORY ATOMICITY RESULT: ${passed} passed, ${failed} failed ====`);
  process.exitCode = failed === 0 ? 0 : 1;
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
