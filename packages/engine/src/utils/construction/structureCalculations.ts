import type { ISerializedStructure } from '@/types/unit/UnitSerialization';

import {
  InternalStructureType,
  STRUCTURE_POINTS_TABLE,
  mapDonorStructureType,
} from '@/types/construction/InternalStructureType';
import {
  getLocationsForConfig,
  isLegLocation,
  MechConfiguration,
  MechLocation,
} from '@/types/construction/MechConfigurationSystem';
import {
  ceilToHalfTon,
  ceilVerifierHalfTon,
  isValidWeight,
} from '@/utils/physical/weightUtils';

/** Optional source facts carried by configuration-aware structure callers. */
export interface IStructureWeightContext {
  readonly configuration?: MechConfiguration;
  readonly frankenStructure?: ISerializedStructure;
}

// Mek.java:1052-1060 in native index order. A tripod's ninth location has zero share.
// The aliases identify the same native limb indices in Quad/QuadVee configurations.
const STRUCTURE_SECTIONS = [
  ['HEAD', undefined, 0.05],
  ['CENTER_TORSO', undefined, 0.25],
  ['RIGHT_TORSO', undefined, 0.15],
  ['LEFT_TORSO', undefined, 0.15],
  ['RIGHT_ARM', 'FRONT_RIGHT_LEG', 0.1],
  ['LEFT_ARM', 'FRONT_LEFT_LEG', 0.1],
  ['RIGHT_LEG', 'REAR_RIGHT_LEG', 0.1],
  ['LEFT_LEG', 'REAR_LEFT_LEG', 0.1],
] as const;

/** Mek.java:655-657: a FrankenMek donor's default tonnage. */
export function defaultFrankenTonnage(tonnage: number): number {
  return Math.max(10, Math.ceil(tonnage));
}

const LOCATION_SERIALIZED_KEY: Partial<Record<MechLocation, string>> = {
  [MechLocation.HEAD]: 'HEAD',
  [MechLocation.CENTER_TORSO]: 'CENTER_TORSO',
  [MechLocation.LEFT_TORSO]: 'LEFT_TORSO',
  [MechLocation.RIGHT_TORSO]: 'RIGHT_TORSO',
  [MechLocation.LEFT_ARM]: 'LEFT_ARM',
  [MechLocation.RIGHT_ARM]: 'RIGHT_ARM',
  [MechLocation.LEFT_LEG]: 'LEFT_LEG',
  [MechLocation.RIGHT_LEG]: 'RIGHT_LEG',
  [MechLocation.FRONT_LEFT_LEG]: 'FRONT_LEFT_LEG',
  [MechLocation.FRONT_RIGHT_LEG]: 'FRONT_RIGHT_LEG',
  [MechLocation.REAR_LEFT_LEG]: 'REAR_LEFT_LEG',
  [MechLocation.REAR_RIGHT_LEG]: 'REAR_RIGHT_LEG',
  [MechLocation.CENTER_LEG]: 'CENTER_LEG',
};

const QUAD_NATIVE_KEY_BY_ALIAS: Readonly<Record<string, string>> = {
  FRONT_RIGHT_LEG: 'RIGHT_ARM',
  FRONT_LEFT_LEG: 'LEFT_ARM',
  REAR_RIGHT_LEG: 'RIGHT_LEG',
  REAR_LEFT_LEG: 'LEFT_LEG',
};

/** The name a FrankenMek's per-location facts use for a location. */
export function frankenLocationKey(location: MechLocation): string {
  return LOCATION_SERIALIZED_KEY[location] ?? location;
}

/** The donor tonnage stated for a location key; a quad's front and rear legs
 * also answer to the arm and leg names. */
export function declaredDonorTonnage(
  locationTonnage: Readonly<Record<string, number>>,
  key: string,
): number | undefined {
  const nativeAlias = QUAD_NATIVE_KEY_BY_ALIAS[key];
  return (
    locationTonnage[key] ??
    (nativeAlias !== undefined ? locationTonnage[nativeAlias] : undefined)
  );
}

/** The tonnage whose structure table row a donor uses: its own when the table
 * has one, else the next five up, within 10 to 200. */
export function frankenTableTonnage(donorTonnage: number): number {
  const sanitized = Math.max(10, Math.ceil(donorTonnage));
  return STRUCTURE_POINTS_TABLE[sanitized] !== undefined
    ? sanitized
    : Math.max(10, Math.min(200, Math.floor((sanitized + 4) / 5) * 5));
}

/** The tonnage of the 'Mech a location came from: the stated value, else the
 * default (MegaMek 48fcb2f64 Mek.java:655-676). */
