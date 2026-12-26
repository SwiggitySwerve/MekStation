/**
 * Strict saved combat construction; the original Mech record stays pinned.
 */

import { z } from 'zod';

import type { UnitFamily } from '@/types/unit/UnitIndex';

import { UNIT_DEFINITION_FAMILIES } from '@/services/units/unitLoaderService/definitionTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { parseUnitReference } from '@/types/unit/UnitIndex';

import {
  battleArmorSnapshot,
  infantrySnapshot,
  protoMechSnapshot,
} from './CustomCombatSnapshot.smallUnits';
import { UnitContract } from './generated/unit.zod';

const mech = UnitContract.options[0];

// GameCreated has always materialized omitted facing as false. Keep this
// wire default independent of the editor's inference from critical slots.
const recordedFacing = {
  isRearMounted:
    mech.shape.equipment.element.shape.isRearMounted.default(false),
};

const ARMOR_POINTS = z.number().int().nonnegative();
const ARMOR_LOCATION = z.union([
  ARMOR_POINTS,
  z.object({ front: ARMOR_POINTS, rear: ARMOR_POINTS }).strict(),
]);

export const BATTLEMECH_ARMOR_TYPES = [
  'STANDARD',
  'FERRO_FIBROUS',
  'FERRO_FIBROUS_CLAN',
  'LIGHT_FERRO_FIBROUS',
  'HEAVY_FERRO_FIBROUS',
  'STEALTH',
  'REACTIVE',
  'REFLECTIVE',
  'HARDENED',
  'PRIMITIVE',
  'INDUSTRIAL',
  'HEAVY_INDUSTRIAL',
  'COMMERCIAL',
  'IMPACT_RESISTANT',
  'FERRO_LAMELLOR',
  'BALLISTIC_REINFORCED',
  'FIRE_RESISTANT',
  'MIMETIC',
  'STEALTH_IMPROVED',
  'STEALTH_PROTOTYPE',
  'REACTIVE_CLAN',
  'REFLECTIVE_CLAN',
  'BAR_2',
  'BAR_4',
  'BAR_5',
  'BAR_6',
  'BAR_7',
  'BAR_9',
] as const;

/**
 * Recorded GameCreated construction. Unknown keys at the root or on nested
 * movement/armor objects are rejected. Engine, gyro, structure, heatSinks,
 * and equipment items are already strict on the generated mech contract.
 */
export const customCombatSnapshotSchema = mech
  .omit({
    schemaVersion: true,
    fluff: true,
    source: true,
    mulId: true,
    role: true,
    sourceDefinition: true,
    // Portable metadata must not silently widen the recorded combat protocol.
    weaponQuirks: true,
    // BLK source qualifiers (UL-06a) share the unit schema but are not part of
    // a recorded BattleMech construction; keep recorded snapshots unchanged.
    isOmni: true,
    baseChassisTurretWeight: true,
    baseChassisTurret2Weight: true,
    baseChassisSponsonPintleWeight: true,
    baseChassisFireConWeight: true,
    transporters: true,
    fuel: true,
    fuelType: true,
    isTrailer: true,
    extraCrewSeats: true,
    hasNoControlSystems: true,
    clanEngine: true,
    structuralTechRating: true,
    engineTechRating: true,
    armorTechRating: true,
    internalType: true,
    omniPodHeatSinks: true,
    // Editor-only Mixed Tech selections; combat reads the components themselves.
    componentTechBases: true,
    // Editor-only print crew; combat does not read named seats.
    crewSeats: true,
    // Source OmniMek facts (R2): combat reads neither. Without this omit the .strip() projection below would copy the
    // -1 every saved custom mech carries into each recorded GameCreated payload and change recorded bytes (D-8).
    baseChassisHeatSinks: true,
    clanName: true,
    // Only the unit's price reads this; keep recorded snapshots unchanged.
    fullHeadEjection: true,
  })
  .extend({
    unitType: z.literal('BattleMech'),
    // Each configuration fights as its catalog units do. A LAM also records
    // its type (below).
    configuration: z.enum(['Biped', 'Quad', 'Tripod', 'QuadVee']),
    equipment: mech.shape.equipment.element.extend(recordedFacing).array(),
    // The generated engine enum is shared with vehicles; NONE and STEAM
    // (BLKFile.java:88,90) are vehicle-only and refused on a BattleMech.
    engine: mech.shape.engine.extend({
      type: mech.shape.engine.shape.type.exclude(['NONE', 'STEAM']),
    }),
    // C4 inclusion ruling (MegaMek 48fcb2f64 HeatResolver.java:718-720,753+;
    // MtfFile.java:277-282,313; Mek.java:5326-5330,6619-6625): recorded
    // BattleMech snapshots carry riscHeatSinkOverrideKit only when true so
    // absent/legacy records stay byte-identical without a fabricated default.
    riscHeatSinkOverrideKit: z.literal(true).optional(),
    armor: z
      .object({
        type: z.enum(BATTLEMECH_ARMOR_TYPES),
        allocation: z.record(z.string(), ARMOR_LOCATION),
      })
      .strict(),
    movement: mech.shape.movement.strict(),
    criticalSlots: z.record(
      z.string(),
      z.array(z.union([z.string(), z.null()])),
    ),
  })
  .strict();

