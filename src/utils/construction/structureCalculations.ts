import type { ISerializedStructure } from '@/types/unit/UnitSerialization';

import {
  InternalStructureType,
  mapDonorStructureType,
} from '@/types/construction/InternalStructureType';
import {
  getLocationsForConfig,
  isLegLocation,
  MechConfiguration,
  MechLocation,
} from '@/types/construction/MechConfigurationSystem';
import { ceilToHalfTon } from '@/utils/physical/weightUtils';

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
function defaultFrankenTonnage(tonnage: number): number {
  return Math.max(10, Math.ceil(tonnage));
}

/** BattleMech structure mass; callers retain their own admission checks.
 * @spec openspec/specs/internal-structure-system/spec.md
 */
export function calculateStructureWeight(
  tonnage: number,
  structureType: InternalStructureType,
  context?: IStructureWeightContext,
): number {
  const structure = context?.frankenStructure;
  const configuration = context?.configuration ?? MechConfiguration.BIPED;
  if (structure?.typeByLocation === undefined) {
    return nativeFullStructureWeight(tonnage, structureType, configuration);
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
    const donorTonnage =
      declared === undefined
        ? defaultTonnage
        : Math.max(10, structure.locationTonnage?.[key] ?? defaultTonnage);
    const fullDonorWeight = nativeFullStructureWeight(
      donorTonnage,
      donorType,
      configuration,
    );
    weight += fullDonorWeight * fraction;
  }
  // TestMek.java:118-139: round each full donor first, and the ordered sum last.
  return ceilToHalfTon(weight);
}

/** Mek.locationIsLeg by key: LL/RL (Mek), plus CL on a tripod (TripodMek.java:101-103). On a quad the
 * arm indices are the front legs (QuadMek.java:265-268), the STRUCTURE_SECTIONS alias pairs. */
function isFrankenLegKey(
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

/** Structure.java:65-108; expression order is significant before half-ton ceiling. */
function nativeFullStructureWeight(
  tonnage: number,
  type: InternalStructureType,
  configuration: MechConfiguration,
): number {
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
  return ceilToHalfTon(weight * multiplier);
}
