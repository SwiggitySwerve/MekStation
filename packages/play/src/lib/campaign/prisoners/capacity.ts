/**
 * How many prisoners the company can hold.
 * MekHQ PrisonerEventManager.java:423-504 (e7adc2c).
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { isRosterPilotDeployable } from '@/lib/campaign/personnel/statusRules';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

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

export interface IPrisonerCapacityBreakdown {
  readonly base: number;
  readonly soldiers: number;
  readonly battleArmour: number;
  /** Temporary capacity, applied to the sum of the above. */
  readonly percent: number;
  readonly total: number;
}

/**
 * The capacity and what makes it up: the base and every fit person in the
 * infantry or battle armour role, times the temporary percentage. MekHQ counts
 * only security formations; this game has none, so all of them count.
 */
export function prisonerCapacity(
  campaign: Pick<ICampaign, 'prisonerCustody'>,
  roster: readonly ICampaignRosterEntry[],
): IPrisonerCapacityBreakdown {
  const fit = (role: CampaignPersonnelRole): number =>
    roster.filter(
      (entry) => entry.primaryRole === role && isRosterPilotDeployable(entry),
    ).length;
  const soldiers = fit(CampaignPersonnelRole.SOLDIER);
  const battleArmour = fit(CampaignPersonnelRole.BATTLE_ARMOUR);
  const percent =
    campaign.prisonerCustody?.capacityPercent ?? DEFAULT_CAPACITY_PERCENT;
  const guards =
    BASE_PRISONER_CAPACITY +
    soldiers * SOLDIER_CAPACITY +
    battleArmour * BATTLE_ARMOUR_CAPACITY;
  return {
    base: BASE_PRISONER_CAPACITY,
    soldiers,
    battleArmour,
    percent,
    total: Math.round((guards * percent) / 100),
  };
}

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
