import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IUnitGameState } from '@/types/gameplay';

import { isTripodUnitData } from '@/engine/adapters/CompendiumAdapter.unitIdentity';
import {
  getStructurePoints,
  STRUCTURE_POINTS_TABLE,
} from '@/types/construction/InternalStructureType';
import { getLocationsForConfig } from '@/types/construction/mechConfigHelpers';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import {
  CATALOG_TO_RUNNER_LOC,
  runnerCriticalLocationFromCatalogLocation,
} from './UnitHydrationLocations';

type ArmorAllocationEntry = number | { front?: number; rear?: number };

export function hydrateArmorFromFullUnit(fullUnit: IFullUnit): {
  readonly armor: Record<string, number>;
  readonly totalArmor: number;
  readonly locationCount: number;
} {
  const armorBlock = (
    fullUnit.armor as
      | { allocation?: Record<string, ArmorAllocationEntry> }
      | undefined
  )?.allocation;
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

export function hydrateArmorTypeByLocationFromFullUnit(
  fullUnit: IFullUnit,
  armor: Readonly<Record<string, number>>,
): IUnitGameState['armorTypeByLocation'] | undefined {
  const armorType = (fullUnit.armor as { type?: unknown } | undefined)?.type;
  if (typeof armorType !== 'string' || armorType.length === 0) {
    return undefined;
  }

  return Object.fromEntries(
    Object.keys(armor).map((location) => [location, armorType]),
  );
}

/**
 * Combat-location structure for a BattleMech of a configuration, from the
 * `getStructurePoints` owner (MegaMek `Mek.autoSetInternal`). Every leg takes
 * leg points: quad front legs (QuadMek.java:311-314, on the arm slots) and the
 * tripod center leg (TripodMek.setInternal). A tonnage off the table uses the
 * 50-ton row.
 */
export function mechStructureByLocation(
  tonnage: number,
  configuration: unknown,
): Record<string, number> {
  const row = STRUCTURE_POINTS_TABLE[tonnage] ? tonnage : 50;
  const config =
    Object.values(MechConfiguration).find((value) => value === configuration) ??
    MechConfiguration.BIPED;
  const structure: Record<string, number> = {};
  for (const location of getLocationsForConfig(config)) {
    const runnerLoc = runnerCriticalLocationFromCatalogLocation(location);
    if (runnerLoc) structure[runnerLoc] = getStructurePoints(row, location);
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
  );
  const totalStructure = Object.values(structure).reduce(
    (sum, points) => sum + points,
    0,
  );

  return { structure, totalStructure };
}