export function frankenDonorTonnage(
  tonnage: number,
  locationTonnage: Readonly<Record<string, number>>,
  location: MechLocation,
): number {
  const declared = declaredDonorTonnage(
    locationTonnage,
    frankenLocationKey(location),
  );
  return declared === undefined
    ? defaultFrankenTonnage(tonnage)
    : Math.max(10, Math.ceil(declared));
}

/** The structure type a location came with, as stated; the 'Mech's own where
 * none is. */
export function frankenDonorTypeName(
  structure: ISerializedStructure,
  location: MechLocation,
): string {
  const key = frankenLocationKey(location);
  const alias = QUAD_NATIVE_KEY_BY_ALIAS[key];
  const types = structure.typeByLocation ?? {};
  return (
    types[key] ??
    (alias === undefined ? undefined : types[alias]) ??
    structure.type
  );
}

/** The tonnage that sets the weight of a jump jet in a FrankenMek location:
 * its donor's, never more than the center torso's (MiscType.java:856-865). */
export function frankenJumpJetTonnage(
  tonnage: number,
  locationTonnage: Readonly<Record<string, number>>,
  location: MechLocation,
): number {
  return Math.min(
    frankenDonorTonnage(tonnage, locationTonnage, location),
    frankenDonorTonnage(tonnage, locationTonnage, MechLocation.CENTER_TORSO),
  );
}

/**
 * Total FrankenMek internal structure points across every location for the
 * configuration. Each location uses its own sanitized donor tonnage, falling
 * back to `defaultFrankenTonnage(tonnage)` and nearest-5 clamp `[10, 200]`
 * (MegaMek 48fcb2f64 Mek.java:655-657, 676, 1062-1128).
 */
export function calculateFrankenStructurePoints(
  tonnage: number,
  configuration: MechConfiguration,
  locationTonnage: Readonly<Record<string, number>>,
): number {
  let total = 0;
  for (const location of getLocationsForConfig(configuration)) {
    const donorTonnage = frankenDonorTonnage(
      tonnage,
      locationTonnage,
      location,
    );
    const row = STRUCTURE_POINTS_TABLE[frankenTableTonnage(donorTonnage)];
    if (!row) continue;
    if (location === MechLocation.HEAD) total += row.head;
    else if (location === MechLocation.CENTER_TORSO) total += row.centerTorso;
    else if (
      location === MechLocation.LEFT_TORSO ||
      location === MechLocation.RIGHT_TORSO
    ) {
      total += row.sideTorso;
    } else if (isLegLocation(location)) {
      total += row.leg;
    } else {
      total += row.arm;
    }
  }
  return total;
}

/** BattleMech structure mass; callers retain their own admission checks.
 */
export function calculateStructureWeight(
  tonnage: number,
  structureType: InternalStructureType,
  context?: IStructureWeightContext,
): number {
  return structureMass(tonnage, structureType, context, ceilToHalfTon);
}

/** Diagnostic counterpart for direct comparison with the pinned verifier.
 * The production and reference paths use the same donor and multiplier rules. */
export function calculateVerifierStructureWeight(
  tonnage: number,
  structureType: InternalStructureType,
  context?: IStructureWeightContext,
): number {
  return structureMass(tonnage, structureType, context, ceilVerifierHalfTon);
}

function structureMass(
  tonnage: number,
  structureType: InternalStructureType,
  context: IStructureWeightContext | undefined,
  ceiling: (weight: number) => number,
): number {
  if (!isValidWeight(tonnage)) {
    return Number.NaN;
  }
  const structure = context?.frankenStructure;
  const configuration = context?.configuration ?? MechConfiguration.BIPED;
  if (structure?.typeByLocation === undefined) {
    return nativeFullStructureWeight(
      tonnage,
      structureType,
      configuration,
      ceiling,
    );
  }

  const types = structure.typeByLocation;
  const locations = getLocationsForConfig(configuration);
  const defaultType = mapDonorStructureType(structure.type);
  const defaultTonnage = defaultFrankenTonnage(tonnage);
  let weight = 0;
  for (const [native, alias, fraction] of STRUCTURE_SECTIONS) {
    const location = locations.includes(MechLocation[native])
      ? native
      : alias && locations.includes(MechLocation[alias])
        ? alias
        : undefined;
    if (location === undefined) continue;
    const key = types[location] !== undefined ? location : native;
    const declared = types[key];
    const donorType =
      declared === undefined ? defaultType : mapDonorStructureType(declared);
    // MtfFile.java:669-691 ignores scalar Hybrid entries, including their tonnages.
    const declaredTonnage = structure.locationTonnage?.[key];
    if (
      declared !== undefined &&
      declaredTonnage !== undefined &&
      !isValidWeight(declaredTonnage)
    ) {
      return Number.NaN;
    }
    const donorTonnage =
      declared === undefined
        ? defaultTonnage
        : Math.max(10, declaredTonnage ?? defaultTonnage);
    const fullDonorWeight = nativeFullStructureWeight(
      donorTonnage,
      donorType,
      configuration,
      ceiling,
    );
    if (!Number.isFinite(fullDonorWeight)) {
      return Number.NaN;
    }
    weight += fullDonorWeight * fraction;
  }
  if (!Number.isFinite(weight * 2)) {
    return Number.NaN;
  }
  // MegaMek 48fcb2f64 TestMek.java:118-138 + TestEntity.java:339-341: round each
  // full donor first, then apply the same ceiling to the complete sum.
  return ceiling(weight);
}

