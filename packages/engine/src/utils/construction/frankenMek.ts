/**
 * Building a FrankenMek: a BattleMech whose locations come from 'Mechs of
 * different tonnage. Who may be one and which tonnage each location may state
 * follow MegaMek 48fcb2f64 (Mek.java, TestMek.java) and MegaMekLab 62bf1936
 * (BMChassisView.java, BMStructureTab.java).
 */
import type { IArmorAllocation } from '@/types/construction/ArmorAllocation';
import type { ISerializedStructure } from '@/types/unit/UnitSerialization';

import {
  getInternalStructureDefinition,
  InternalStructureType,
  mapDonorStructureType,
} from '@/types/construction/InternalStructureType';
import {
  getLocationsForConfig,
  isLegLocation,
  MechConfiguration,
  MechLocation,
} from '@/types/construction/MechConfigurationSystem';
import { RulesLevel } from '@/types/enums/RulesLevel';

import { getMaxArmorForLocation } from './armorCalculations/limits';
import {
  calculateJumpJetWeight,
  type JumpJetType,
} from './movementCalculations';
import {
  defaultFrankenTonnage,
  frankenDonorTonnage,
  frankenDonorTypeName,
  frankenJumpJetTonnage,
  frankenLocationKey,
  isFrankenLegKey,
} from './structureCalculations';

const OMNI_REFUSAL = 'An OmniMek cannot be a FrankenMek.';

/** Why this design may not be a FrankenMek; undefined when it may. Mek.java:586
 * asks for Experimental or Unofficial, TestMek.java:617 refuses an OmniMek. */
export function frankenMekRefusal(unit: {
  readonly isOmni: boolean;
  readonly rulesLevel: RulesLevel;
  readonly unofficial: boolean;
}): string | undefined {
  if (unit.isOmni) return OMNI_REFUSAL;
  if (unit.rulesLevel !== RulesLevel.EXPERIMENTAL && !unit.unofficial)
    return 'A FrankenMek needs the Experimental rules level. Pick it on the Overview tab.';
  return undefined;
}

/** One critical slot of structure and its type (`InternalStructureType`). */
export interface IStructureSlot {
  readonly location: MechLocation;
  readonly type: string;
}

/** What MegaMek refuses in a finished FrankenMek (TestMek.java:589-644); empty
 * for any other design. Clan Endo-Composite counts as Endo-Composite. */
export function frankenMekFaults(
  unit: {
    readonly frankenStructure?: ISerializedStructure;
    readonly tonnage: number;
    readonly configuration: MechConfiguration;
    readonly isOmni: boolean;
  },
  slots: readonly IStructureSlot[],
): string[] {
  const { frankenStructure: structure, tonnage, configuration, isOmni } = unit;
  if (!structure) return [];
  const donorTonnage = (location: MechLocation) =>
    frankenDonorTonnage(tonnage, structure.locationTonnage ?? {}, location);
  const center = donorTonnage(MechLocation.CENTER_TORSO);
  const faults = isOmni ? [OMNI_REFUSAL] : [];
  for (const location of getLocationsForConfig(configuration)) {
    const donor = donorTonnage(location);
    if (center <= 100 && donor > 100) {
      faults.push(
        `The ${location} comes from a ${donor}-ton 'Mech. With a center torso of 100 tons or less, 100 tons is the most.`,
      );
    }
    if (isLegLocation(location) && donor < center) {
      faults.push(
        `The ${location} comes from a ${donor}-ton 'Mech. A leg cannot come from a 'Mech lighter than the center torso (${center} tons).`,
      );
    }
    const type = mapDonorStructureType(
      frankenDonorTypeName(structure, location),
    );
    const takesSlots = getInternalStructureDefinition(type)?.criticalSlots;
    const here = slots.filter((slot) => slot.location === location);
    if (takesSlots ? here.some((slot) => slot.type !== type) : here.length) {
      faults.push(
        `The structure slots in the ${location} do not match its structure type.`,
      );
    }
  }
  return faults;
}

/** Every location at the 'Mech's own tonnage and structure type
 * (Mek.java:591-657). */
