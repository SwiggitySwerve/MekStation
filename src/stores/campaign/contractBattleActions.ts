/** What the player decides about weekly contract battles. */
import type { ICampaign } from '@/types/campaign/Campaign';

import { selectActiveContracts } from '@/lib/campaign/campaignCommandSelectors';
import {
  openBattles,
  refuseBattle,
  waitingResult,
} from '@/lib/campaign/contracts/contractBattles';
import { BASE_BATTLE_CHANCE } from '@/lib/campaign/scenario/battleChance';
import { ForceRole } from '@/types/campaign/enums';
import {
  CombatRole,
  type ICombatTeam,
} from '@/types/campaign/scenario/scenarioTypes';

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

/** Turns a battle down. A turning point counts as a lost battle. */
export function declineContractBattle(
  contractId: string,
  battleId: string,
): ICommandActionResult {
  return applyHostChoice((campaign) => {
    const contract = campaign.missions.get(contractId);
    const battle = openBattles(contract).find(({ id }) => id === battleId);
    if (!contract || !battle) return 'This battle is no longer open.';
    if (
      waitingResult(battle, getCampaignStore().getState().pendingBattleOutcomes)
    )
      return 'This battle was fought. Its result is waiting to be applied.';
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

/** Changes a force's assignment, keeping what `change` does not name. */
function assignForce(
  forceId: string,
  change: Partial<Pick<ICombatTeam, 'role' | 'contractId'>>,
): ICommandActionResult {
  return applyHostChoice((campaign) => {
    const force = campaign.forces.get(forceId);
    if (!force) return 'That force is no longer in the campaign.';
    if (force.forceType === ForceRole.SECURITY)
      return 'A security force has no contract role.';
    const teams = campaign.combatTeams ?? [];
    const { role, contractId } = {
      role: DEFAULT_FORCE_ROLE,
      ...teams.find((team) => team.forceId === forceId),
      ...change,
    };
    if (
      change.contractId !== undefined &&
      !selectActiveContracts(campaign).some(({ id }) => id === contractId)
    )
      return 'That contract is no longer running.';
    return {
      combatTeams: [
        ...teams.filter((team) => team.forceId !== forceId),
        {
          forceId,
          role,
          battleChance: BASE_BATTLE_CHANCE[role],
          ...(contractId !== undefined && { contractId }),
        },
      ],
    };
  });
}

/** Assigns what a force does on contracts, which sets how often it fights. */
export const assignForceRole = (
  forceId: string,
  role: CombatRole,
): ICommandActionResult => assignForce(forceId, { role });

/** Sends a force to one running contract, or without one to all of them. */
export const assignForceContract = (
  forceId: string,
  contractId: string | undefined,
): ICommandActionResult => assignForce(forceId, { contractId });