/** Mek.locationIsLeg by key: LL/RL (Mek), plus CL on a tripod (TripodMek.java:101-103). On a quad the
 * arm indices are the front legs (QuadMek.java:265-268), the STRUCTURE_SECTIONS alias pairs. */
export function isFrankenLegKey(
  key: string,
  configuration: MechConfiguration,
): boolean {
  const location = MechLocation[key as keyof typeof MechLocation];
  if (location !== undefined && isLegLocation(location)) return true;
  return (
    (configuration === MechConfiguration.QUAD ||
      configuration === MechConfiguration.QUADVEE) &&
    STRUCTURE_SECTIONS.some(
      ([native, alias]) => native === key && alias !== undefined,
    )
  );
}

/** FrankenMek donor tonnage after a chassis tonnage change. Mek.java:712-723
 * (syncMatchingFrankenMekStructureTonnageToChassis, matching the old centre torso; the new value is
 * the default tonnage), then the centre-torso clamp of Mek.java:742-775: other locations at most 100
 * (200 when the centre torso is over 100), legs at least the centre torso, with legs per Mek,
 * QuadMek.java:265-268 and TripodMek.java:101-103. Donors that did not match keep their tonnage.
 */
export function syncFrankenStructureToChassis(
  structure: ISerializedStructure,
  oldTonnage: number,
  newTonnage: number,
  configuration: MechConfiguration = MechConfiguration.BIPED,
): ISerializedStructure {
  const tonnage = structure.locationTonnage;
  if (tonnage === undefined) return structure;
  const centerTorso = defaultFrankenTonnage(newTonnage);
  const matching = tonnage.CENTER_TORSO ?? defaultFrankenTonnage(oldTonnage);
  const maximum = centerTorso <= 100 ? 100 : 200;
  const synced: Record<string, number> = {};
  for (const [key, value] of Object.entries(tonnage)) {
    let next = value === matching ? centerTorso : value;
    if (key === 'CENTER_TORSO') next = centerTorso;
    else if (next > maximum) next = maximum;
    if (isFrankenLegKey(key, configuration) && next < centerTorso)
      next = centerTorso;
    synced[key] = next;
  }
  return { ...structure, locationTonnage: synced };
}

/**
 * MegaMek 48fcb2f64 Structure.java:65-108 + TestEntity.java:339-349:
 * expression order is significant before raw Ceil.HALF_TON (no RoundWeight.truncate).
 */
function nativeFullStructureWeight(
  tonnage: number,
  type: InternalStructureType,
  configuration: MechConfiguration,
  ceiling: (weight: number) => number,
): number {
  if (!isValidWeight(tonnage)) {
    return Number.NaN;
  }
  if (tonnage === 0) {
    return 0;
  }
  const superheavy = tonnage > 100;
  const multiplier = configuration === MechConfiguration.TRIPOD ? 1.1 : 1;
  let weight: number;
  switch (type) {
    case InternalStructureType.ENDO_STEEL_IS:
    case InternalStructureType.ENDO_STEEL_CLAN:
      weight = tonnage / (superheavy ? 10 : 20);
      break;
    case InternalStructureType.REINFORCED:
      weight = tonnage / 5;
      break;
    case InternalStructureType.COMPOSITE:
      weight = tonnage / 20;
      break;
    case InternalStructureType.INDUSTRIAL:
      weight = tonnage / (superheavy ? 2.5 : 5);
      break;
    case InternalStructureType.ENDO_COMPOSITE:
      weight = (tonnage / 10) * (superheavy ? 1.5 : 0.75);
      break;
    default:
      weight = tonnage / (superheavy ? 5 : 10);
  }
  const scaled = weight * multiplier;
  return Number.isFinite(scaled * 2) ? ceiling(scaled) : Number.NaN;
}
