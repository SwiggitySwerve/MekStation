/** What the player decides about weekly contract battles. */
import type { ICampaign } from '@/types/campaign/Campaign';

import {
  openBattles,
  refuseBattle,
} from '@/lib/campaign/contracts/contractBattles';
import { BASE_BATTLE_CHANCE } from '@/lib/campaign/scenario/battleChance';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';

import {
  applyCampaignMutation,
  type ICommandActionResult,
} from './campaignCommandActions';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

/** The host owns contracts and forces, and no choice changes a running day. */
export function hostChoiceRefusal(
  campaign: Pick<ICampaign, 'coopSession'>,
): string | undefined {
  if (campaign.coopSession?.mode === 'guest')
    return 'Only the host can change this.';
  return getCampaignStore().getState().dayAdvanceInFlight
    ? 'Wait for the campaign clock to finish advancing.'
    : undefined;
}

/** Runs one change on the loaded campaign and says why it was refused, if it was. */
export function applyHostChoice(
  change: (campaign: ICampaign) => Partial<ICampaign> | string,
): ICommandActionResult {
  let result: ICommandActionResult = {
    applied: false,
    reason: 'No campaign loaded',
  };
  applyCampaignMutation((campaign) => {
    const next = hostChoiceRefusal(campaign) ?? change(campaign);
    if (typeof next === 'string') {
      result = { applied: false, reason: next };
      return null;
    }
    result = { applied: true };
    return next;
  });
  return result;
}

/** Turns a battle down. It counts as a lost one. */
export function declineContractBattle(
  contractId: string,
  battleId: string,
): ICommandActionResult {
  return applyHostChoice((campaign) => {
    const contract = campaign.missions.get(contractId);
    if (!contract || !openBattles(contract).some(({ id }) => id === battleId))
      return 'This battle is no longer open.';
    return {
      missions: new Map(campaign.missions).set(
        contractId,
        refuseBattle(contract, battleId, campaign.currentDate),
      ),
    };
  });
}

/** Front line is where a force without an assigned role serves. */
export const DEFAULT_FORCE_ROLE = CombatRole.FRONTLINE;

/** Assigns what a force does on contracts, which sets how often it fights. */
export function assignForceRole(
  forceId: string,
  role: CombatRole,
): ICommandActionResult {
  return applyHostChoice((campaign) =>
    campaign.forces.has(forceId)
      ? {
          combatTeams: [
            ...(campaign.combatTeams ?? []).filter(
              (team) => team.forceId !== forceId,
            ),
            { forceId, role, battleChance: BASE_BATTLE_CHANCE[role] },
          ],
        }
      : 'That force is no longer in the campaign.',
  );
}
