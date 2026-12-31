/** The player's pilot assignments on the live campaign roster. */
import { dayAdvanceRefusal } from '@/lib/campaign/dayAdvanceRefusal';
import { crewTradeRefusal } from '@/lib/campaign/personnel/crewTrade';
import { crewOf, isCrewOf } from '@/lib/campaign/personnel/pilotSeats';
import { isRosterPilotDeployable } from '@/lib/campaign/personnel/statusRules';
import { seatFor, seatTrade } from '@/lib/campaign/personnel/vehicleCrew';

import type { ICommandActionResult } from './campaignCommandActions';

import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignRosterStore } from './useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

/** Why the player cannot change people on the roster now. */
export function rosterRefusal(): string | undefined {
  const { campaign, dayAdvanceInFlight } = getCampaignStore().getState();
  if (!campaign) return 'No campaign loaded';
  if (campaign.id !== useCampaignRosterStore.getState().campaignId)
    return 'The roster belongs to another campaign.';
  if (campaign.coopSession?.mode === 'guest')
    return 'Only the campaign host may change the roster.';
  return dayAdvanceRefusal(dayAdvanceInFlight);
}

/**
 * Seat a person in a unit, leaving any unit they had: in a vehicle that has a
 * driver and a free seat as crew, otherwise as the pilot or driver.
 */
export function assignCampaignPilot(
  unitId: string,
  pilotId: string,
): ICommandActionResult {
  const refusal = rosterRefusal();
  if (refusal) return { applied: false, reason: refusal };
  const roster = useCampaignRosterStore.getState();
  const unit = roster.units.find((entry) => entry.unitId === unitId);
  if (!unit)
    return { applied: false, reason: 'That unit is not on the roster.' };
  const pilot = roster.pilots.find((entry) => entry.pilotId === pilotId);
  if (!pilot)
    return { applied: false, reason: 'That pilot is not on the roster.' };
  if (!isRosterPilotDeployable(pilot))
    return { applied: false, reason: `${pilot.pilotName} cannot deploy.` };
  if (roster.getUnitReadiness(unitId) === 'Destroyed')
    return { applied: false, reason: 'That unit is destroyed.' };
  const limits = getCampaignStore().getState().campaign?.unitMaxStates;
  if (crewOf(unit).includes(pilotId)) return { applied: true };
  const wrongTrade = crewTradeRefusal(
    pilot,
    unit.unitName,
    seatTrade(unit, limits?.[unitId], roster.pilots),
  );
  if (wrongTrade) return { applied: false, reason: wrongTrade };
  const seat = seatFor(
    unit,
    roster.pilots.find((entry) => entry.pilotId === unit.pilotId),
    limits?.[unitId],
  );
  if (seat === 'full')
    return { applied: false, reason: `${unit.unitName} has no free seat.` };
  if (seat === 'join') roster.joinCrew(unitId, pilotId);
  else roster.assignPilot(unitId, pilotId);
  useCampaignPersistenceStore.getState().markDirty();
  return { applied: true };
}

/** Take a pilot out of their unit. They stay on the roster. */
export function unassignCampaignPilot(pilotId: string): ICommandActionResult {
  const refusal = rosterRefusal();
  if (refusal) return { applied: false, reason: refusal };
  useCampaignRosterStore.getState().unassignPilot(pilotId);
  useCampaignPersistenceStore.getState().markDirty();
  return { applied: true };
}

/** Give the people aboard a unit other seats, the first of them driving. */
export function reseatCampaignCrew(
  unitId: string,
  crew: readonly string[],
): ICommandActionResult {
  const refusal = rosterRefusal();
  if (refusal) return { applied: false, reason: refusal };
  const roster = useCampaignRosterStore.getState();
  const unit = roster.units.find((entry) => entry.unitId === unitId);
  if (!unit || !isCrewOf(unit, crew))
    return { applied: false, reason: 'The crew of that unit has changed.' };
  roster.reseatCrew(unitId, crew);
  useCampaignPersistenceStore.getState().markDirty();
  return { applied: true };
}
