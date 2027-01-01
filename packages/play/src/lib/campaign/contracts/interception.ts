/**
 * The battle of a force that was intercepted on its way to another one (MekHQ
 * e7adc2c StratConRulesManager.java:595-619, 2645-2650 and the template
 * "Reinforcements Intercepted"). Rules: contracts/RULES.md.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IContract, IMission } from '@/types/campaign/Mission';

import { isContract } from '@/types/campaign/Mission';

import { interceptionSite } from '../scenario/battleSite';
import { battleOfResult, campaignDay, offerBattle } from './contractBattles';

/** The scenario type of such a battle. */
export const INTERCEPTION = 'reinforcements_intercepted';

/**
 * The mission with a battle for every force that was intercepted on its way to
 * `battle`. It is fought that day. One it already has is left as it is. Needs
 * loadStarMap when `battle` has a site.
 */
export function withInterceptions<T extends IMission>(
  mission: T,
  battle: IContractBattle,
  campaign: Pick<ICampaign, 'id' | 'currentDate' | 'combatTeams'>,
): T | IContract {
  if (!isContract(mission)) return mission;
  const { currentDate, combatTeams } = campaign;
  const today = campaignDay(currentDate);
  return Object.entries(battle.reinforcements ?? {})
    .filter(([, { result }]) => result === 'intercepted')
    .reduce<IContract>((contract, [forceId, { unitIds }]) => {
      const id = interceptionId(battle, forceId);
      const site = interceptionSite(campaign, contract, battle, id);
      return offerBattle(contract, {
        id,
        forceId,
        role:
          combatTeams?.find((team) => team.forceId === forceId)?.role ??
          battle.role,
        enemy: battle.enemy,
        scenarioType: INTERCEPTION,
        isAttacker: false,
        conditions: battle.conditions,
        ...(site && { site }),
        strengthPercent: 100,
        ...(battle.turningPoint !== undefined && {
          turningPoint: battle.turningPoint,
        }),
        offeredOn: today,
        dueOn: today,
        interceptedFrom: { battleId: battle.id, unitIds },
      });
    }, mission);
}

export const interceptionId = (
  { id }: Pick<IContractBattle, 'id'>,
  forceId: string,
): string => `${id}-intercepted-${forceId}`;

const ownBattle = (
  { battles }: IContract,
  battle: IContractBattle,
  forceId: string,
): IContractBattle | undefined =>
  battles?.find(({ id }) => id === interceptionId(battle, forceId));

/** Whether the force can still fight the battle it was intercepted in. */
export function mayBreakThrough(
  contract: IContract,
  battle: IContractBattle,
  forceId: string,
): boolean {
  const own = ownBattle(contract, battle, forceId);
  return !!own && own.matchId === undefined && own.refusedOn === undefined;
}

/** Whether the force won the battle it was intercepted in, and may go on. */
export function brokeThrough(
  contract: IContract,
  battle: IContractBattle,
  forceId: string,
): boolean {
  const matchId = ownBattle(contract, battle, forceId)?.matchId;
  return (
    matchId !== undefined &&
    !!contract.lifecycle?.results.some(
      (one) => one.matchId === matchId && one.result === 'victory',
    )
  );
}

/**
 * Whether a result is of such a battle. The enemy holds its field even when
 * the player wins: there is no time to recover wrecks or take prisoners.
 */
export const enemyKeepsField = (
  mission: IMission | undefined,
  outcome: { readonly matchId: string; readonly scenarioId: string | null },
): boolean => !!battleOfResult(mission, outcome)?.interceptedFrom;
