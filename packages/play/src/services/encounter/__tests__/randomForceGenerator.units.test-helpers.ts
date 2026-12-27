/** Catalog entries the random force suites share. */

import type { IUnitIndexEntry } from '@/types/unit/UnitIndex';

import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';
import { Era } from '@/types/temporal/Era';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

/** Build a minimal IUnitIndexEntry fixture. */
export function makeUnit(
  id: string,
  chassis: string,
  bv: number,
  overrides: Partial<IUnitIndexEntry> = {},
): IUnitIndexEntry {
  return {
    id,
    name: `${chassis} ${id}`,
    chassis,
    variant: id,
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
    era: Era.CLAN_INVASION,
    weightClass: WeightClass.MEDIUM,
    unitType: UnitType.BATTLEMECH,
    filePath: `/units/${id}.json`,
    year: 3050,
    bv,
    ...overrides,
  };
}

/**
 * 20 chassis at 3000-3475 BV: two units top out below the 9500 lower bound of
 * a 10k budget at ±5%, three can reach it.
 */
export function buildPT010Catalog(): IUnitIndexEntry[] {
  const catalog: IUnitIndexEntry[] = [];
  for (let i = 0; i < 20; i++) {
    catalog.push(makeUnit(`pt010-${i}`, `Chassis${i}`, 3000 + i * 25));
  }
  return catalog;
}