export function createFrankenStructure(
  tonnage: number,
  configuration: MechConfiguration,
  type: string,
): ISerializedStructure {
  const keys = getLocationsForConfig(configuration).map(frankenLocationKey);
  const donor = defaultFrankenTonnage(tonnage);
  return {
    type,
    locationTonnage: Object.fromEntries(keys.map((key) => [key, donor])),
    typeByLocation: Object.fromEntries(keys.map((key) => [key, type])),
  };
}

/** The donor tonnage a location may state. Above a 100t center torso the other
 * locations may reach 200t; a leg is at least the center torso
 * (Mek.java:684-706, 756-758; TestMek.java:620-640). */
export function frankenTonnageRange(
  structure: ISerializedStructure,
  tonnage: number,
  configuration: MechConfiguration,
  location: MechLocation,
): { readonly min: number; readonly max: number } {
  const centerTorso = frankenDonorTonnage(
    tonnage,
    structure.locationTonnage ?? {},
    MechLocation.CENTER_TORSO,
  );
  const isLeg = isFrankenLegKey(frankenLocationKey(location), configuration);
  return {
    min: isLeg ? centerTorso : 10,
    max: centerTorso <= 100 ? 100 : 200,
  };
}

/** One location's donor tonnage, held within its range. The center torso is
 * the 'Mech's own tonnage and is not set here (BMStructureTab.java:983-990). */
export function setFrankenDonorTonnage(
  structure: ISerializedStructure,
  tonnage: number,
  configuration: MechConfiguration,
  location: MechLocation,
  value: number,
): ISerializedStructure {
  if (location === MechLocation.CENTER_TORSO || !Number.isFinite(value))
    return structure;
  const { min, max } = frankenTonnageRange(
    structure,
    tonnage,
    configuration,
    location,
  );
  const key = frankenLocationKey(location);
  return {
    ...structure,
    locationTonnage: {
      ...structure.locationTonnage,
      [key]: Math.max(min, Math.min(max, Math.round(value))),
    },
    // Weight reads a location's tonnage only where its type is stated.
    typeByLocation: {
      ...structure.typeByLocation,
      ...statedTypes(structure, configuration),
    },
  };
}

/** Every location's structure type by name, as weight reads it. */
function statedTypes(
  structure: ISerializedStructure,
  configuration: MechConfiguration,
): Record<string, string> {
  return Object.fromEntries(
    getLocationsForConfig(configuration).map((location) => [
      frankenLocationKey(location),
      frankenDonorTypeName(structure, location),
    ]),
  );
}

/** One location's structure type by name. The whole 'Mech is of that type once
 * every location has it (Mek.java:841-849, 969-974). */
export function setFrankenDonorType(
  structure: ISerializedStructure,
  configuration: MechConfiguration,
  location: MechLocation,
  type: string,
): ISerializedStructure {
  const typeByLocation = {
    ...statedTypes(structure, configuration),
    [frankenLocationKey(location)]: type,
  };
  const uniform = new Set(Object.values(typeByLocation)).size === 1;
  return { ...structure, ...(uniform ? { type } : {}), typeByLocation };
}

/** The critical slots a structure type takes in one location of a FrankenMek
 * (Mek.java:802-838). Clan Endo Steel and Endo-Composite have none in the head
 * and one elsewhere. */
export function frankenStructureSlots(
  type: InternalStructureType,
  location: MechLocation,
): number {
  switch (type) {
    case InternalStructureType.ENDO_STEEL_IS:
      if (SIDE_TORSOS.has(location)) return 3;
      return ARMS.has(location) ? 2 : 1;
    case InternalStructureType.ENDO_STEEL_CLAN:
    case InternalStructureType.ENDO_COMPOSITE:
      return location === MechLocation.HEAD ? 0 : 1;
    default:
      return 0;
  }
}

const SIDE_TORSOS: ReadonlySet<MechLocation> = new Set([
  MechLocation.LEFT_TORSO,
  MechLocation.RIGHT_TORSO,
]);
const ARMS: ReadonlySet<MechLocation> = new Set([
  MechLocation.LEFT_ARM,
  MechLocation.RIGHT_ARM,
]);

