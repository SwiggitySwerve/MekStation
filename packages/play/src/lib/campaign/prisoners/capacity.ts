/**
 * How many prisoners the company can hold.
 * MekHQ PrisonerEventManager.java:423-504 (e7adc2c).
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPrisoner } from '@/types/campaign/Prisoner';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import {
  isRosterPilotDeployable,
  recoveryDaysOn,
} from '@/lib/campaign/personnel/statusRules';
import { selectUnitReadiness } from '@/lib/campaign/readiness/selectUnitReadiness';
import { ForceRole } from '@/types/campaign/enums';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { parseUnitReference, type UnitFamily } from '@/types/unit/UnitIndex';

import { DAYS_PER_WOUND } from '../medical/healing';
import { guardedPrisoners } from './fate';

/** Guards' worth every company has. Our rule, so that nobody holds fewer than before. */
export const BASE_PRISONER_CAPACITY = 100;
/** A fit conventional infantry soldier guards this many (PrisonerEventManager.java:117). */
export const SOLDIER_CAPACITY = 5;
/** A fit battle armour trooper guards this many (PrisonerEventManager.java:118). */
export const BATTLE_ARMOUR_CAPACITY = 20;
/** The temporary capacity percentage at rest (PrisonerEventManager.java:106). */
export const DEFAULT_CAPACITY_PERCENT = 100;
/** It never falls below this (PrisonerEventManager.java:109). */
const MINIMUM_CAPACITY_PERCENT = 25;
/** What it moves back towards rest each Monday (PrisonerEventManager.java:110). */
const CAPACITY_RECOVERY = 2;

/**
 * Each fit unit in a security force adds this many percent, to at most 25
 * (PrisonerEventManager.java:119-120,483-492).
 */
const SECURITY_UNIT_PERCENT = 5;
const MAXIMUM_SECURITY_PERCENT = 25;
/**
 * Families that add no percentage. MekHQ leaves out aerospace
 * (PrisonerEventManager.java:723-731) and counts infantry and battle armour by
 * trooper; the campaign records no troopers for a unit, so those two add only
 * through the people counted by role.
 */
const NOT_GUARD_UNITS: ReadonlySet<UnitFamily> = new Set<UnitFamily>([
  'aerospace',
  'capital',
  'infantry',
  'battlearmor',
]);

export interface IPrisonerCapacityBreakdown {
  readonly base: number;
  readonly soldiers: number;
  readonly battleArmour: number;
  /** Added by the units of security forces, to the sum of the above. */
  readonly securityPercent: number;
  /** Temporary capacity, applied to the result. */
  readonly percent: number;
  readonly total: number;
}

/** The people and units of a campaign that can stand guard. */
export interface IPrisonerGuards {
  readonly pilots: readonly ICampaignRosterEntry[];
  readonly units: readonly IRosterUnitProjection[];
}

type GuardedCampaign = Pick<
  ICampaign,
  | 'prisonerCustody'
  | 'forces'
  | 'unitCombatStates'
  | 'unitMaxStates'
  | 'refitOrders'
  | 'repairQueue'
>;

/** How many units of security forces are undamaged and not being refitted. */
function guardingUnits(
  campaign: GuardedCampaign,
  units: readonly IRosterUnitProjection[],
): number {
  const posted = new Set(
    Array.from(campaign.forces.values())
      .filter(({ forceType }) => forceType === ForceRole.SECURITY)
      .flatMap(({ unitIds }) => unitIds),
  );
  return units.filter((unit) => {
    if (!posted.has(unit.unitId)) return false;
    const { family } = parseUnitReference(unit.unitRef ?? unit.unitId);
    if (family && NOT_GUARD_UNITS.has(family)) return false;
    const { readiness, reasons } = selectUnitReadiness({ unit, campaign });
    return (
      readiness === 'Ready' &&
      !reasons.some(({ code }) => code === 'refit_in_progress')
    );
  }).length;
}

/**
 * The capacity and what makes it up: the base and every fit person in the
 * infantry or battle armour role, raised by the units of security forces, times
 * the temporary percentage. MekHQ counts only security formations; here every
 * fit soldier counts wherever they serve, once.
 */
export function prisonerCapacity(
  campaign: GuardedCampaign,
  roster: IPrisonerGuards,
): IPrisonerCapacityBreakdown {
  const fit = (role: CampaignPersonnelRole): number =>
    roster.pilots.filter(
      (entry) => entry.primaryRole === role && isRosterPilotDeployable(entry),
    ).length;
  const soldiers = fit(CampaignPersonnelRole.SOLDIER);
  const battleArmour = fit(CampaignPersonnelRole.BATTLE_ARMOUR);
  const percent =
    campaign.prisonerCustody?.capacityPercent ?? DEFAULT_CAPACITY_PERCENT;
  const securityPercent = Math.min(
    MAXIMUM_SECURITY_PERCENT,
    guardingUnits(campaign, roster.units) * SECURITY_UNIT_PERCENT,
  );
  const guards =
    BASE_PRISONER_CAPACITY +
    soldiers * SOLDIER_CAPACITY +
    battleArmour * BATTLE_ARMOUR_CAPACITY;
  return {
    base: BASE_PRISONER_CAPACITY,
    soldiers,
    battleArmour,
    securityPercent,
    percent,
    total: Math.round((guards * (100 + securityPercent) * percent) / 10_000),
  };
}

/**
 * The wounds a prisoner still has on `date`. Without a doctor they heal as the
 * company's own people do: a wound for every seven days of rest.
 */
export function prisonerWounds(
  prisoner: IPrisoner,
  options: ICampaign['options'],
  date: Date,
): number {
  const wounds = prisoner.wounds ?? 0;
  let rested = 0;
  for (
    let day = Date.parse(prisoner.capturedOn) + 86_400_000;
    day <= date.getTime() && rested < wounds * DAYS_PER_WOUND;
    day += 86_400_000
  )
    rested += recoveryDaysOn(options, new Date(day));
  return Math.max(0, wounds - Math.floor(rested / DAYS_PER_WOUND));
}

/**
 * The places the guarded prisoners take on `date`: one each, and a second for
 * each one still wounded (PrisonerEventManager.java:262-280).
 */
export const prisonerPlaces = (
  campaign: Pick<
    ICampaign,
    'prisoners' | 'prisonerCustody' | 'options' | 'currentDate'
  >,
  date: Date = campaign.currentDate,
): number =>
  guardedPrisoners(campaign).reduce(
    (places, one) =>
      places + (prisonerWounds(one, campaign.options, date) ? 2 : 1),
    0,
  );

/** A temporary percentage moved by `delta`, held at the floor (AbstractForce.java:590-592). */
export const changedCapacityPercent = (
  percent: number,
  delta: number,
): number => Math.max(MINIMUM_CAPACITY_PERCENT, percent + delta);

/** One Monday's move towards rest, from either side (PrisonerEventManager.java:572-594). */
export const degradeTemporaryCapacity = (percent: number): number =>
  percent < DEFAULT_CAPACITY_PERCENT
    ? Math.min(DEFAULT_CAPACITY_PERCENT, percent + CAPACITY_RECOVERY)
    : Math.max(DEFAULT_CAPACITY_PERCENT, percent - CAPACITY_RECOVERY);
