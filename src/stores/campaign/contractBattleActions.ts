/** What the player decides about weekly contract battles. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import { selectSignedContracts } from '@/lib/campaign/campaignCommandSelectors';
import {
  ALREADY_FOUGHT,
  declineBattle,
  openBattles,
  orderBattle,
  waitingResult,
} from '@/lib/campaign/contracts/contractBattles';
import {
  convoyInterdiction,
  interdictionForces,
} from '@/lib/campaign/contracts/convoyInterdiction';
import { BASE_BATTLE_CHANCE } from '@/lib/campaign/scenario/battleChance';
import { loadStarMap } from '@/lib/starmap/starMap';
import { ForceRole } from '@/types/campaign/enums';
import { isContract } from '@/types/campaign/Mission';
import {
  CombatRole,
  type ICombatTeam,
} from '@/types/campaign/scenario/scenarioTypes';

import type { MaybePromise } from './useCampaignStore.types';

import {
  applyCampaignMutation,
  type ICommandActionResult,
  onceSaved,
} from './campaignCommandActions';
import { tellCampaignLeft, whileOpen } from './campaignVisit';
import { hostChoiceRefusal } from './hostChoiceRefusal';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

type HostChoice = (
  campaign: ICampaignWithCommand,
) => Partial<ICampaign> | string;

/**
 * Runs one change on the loaded campaign and says why it was refused, if it
 * was. A co-op campaign saves it first, and a refused save takes it back.
 */
export function saveHostChoice(
  change: HostChoice,
): MaybePromise<ICommandActionResult> {
  let result: ICommandActionResult = {
    applied: false,
    reason: 'No campaign loaded',
  };
  const saving = applyCampaignMutation((campaign) => {
    const next = hostChoiceRefusal(campaign) ?? change(campaign);
    if (typeof next === 'string') {
      result = { applied: false, reason: next };
      return null;
    }
    result = { applied: true };
    return next;
  });
  return onceSaved(saving, result);
}

/** Turns a battle down. A turning point counts as a lost battle. */
export function declineContractBattle(
  contractId: string,
  battleId: string,
): MaybePromise<ICommandActionResult> {
  return saveHostChoice((campaign) => {
    const contract = campaign.missions.get(contractId);
    const battle = openBattles(contract).find(({ id }) => id === battleId);
    if (!contract || !battle) return 'This battle is no longer open.';
    if (
      waitingResult(battle, getCampaignStore().getState().pendingBattleOutcomes)
    )
      return ALREADY_FOUGHT;
    return {
      missions: new Map(campaign.missions).set(
        contractId,
        declineBattle(contract, battleId, campaign.currentDate),
      ),
    };
  });
}

/** Sends a force after a convoy, where an engagement of its own is possible. */
export async function orderConvoyInterdiction(
  contractId: string,
  forceId: string,
): Promise<ICommandActionResult> {
  const isHere = whileOpen();
  try {
    await loadStarMap();
  } catch {
    return { applied: false, reason: 'The star map could not be loaded.' };
  }
  if (!isHere()) return { applied: false, reason: tellCampaignLeft() };
  return saveHostChoice((campaign) => {
    const contract = campaign.missions.get(contractId);
    const force =
      contract &&
      isContract(contract) &&
      interdictionForces(campaign, contract).find(
        (team) => team.forceId === forceId,
      );
    if (!force) return 'This force cannot go after a convoy now.';
    return {
      missions: new Map(campaign.missions).set(
        contractId,
        orderBattle(contract, convoyInterdiction(campaign, contract, force)),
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
): MaybePromise<ICommandActionResult> {
  return saveHostChoice((campaign) => {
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
      !selectSignedContracts(campaign).some(({ id }) => id === contractId)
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
): MaybePromise<ICommandActionResult> => assignForce(forceId, { role });

/** Sends a force to one running contract, or without one to all of them. */
export const assignForceContract = (
  forceId: string,
  contractId: string | undefined,
): MaybePromise<ICommandActionResult> => assignForce(forceId, { contractId });
