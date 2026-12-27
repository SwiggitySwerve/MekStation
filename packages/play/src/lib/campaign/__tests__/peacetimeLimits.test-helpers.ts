/** Unit limits for the peacetime cost suites, read from real unit files. */
import { readFileSync } from 'node:fs';

import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';

import { unitRunningCosts } from '@/lib/unit-cost/runningCosts';

/** A unit's limits holding only what these costs are read from. */
export function limits(
  path: string,
  maintenanceQuirks?: string[],
): IUnitMaxState {
  const design = JSON.parse(
    readFileSync(`public/data/units/${path}.json`, 'utf8'),
  ) as object;
  const runningCosts = unitRunningCosts(design);
  return {
    maintenanceQuirks,
    newPrice: { cBills: 1, upkeep: { tons: 1, runningCosts } },
  } as unknown as IUnitMaxState;
}
