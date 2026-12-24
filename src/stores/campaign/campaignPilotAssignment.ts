/** The player's pilot assignments on the live campaign roster. */
import { crewTradeRefusal } from '@/lib/campaign/personnel/crewTrade';
import { isRosterPilotDeployable } from '@/lib/campaign/personnel/statusRules';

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
  if (dayAdvanceInFlight)
    return 'Wait for the campaign clock to finish advancing.';
  return undefined;
}

/** Seat a pilot in a unit, leaving any unit they had. */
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
  const wrongTrade = crewTradeRefusal(
    pilot,
    unit.unitName,
    limits?.[unitId]?.crewRole,
  );
  if (wrongTrade) return { applied: false, reason: wrongTrade };
  roster.assignPilot(unitId, pilotId);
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