// A 'Mech with weapon quirks records them; records made before had no key.
const mechSnapshot = customCombatSnapshotSchema.extend({
  weaponQuirks: mech.shape.weaponQuirks,
});

// A LAM is that record with its type, which sets its Battle Value
// (MegaMek 48fcb2f64 MekBVCalculator: bimodal LAMs keep ordinary Mek movement).
const lamSnapshot = mechSnapshot.extend({
  configuration: z.literal('LAM'),
  lamType: z.string().optional(),
});

// Keep the Mech object above unchanged: callers pin its exact 22-key shape
// (original 21 keys plus C4-approved optional riscHeatSinkOverrideKit).
const native = UnitContract.options[1].def.left;
const nativeArmor = native.shape.armor.unwrap();
const mechPaidTonnage = mech.shape.armor.def.left.shape.paidTonnage;
// Editor paid armor tonnage is a portable library fact, never part of strict
// recorded combat snapshots (MegaMek 48fcb2f64 TestEntity.java:584-586,
// TestAero.java:1108, TestSmallCraft.java:844).
const recordedNativeArmor = nativeArmor
  .and(z.object({ paidTonnage: z.never().optional() }))
  .refine(
    (armor) => !('paidTonnage' in armor),
    'armor.paidTonnage is not part of recorded combat snapshots',
  );
const mp = mech.shape.movement.shape.walk;
const nativeMovement = native.shape.movement
  .unwrap()
  .extend({
    cruiseMP: mp.optional(),
    flankMP: mp.optional(),
    safeThrust: mp.optional(),
    maxThrust: mp.optional(),
  })
  .strict();
const nativeSnapshot = native
  .omit({
    schemaVersion: true,
    fluff: true,
    source: true,
    mulId: true,
    role: true,
    sourceDefinition: true,
    componentTechBases: true,
    crewSeats: true,
    // Same R2 OmniMek facts as the BattleMech snapshot above: not part of recorded vehicle or aerospace construction.
    baseChassisHeatSinks: true,
    clanName: true,
    // BattleMech-only RISC kit (Mek.java:6619-6625): never part of recorded vehicle or aerospace snapshots.
    riscHeatSinkOverrideKit: true,
    fullHeadEjection: true,
    configuration: true,
    gyro: true,
    criticalSlots: true,
  })
  .required({
    chassis: true,
    tonnage: true,
    engine: true,
    armor: true,
    equipment: true,
  })
  .extend({
    armor: recordedNativeArmor,
    movement: nativeMovement,
    motionType: z.string().min(1),
    equipment: native.shape.equipment
      .unwrap()
      .element.extend(recordedFacing)
      .array(),
  })
  .strict();
const vehicleSnapshot = nativeSnapshot
  .extend({
    family: z.literal('vehicles'),
    unitType: z.enum(UNIT_DEFINITION_FAMILIES.vehicles.unitTypes),
    motionType: z.enum(GroundMotionType),
    movement: nativeMovement.extend({ cruiseMP: mp }),
  })
  .refine(
    (value) =>
      value.armor.byLocation !== undefined &&
      UnitContract.safeParse(value).success,
    'Vehicle armor.byLocation required',
  );
const aerospaceSnapshotBase = nativeSnapshot.extend({
  family: z.literal('aerospace'),
  unitType: z.enum(UNIT_DEFINITION_FAMILIES.aerospace.unitTypes),
  subType: z.string().optional(),
  structuralIntegrity: ARMOR_POINTS.optional(),
  movement: nativeMovement.extend({ safeThrust: mp }),
  fuel: native.shape.fuel.unwrap(),
  heatSinks: native.shape.heatSinks.unwrap(),
});
const aerospaceSnapshot = aerospaceSnapshotBase.refine(
  (value) =>
    value.armor.byArc !== undefined && UnitContract.safeParse(value).success,
  'Aerospace armor.byArc required',
);

