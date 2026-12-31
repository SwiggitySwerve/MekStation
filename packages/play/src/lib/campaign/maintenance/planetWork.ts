/**
 * What the planet does to work on the company's units, for a campaign that
 * asks for it: a number on maintenance checks and longer repair hours. The
 * numbers are MekHQ e7adc2c6f campaign/work/PlanetaryWorkConditions.java:
 * 121-214 (rolls) and mission/scenarios/salvage/RecoveryTimeCalculations.java:
 * 232-304 (time). Gravity counts everywhere; air and heat only for a unit
 * worked on in the open. Refits are left out (Campaign.java:4684-4686).
 *
 * @module campaign/maintenance/planetWork
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPlanetFacts } from '@/types/starmap/StarSystem';

import { isInTransit } from '@/lib/campaign/isInTransit';
import { starMap } from '@/lib/starmap/starMap';
import { extremeTemperature } from '@/types/gameplay/EnvironmentalConditions';

import type { IMaintenanceModifier } from './maintenanceCheck';

import { isInTheOpen, repairSite } from './repairSite';

/** One condition: what it adds to a roll and, as a share, to the work time. */
interface ICondition extends IMaintenanceModifier {
  readonly time: number;
}

export interface IPlanetWork {
  readonly modifiers: readonly IMaintenanceModifier[];
  /** A repair hour takes this many hours of a shift. */
  readonly timeFactor: number;
}

const NOTHING: IPlanetWork = { modifiers: [], timeFactor: 1 };

/** In G; a planet with no recorded gravity counts as 1. */
function gravityCondition(gravity = 1): ICondition | undefined {
  if (gravity < 0.8) return { name: 'Low Gravity', modifier: 1, time: 0.25 };
  if (gravity >= 2) return { name: 'Very High Gravity', modifier: 4, time: 1 };
  if (gravity > 1.2) return { name: 'High Gravity', modifier: 2, time: 0.5 };
  return undefined;
}

/** What a planet of these facts does, to a unit in the open or under a roof. */
export function planetModifiers(
  { gravity, pressure, taint, temperature }: IPlanetFacts,
  inTheOpen: boolean,
): IPlanetWork {
  const conditions: ICondition[] = [];
  const heavy = gravityCondition(gravity);
  if (heavy) conditions.push(heavy);
  if (inTheOpen) {
    if (taint || pressure === 'vacuum')
      conditions.push({
        name: taint ? 'Tainted or Toxic Atmosphere' : 'Vacuum',
        modifier: 2,
        time: 0.5,
      });
    if (pressure === 'trace' || pressure === 'very_high')
      conditions.push({
        name: 'Trace or Very High Pressure Atmosphere',
        modifier: 1,
        // Tainted air already took its longer time.
        time: taint ? 0 : 0.25,
      });
    if (extremeTemperature(temperature) !== 'normal')
      conditions.push({
        name: 'Extreme Temperature',
        modifier: 1,
        time: 0.25,
      });
  }
  return {
    modifiers: conditions.map(({ name, modifier }) => ({ name, modifier })),
    timeFactor: conditions.reduce((sum, { time }) => sum + time, 1),
  };
}

/**
 * What the planet does to work on `unitId` on `date`: nothing with the option
 * off, during a journey, or with no system recorded. Only otherwise is the
 * star map read, which must then be loaded (loadStarMap).
 */
export function planetWork(
  campaign: ICampaign,
  unitId: string,
  date: Date,
): IPlanetWork {
  const { arrivesOn, currentSystemId } = campaign;
  if (
    !campaign.options?.planetAffectsRepairs ||
    isInTransit(arrivesOn, date) ||
    !currentSystemId
  )
    return NOTHING;
  return planetModifiers(
    starMap().planetOn(currentSystemId, date),
    isInTheOpen(repairSite(campaign, unitId)),
  );
}
