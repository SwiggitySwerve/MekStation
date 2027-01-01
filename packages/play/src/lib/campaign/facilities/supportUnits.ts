/** The company's own support units and where its rented facilities count. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';

import { isInTransit } from '@/lib/campaign/isInTransit';
import { isRosterPilotDeployable } from '@/lib/campaign/personnel/statusRules';
import { deriveRosterReadiness } from '@/types/campaign/RosterUnitProjection';

import { selectActiveContracts } from '../campaignCommandSelectors';
import { isInUnfinishedBattle } from '../turnover/modifiers/companyModifiers';

/** Whether the company is on contract and not on the road. */
export function onContractPlanetside(campaign: ICampaign): boolean {
  if (selectActiveContracts(campaign).length === 0) return false;
  return !isInTransit(campaign.arrivesOn, campaign.currentDate);
}

/**
 * How many of a facility the company's units can use now. One counts when its
 * unit is in a force, whole, crewed and not in a battle (`Fatigue.java:78-97`,
 * `MASHCapacity.java:60-67`, e7adc2c).
 */
export function workingFacilities(
  campaign: ICampaign,
  {
    units,
    pilots,
  }: {
    readonly units: readonly IRosterUnitProjection[];
    readonly pilots: readonly Pick<
      ICampaignRosterEntry,
      'pilotId' | 'status' | 'assignedUnitId'
    >[];
  },
  kind: keyof Pick<IUnitMaxState, 'fieldKitchens' | 'mashTheatres'>,
): number {
  const posted = new Set(
    Array.from(campaign.forces.values()).flatMap(({ unitIds }) => unitIds),
  );
  let total = 0;
  for (const unit of units) {
    const limits = campaign.unitMaxStates?.[unit.unitId];
    const count = limits?.[kind];
    if (!limits || !count || !posted.has(unit.unitId)) continue;
    const crew = pilots.find((entry) => entry.pilotId === unit.pilotId);
    const state = campaign.unitCombatStates?.[unit.unitId];
    const readiness = state
      ? deriveRosterReadiness(state, limits)
      : unit.readiness;
    if (
      crew &&
      isRosterPilotDeployable(crew) &&
      readiness === 'Ready' &&
      !isInUnfinishedBattle(crew, campaign)
    )
      total += count;
  }
  return total;
}