/** Whether the locations use different structure types. */
export function hasHybridStructure(structure: ISerializedStructure): boolean {
  return Object.values(structure.typeByLocation ?? {}).some(
    (type) => type !== structure.type,
  );
}

/**
 * What unlike legs add to every piloting roll: 2 when the left and right leg
 * (a quad's rear ones) come from 'Mechs of different tonnage, else 1 when any
 * two legs differ in tonnage or structure. MegaMek 48fcb2f64
 * Mek.java:1011-1049, 4119-4128. It also compares the donors' names, which we
 * do not keep; no published design states one.
 */
export function unlikeLegsModifier(
  structure: ISerializedStructure,
  tonnage: number,
  configuration: MechConfiguration,
): 0 | 1 | 2 {
  const donors = structure.locationTonnage;
  if (!donors) return 0;
  const legs = getLocationsForConfig(configuration).filter(isLegLocation);
  const donorTonnage = (leg: MechLocation) =>
    frankenDonorTonnage(tonnage, donors, leg);
  const pair = legs.filter((leg) => MAIN_LEGS.has(leg)).map(donorTonnage);
  if (new Set(pair).size > 1) return 2;
  const kinds = legs.map(
    (leg) => `${donorTonnage(leg)} ${donorKind(structure, leg)}`,
  );
  return new Set(kinds).size > 1 ? 1 : 0;
}

/** The structure type of a location, told apart by tech base. */
function donorKind(
  structure: ISerializedStructure,
  location: MechLocation,
): string {
  const type = frankenDonorTypeName(structure, location);
  return `${mapDonorStructureType(type)}${/clan/i.test(type) ? ' (Clan)' : ''}`;
}

const MAIN_LEGS: ReadonlySet<MechLocation> = new Set([
  MechLocation.LEFT_LEG,
  MechLocation.RIGHT_LEG,
  MechLocation.REAR_LEFT_LEG,
  MechLocation.REAR_RIGHT_LEG,
]);

/** The weight of jump jets or UMUs at these locations, each by its location's
 * donor tonnage in a FrankenMek (MiscType.java:496, 856-892). */
export function placedJetWeight(
  tonnage: number,
  structure: ISerializedStructure | undefined,
  locations: readonly MechLocation[],
  type: JumpJetType,
): number {
  const donors = structure?.locationTonnage;
  if (!donors) return calculateJumpJetWeight(tonnage, locations.length, type);
  return locations.reduce(
    (total, location) =>
      total +
      calculateJumpJetWeight(
        frankenJumpJetTonnage(tonnage, donors, location),
        1,
        type,
      ),
    0,
  );
}

const REAR_ARMOR_KEYS: Partial<Record<MechLocation, string>> = {
  [MechLocation.CENTER_TORSO]: 'centerTorsoRear',
  [MechLocation.LEFT_TORSO]: 'leftTorsoRear',
  [MechLocation.RIGHT_TORSO]: 'rightTorsoRear',
};

/** The armor with every location brought down to what its structure can hold;
 * a torso loses front and rear evenly, the larger side first
 * (BMStructureTab.java:1004-1052). */
export function fitArmorToStructure(
  allocation: IArmorAllocation,
  tonnage: number,
  configuration: MechConfiguration,
  frankenStructure?: ISerializedStructure,
): IArmorAllocation {
  const fitted = { ...allocation };
  for (const location of getLocationsForConfig(configuration)) {
    const rearKey = REAR_ARMOR_KEYS[location];
    const front = fitted[location] ?? 0;
    const rear = rearKey ? (fitted[rearKey] ?? 0) : 0;
    const excess =
      front +
      rear -
      getMaxArmorForLocation(tonnage, location, {
        configuration,
        frankenStructure,
      });
    if (excess <= 0) continue;
    const larger = Math.ceil(excess / 2);
    let fromFront = front >= rear ? larger : excess - larger;
    fromFront = Math.min(front, Math.max(fromFront, excess - rear));
    fitted[location] = front - fromFront;
    if (rearKey) fitted[rearKey] = rear - (excess - fromFront);
  }
  return fitted;
}
