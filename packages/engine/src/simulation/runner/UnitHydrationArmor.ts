import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IUnitGameState } from '@/types/gameplay';
import type { ISerializedStructure } from '@/types/unit/UnitSerialization';

import {
  isTripodUnitData,
  mekChassisIdentityFromUnitData,
} from '@/engine/adapters/CompendiumAdapter.unitIdentity';
import { decodeNativeArmorType } from '@/services/conversion/BlkArmorCodes';
import { normalizeLocation } from '@/services/conversion/MTFParser.mapping';
import {
  getStructurePoints,
  STRUCTURE_POINTS_TABLE,
} from '@/types/construction/InternalStructureType';
import { getLocationsForConfig } from '@/types/construction/mechConfigHelpers';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import {
  getBattleMechLocationStructurePoints,
  type IBattleMechArmorLimitOptions,
} from '@/utils/construction/armorCalculations/limits';
import { specialArmorFor } from '@/utils/gameplay/damage/specialArmor';

import {
  CATALOG_TO_RUNNER_LOC,
  runnerCriticalLocationFromCatalogLocation,
} from './UnitHydrationLocations';

type ArmorAllocationEntry = number | { front?: number; rear?: number };

/**
 * A 'Mech's armor allocation under location enum keys. A catalog file keys a
 * quad's legs `FLL`; a saved design keys them `Front Left Leg`, and also
 * writes a zero for every location its configuration lacks. Those zeros are
 * left out, so they cannot overwrite a leg that shares a combat location.
 */
export function mechArmorAllocation(
  fullUnit: IFullUnit,
): Record<string, ArmorAllocationEntry> | undefined {
  const allocation = (
    fullUnit.armor as
      | { allocation?: Record<string, ArmorAllocationEntry> }
      | undefined
  )?.allocation;
  if (!allocation) return undefined;
  const configuration = Object.values(MechConfiguration).find(
    (value) => value === fullUnit.configuration,
  );
  const chassisLocations =
    configuration &&
    new Set(getLocationsForConfig(configuration).map(normalizeLocation));
  return Object.fromEntries(
    Object.entries(allocation).flatMap(([key, value]) => {
      const location = normalizeLocation(key);
      return value === 0 && chassisLocations?.has(location) === false
        ? []
        : [[location, value]];
    }),
  );
}

export function hydrateArmorFromFullUnit(fullUnit: IFullUnit): {
  readonly armor: Record<string, number>;
  readonly totalArmor: number;
  readonly locationCount: number;
} {
  const armorBlock = mechArmorAllocation(fullUnit);
  const armor: Record<string, number> = {};
  let total = 0;
  let locationCount = 0;

  if (!armorBlock) {
    return { armor, totalArmor: 0, locationCount: 0 };
  }

  for (const [catalogLoc, value] of Object.entries(armorBlock)) {
    const runnerLoc = CATALOG_TO_RUNNER_LOC[catalogLoc];
    if (!runnerLoc) continue;
    if (typeof value === 'number') {
      armor[runnerLoc] = value;
      total += value;
      locationCount++;
    } else if (value && typeof value === 'object') {
      const front = value.front ?? 0;
      const rear = value.rear ?? 0;
      armor[runnerLoc] = front;
      total += front;
      locationCount++;
      if (rear > 0) {
        armor[`${runnerLoc}_rear`] = rear;
        total += rear;
        locationCount++;
      }
    }
  }
  return { armor, totalArmor: total, locationCount };
}

/**
 * Armor type for each combat location in `armor`, rear facings included. A
 * patchwork unit states a type code per catalog location; any other unit has
 * one type all over.
 */
export function hydrateArmorTypeByLocationFromFullUnit(
  fullUnit: IFullUnit,
  armor: Readonly<Record<string, number>>,
): IUnitGameState['armorTypeByLocation'] | undefined {
  const source = fullUnit.armor as
    | { type?: unknown; typeByLocation?: Readonly<Record<string, number>> }
    | undefined;
  const armorType = source?.type;
  if (typeof armorType !== 'string' || armorType.length === 0) {
    return undefined;
  }

  const patches = new Map(
    Object.entries(source?.typeByLocation ?? {}).map(([location, code]) => [
      CATALOG_TO_RUNNER_LOC[location],
      decodeNativeArmorType(code, false),
    ]),
  );
  return Object.fromEntries(
    Object.keys(armor).map((location) => [
      location,
      patches.get(location.replace(/_rear$/, '')) ?? armorType,
    ]),
  );
}

/**
 * Whether hardened armor on a leg slows a BattleMech's run: either leg, the
 * center leg of a tripod, any of a quad's four (MegaMek 48fcb2f64
 * BipedMek.java:310, TripodMek.java:374, QuadMek.java:697).
 */
export function hasHardenedLegArmor(fullUnit: IFullUnit): boolean {
  const types = hydrateArmorTypeByLocationFromFullUnit(
    fullUnit,
    hydrateArmorFromFullUnit(fullUnit).armor,
  );
  const identity = mekChassisIdentityFromUnitData(
    fullUnit as Record<string, unknown>,
  );
  const legs = ['left_leg', 'right_leg', 'center_leg'];
  if (identity === 'quad' || identity === 'quadvee') {
    legs.push('left_arm', 'right_arm');
  }
  return legs.some((leg) => specialArmorFor(types?.[leg]) === 'hardened');
}

/**
 * Combat-location structure for a BattleMech of a configuration, from the
 * `getStructurePoints` owner (MegaMek `Mek.autoSetInternal`). Every leg takes
 * leg points: quad front legs (QuadMek.java:311-314, on the arm slots) and the
 * tripod center leg (TripodMek.setInternal). A tonnage off the table uses the
 * 50-ton row. A FrankenMek's location has the points of the 'Mech it was built
 * for (Mek.applyFrankenMekInternalStructure, Mek.java:1130-1135).
 */
export function mechStructureByLocation(
  tonnage: number,
  configuration: unknown,
  frankenStructure?: IBattleMechArmorLimitOptions['frankenStructure'],
): Record<string, number> {
  const row = STRUCTURE_POINTS_TABLE[tonnage] ? tonnage : 50;
  const config =
    Object.values(MechConfiguration).find((value) => value === configuration) ??
    MechConfiguration.BIPED;
  const structure: Record<string, number> = {};
  for (const location of getLocationsForConfig(config)) {
    const runnerLoc = runnerCriticalLocationFromCatalogLocation(location);
    if (!runnerLoc) continue;
    structure[runnerLoc] = frankenStructure?.locationTonnage
      ? getBattleMechLocationStructurePoints(tonnage, location, {
          configuration: config,
          frankenStructure,
        })
      : getStructurePoints(row, location);
  }
  return structure;
}

export function hydrateStructureFromFullUnit(fullUnit: IFullUnit): {
  readonly structure: Record<string, number>;
  readonly totalStructure: number;
} {
  const tonnage = typeof fullUnit.tonnage === 'number' ? fullUnit.tonnage : 50;
  const isTripod = isTripodUnitData(fullUnit as Record<string, unknown>);
  const structure = mechStructureByLocation(
    tonnage,
    isTripod ? MechConfiguration.TRIPOD : fullUnit.configuration,
    fullUnit.structure as ISerializedStructure | undefined,
  );
  const totalStructure = Object.values(structure).reduce(
    (sum, points) => sum + points,
    0,
  );

  return { structure, totalStructure };
}
