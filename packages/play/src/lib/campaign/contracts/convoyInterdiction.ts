/**
 * The battle a player may order beside an engagement of their own: a convoy to
 * stop. MekHQ e7adc2c starts it only by the player's "Interdict Supply" order
 * too (StratConRulesManager.java startInterdictionScenario); the supply it cuts
 * there is not built. Rules: contracts/RULES.md.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IContract } from '@/types/campaign/Mission';
import type { ICombatTeam } from '@/types/campaign/scenario/scenarioTypes';

import { selectActiveContracts } from '@/lib/campaign/campaignCommandSelectors';
import { getCombatTeamsForContract } from '@/lib/campaign/processors/scenarioGenerationProcessor';
import {
  drawBattleSite,
  siteConditions,
} from '@/lib/campaign/scenario/battleSite';
import {
  contractPlanetConditions,
  generateRandomConditions,
} from '@/lib/campaign/scenario/scenarioConditions';
import { weatherLimits } from '@/lib/campaign/scenario/weatherRestrictions';
import { createKeyedRandom } from '@/lib/campaign/utils/campaignRng';
import { contractBattleIds } from '@/types/campaign/Mission';
import { CONVOY_INTERDICTION } from '@/utils/gameplay/convoy/convoy';

import { campaignDay, lastBattleDay, openBattles } from './contractBattles';
import { drawEmployerAllies } from './employerAllies';

/**
 * The forces that could stop a convoy now. None while a battle is open, as for
 * any engagement of the player's own, and none on a contract signed without
 * weekly battles, which keeps no list of them.
 */
export function interdictionForces(
  campaign: ICampaign,
  contract: IContract,
): readonly ICombatTeam[] {
  return contract.battles &&
    openBattles(contract).length === 0 &&
    selectActiveContracts(campaign).some(({ id }) => id === contract.id)
    ? getCombatTeamsForContract(campaign, contract)
    : [];
}

/**
 * The battle as ordered today. The same day, contract and team role give the
 * same battle until one of the contract's is fought. Needs loadStarMap.
 */
export function convoyInterdiction(
  campaign: ICampaign,
  contract: IContract,
  { forceId, role }: Pick<ICombatTeam, 'forceId' | 'role'>,
): IContractBattle {
  const today = campaign.currentDate;
  const fought = contractBattleIds(contract).length;
  const id = `scn-${contract.id}-${campaignDay(today)}-convoy-${fought}`;
  const random = createKeyedRandom(campaign, id);
  const site = drawBattleSite(campaign, contract, id, today);
  const conditions = generateRandomConditions(
    random,
    siteConditions(contractPlanetConditions(contract, today), site),
    weatherLimits(campaign, contract, today, site),
  );
  const allies = drawEmployerAllies(
    campaign,
    contract,
    { role, conditions },
    today,
    random,
  );
  return {
    id,
    forceId,
    role,
    enemy: contract.targetId,
    scenarioType: CONVOY_INTERDICTION,
    isAttacker: true,
    conditions,
    ...(site && { site }),
    // As strong as the units sent, like any engagement of the player's own.
    strengthPercent: 100,
    // Nobody asked for this battle, so calling it off costs nothing.
    turningPoint: false,
    ...(allies.length > 0 && { allies }),
    offeredOn: campaignDay(today),
    dueOn: lastBattleDay(today),
  };
}
