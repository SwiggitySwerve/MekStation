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
  isRosterPilotRecovering,
  recoveryDaysOn,
} from '@/lib/campaign/personnel/statusRules';
import { selectUnitReadiness } from '@/lib/campaign/readiness/selectUnitReadiness';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { parseUnitReference, type UnitFamily } from '@/types/unit/UnitIndex';
import {
  isSmallUnitRecord,
  PLATOON_LOCATION,
} from '@/utils/gameplay/infantry/smallUnitLocations';

import { rentedCapacity } from '../facilities/rentals';
import { DAYS_PER_WOUND } from '../medical/healing';
import { guardedPrisoners } from './fate';
import { guardUnitIds } from './guardDuty';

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
 * trooper instead (livingTroopers).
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
  /** Rented guards, whom the percentages do not touch. */
  readonly rented: number;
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

const isBeingRefit = (
  campaign: GuardedCampaign,
  unit: IRosterUnitProjection,
): boolean =>
  selectUnitReadiness({ unit, campaign }).reasons.some(
    ({ code }) => code === 'refit_in_progress',
  );

/**
 * The living troopers of a conventional platoon, or the suits of a battle
 * armour squad with a living wearer, from the unit's recorded condition.
 * Undefined for any other unit, and for one saved before its limits were kept.
 */
function livingTroopers(
  campaign: GuardedCampaign,
  unitId: string,
): { readonly soldiers: number; readonly battleArmour: number } | undefined {
  const full = campaign.unitMaxStates?.[unitId]?.maxStructurePerLocation;
  if (!full || !isSmallUnitRecord(full)) return undefined;
  const state = campaign.unitCombatStates?.[unitId];
  const left = (location: string): number =>
    state && (!state.combatReady || state.destroyedLocations.includes(location))
      ? 0
      : (state?.currentStructurePerLocation[location] ?? full[location] ?? 0);
  return PLATOON_LOCATION in full
    ? { soldiers: left(PLATOON_LOCATION), battleArmour: 0 }
    : {
        soldiers: 0,
        battleArmour: Object.keys(full).filter((one) => left(one) > 0).length,
      };
}

/**
 * What the units of the security forces add: the troopers of its infantry, one
 * by one, and the count of other units that are undamaged and not being
 * refitted. `counted` names the people who are among those troopers, so they
 * are not counted again by role. A wounded or missing one of a platoon does not
 * guard (PrisonerEventManager.java:433-470).
 */
function unitGuards(campaign: GuardedCampaign, roster: IPrisonerGuards) {
  const posted = guardUnitIds(campaign.forces);
  const counted = new Set<string>();
  let soldiers = 0;
  let battleArmour = 0;
  let units = 0;
  for (const unit of roster.units) {
    if (!posted.has(unit.unitId) || isBeingRefit(campaign, unit)) continue;
    const troopers = livingTroopers(campaign, unit.unitId);
    if (troopers) {
      const own = roster.pilots.find((one) => one.pilotId === unit.pilotId);
      if (own) counted.add(own.pilotId);
      const off =
        own &&
        (isRosterPilotRecovering(own) || own.status === CampaignPilotStatus.MIA)
          ? 1
          : 0;
      soldiers += Math.max(0, troopers.soldiers - off);
      battleArmour += troopers.battleArmour;
      continue;
    }
    const { family } = parseUnitReference(unit.unitRef ?? unit.unitId);
    if (family && NOT_GUARD_UNITS.has(family)) continue;
    if (selectUnitReadiness({ unit, campaign }).readiness === 'Ready')
      units += 1;
  }
  return { soldiers, battleArmour, units, counted };
}

/**
 * The capacity and what makes it up: the base, the troopers of the security
 * forces' infantry and every other fit person in the infantry or battle armour
 * role, raised by the other units of security forces, times the temporary
 * percentage. MekHQ counts only security formations; here a named soldier who
 * is not among those troopers counts wherever they serve, once.
 */
export function prisonerCapacity(
  campaign: ICampaign,
  roster: IPrisonerGuards,
): IPrisonerCapacityBreakdown {
  const guarding = unitGuards(campaign, roster);
  const fit = (role: CampaignPersonnelRole): number =>
    roster.pilots.filter(
      (entry) =>
        entry.primaryRole === role &&
        isRosterPilotDeployable(entry) &&
        !guarding.counted.has(entry.pilotId),
    ).length;
  const soldiers = fit(CampaignPersonnelRole.SOLDIER) + guarding.soldiers;
  const battleArmour =
    fit(CampaignPersonnelRole.BATTLE_ARMOUR) + guarding.battleArmour;
  const percent =
    campaign.prisonerCustody?.capacityPercent ?? DEFAULT_CAPACITY_PERCENT;
  const securityPercent = Math.min(
    MAXIMUM_SECURITY_PERCENT,
    guarding.units * SECURITY_UNIT_PERCENT,
  );
  const guards =
    BASE_PRISONER_CAPACITY +
    soldiers * SOLDIER_CAPACITY +
    battleArmour * BATTLE_ARMOUR_CAPACITY;
  const rented = rentedCapacity(campaign, 'holdingCells');
  return {
    base: BASE_PRISONER_CAPACITY,
    soldiers,
    battleArmour,
    securityPercent,
    percent,
    rented,
    total:
      Math.round((guards * (100 + securityPercent) * percent) / 10_000) +
      rented,
  };
}

/**
 * The wounds a prisoner still has on `date`, and the days of rest already spent
 * on the next one. They heal as the company's own people do, a wound for every
 * seven days of rest, counted from the capture or from the day a doctor last
 * healed one.
 */
export function prisonerHealing(
  prisoner: IPrisoner,
  options: ICampaign['options'],
  date: Date,
): { readonly wounds: number; readonly restedDays: number } {
  const wounds = prisoner.wounds ?? 0;
  let rested = 0;
  for (
    let day =
      Date.parse(prisoner.treatedOn ?? prisoner.capturedOn) + 86_400_000;
    day <= date.getTime() && rested < wounds * DAYS_PER_WOUND;
    day += 86_400_000
  )
    rested += recoveryDaysOn(options, new Date(day));
  const left = Math.max(0, wounds - Math.floor(rested / DAYS_PER_WOUND));
  return { wounds: left, restedDays: left ? rested % DAYS_PER_WOUND : 0 };
}

/** The wounds a prisoner still has on `date`. */
export const prisonerWounds = (
  prisoner: IPrisoner,
  options: ICampaign['options'],
  date: Date,
): number => prisonerHealing(prisoner, options, date).wounds;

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