const snapshotSchemas = [
  mechSnapshot,
  lamSnapshot,
  vehicleSnapshot,
  aerospaceSnapshot,
  infantrySnapshot,
  battleArmorSnapshot,
  protoMechSnapshot,
] as const;
export const recordedCustomCombatSnapshotSchema = z.union(snapshotSchemas);
// Saved BattleMechs may carry boolean false for the optional RISC heat sink
// override kit (the recorded protocol carries the key only when true) and
// optional uniform armor.paidTonnage (projected away before recorded combat)
// so legacy recorded bytes stay identical.
const savedMechFields = {
  riscHeatSinkOverrideKit: z.boolean().optional(),
  armor: customCombatSnapshotSchema.shape.armor
    .extend({ paidTonnage: mechPaidTonnage })
    .strict(),
};
const savedMech = mechSnapshot.extend(savedMechFields);
const savedLam = lamSnapshot.extend(savedMechFields);
// Saved vehicles can state the combat default explicitly. The recorded
// protocol has no jumpMP key. Only zero is equivalent to omitting it in
// contractVehicleToBVUnit. Refuse any value that would change movement.
const savedVehicle = vehicleSnapshot.safeExtend({
  movement: vehicleSnapshot.shape.movement
    .extend({ jumpMP: z.literal(0).optional() })
    .transform(({ jumpMP: _default, ...movement }) => movement),
});
// Saved uniform fighters and Small Craft may carry portable armor.paidTonnage;
// project it away before recorded combat while keeping Fixed-Wing Support
// (TestSupportVehicle.java:773-774,1563-1565) and patchwork out of scope.
const savedAerospace = aerospaceSnapshotBase
  .extend({
    armor: nativeArmor,
  })
  .refine(
    (value) =>
      value.armor.byArc !== undefined &&
      UnitContract.safeParse(value).success &&
      (value.subType !== 'FixedWingSupport' || !('paidTonnage' in value.armor)),
    'Aerospace armor.byArc required',
  );
const librarySchemas = [
  savedMech,
  savedLam,
  savedVehicle,
  savedAerospace,
  infantrySnapshot,
  battleArmorSnapshot,
  protoMechSnapshot,
];
export type CustomCombatSnapshot = z.infer<
  typeof recordedCustomCombatSnapshotSchema
>;

export function customCombatSnapshotFamily(
  snapshot: CustomCombatSnapshot,
): UnitFamily {
  return 'family' in snapshot ? snapshot.family : 'battlemechs';
}

export function isCustomCombatReference(reference: string): boolean {
  return parseUnitReference(reference).id.startsWith('custom-');
}

export function snapshotRefError(
  snapshot: CustomCombatSnapshot,
  ref: string,
): 'identity' | 'family' | null {
  const { id, family } = parseUnitReference(ref);
  if (!isCustomCombatReference(ref) || snapshot.id !== id) return 'identity';
  return (family ?? 'battlemechs') === customCombatSnapshotFamily(snapshot)
    ? null
    : 'family';
}

function stripLibrarySnapshotFields({
  weaponQuirks,
  ...rest
}: Record<string, unknown>): Record<string, unknown> {
  // An empty list is no quirk: the record has no key for it.
  const data =
    weaponQuirks && Object.keys(weaponQuirks).length > 0
      ? { ...rest, weaponQuirks }
      : rest;
  const withoutRiscFalse =
    'riscHeatSinkOverrideKit' in data && data.riscHeatSinkOverrideKit !== true
      ? (({ riscHeatSinkOverrideKit: _absent, ...rest }) => rest)(data)
      : data;
  const armor = withoutRiscFalse.armor;
  if (typeof armor === 'object' && armor !== null && 'paidTonnage' in armor) {
    const { paidTonnage: _paid, ...recordedArmor } = armor as Record<
      string,
      unknown
    >;
    return { ...withoutRiscFalse, armor: recordedArmor };
  }
  return withoutRiscFalse;
}

// Built once: Zod compiles every new schema again on its first use.
const strippedLibrarySchemas = librarySchemas.map((schema) => schema.strip());

/** Strip unknown/library keys, then accept only the strict recorded snapshot. */
export function projectCustomCombatSnapshot(
  payload: unknown,
): CustomCombatSnapshot | null {
  if (
    typeof payload === 'object' &&
    payload !== null &&
    'schemaVersion' in payload &&
    !mech.shape.schemaVersion.safeParse(payload.schemaVersion).success
  )
    return null;
  for (const schema of strippedLibrarySchemas) {
    const projected = schema.safeParse(payload);
    if (!projected.success) continue;
    const candidate = stripLibrarySnapshotFields(
      projected.data as Record<string, unknown>,
    );
    const recorded = recordedCustomCombatSnapshotSchema.safeParse(candidate);
    if (recorded.success) return recorded.data;
  }
  return null;
}
