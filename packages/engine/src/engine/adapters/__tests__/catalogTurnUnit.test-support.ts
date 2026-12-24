import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { IAdaptedUnit } from '@/engine/types';
import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { getFamilyForUnitType } from '@/services/units/unitLoaderService/definitionTypes';
import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import { GameSide } from '@/types/gameplay';
import { isSkirmishFamily } from '@/types/unit/CombatUnitFamily';

import { adaptUnitFromData } from '../CompendiumAdapter';
import { calculateMovement } from '../CompendiumAdapter.movement';

export const UNITS = path.resolve('public/data/units');

/** Files beside the catalog in an older shape; no index lists them. */
export const NOT_CATALOG_UNITS = new Set([
  'foot-rifle-platoon.json',
  'jump-srm-platoon.json',
  'mechanized-tracked-platoon.json',
  'clan-sylph-sqd5.json',
  'elemental-standard-sqd5.json',
  'is-cavalier-sqd4.json',
]);

export function catalogUnit(rel: string): IFullUnit {
  return JSON.parse(readFileSync(path.join(UNITS, rel), 'utf8')) as IFullUnit;
}

/** Only movement is under test. Unsupported families contribute their actual
 * catalog movement to a session fixture with no armor, structure or weapons. */
export function catalogTurnUnit(
  rel: string,
  side = GameSide.Player,
): IAdaptedUnit {
  const unit = catalogUnit(rel);
  if (isSkirmishFamily(getFamilyForUnitType(unit.unitType))) {
    return adaptUnitFromData(unit, { side });
  }
  return movementOnlyUnit(unit, side);
}

export function movementOnlyUnit(
  unit: IFullUnit,
  side = GameSide.Player,
): IAdaptedUnit {
  return {
    ...createMinimalUnitState(unit.id, side, { q: 0, r: 0 }),
    unitType: unit.unitType,
    armor: {},
    structure: {},
    weapons: [],
    ...calculateMovement({ ...unit }),
  };
}
