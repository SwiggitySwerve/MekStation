/**
 * The employer's 'Mechs that fight beside the company in a contract battle,
 * played by the computer. MekHQ e7adc2c AtBScenario.java:760-790 sends two
 * under Integrated command and one under House command, light ones to a force
 * on patrol or in training and medium ones to any other.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  IBattleAlly,
  IContractBattle,
} from '@/types/campaign/ContractBattle';
import type { CommandRights, IContract } from '@/types/campaign/Mission';

import { selectUnitFromRAT } from '@/constants/scenario/rats';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';
import { getWeightClass, WeightClass } from '@/types/enums/WeightClass';
import { isAirless } from '@/types/unit/CombatUnitFamily';

import type { RandomFn } from '../utils/campaignRng';

import { EMPLOYER_UNIT_LIMIT } from '../coop/missionPlaces';
import { fieldedUnitTable } from '../factionUnitTables';

const SENT: Readonly<Record<CommandRights, number>> = {
  Integrated: EMPLOYER_UNIT_LIMIT,
  House: 1,
  // A Liaison's one unit is the player's to lead, which nothing here does yet.
  Liaison: 0,
  Independent: 0,
};

/**
 * Empty for a company that is no mercenary one (AtBScenario
 * setStandardScenarioForces), for a contract without agreed terms, and for a
 * faction that builds nothing of the weight in that year. On an airless world
 * it sends only what survives there, as an unsealed IndustrialMech does not.
 * Needs the star map (loadStarMap).
 */
export function drawEmployerAllies(
  campaign: Pick<ICampaign, 'campaignType'>,
  contract: IContract,
  { role, conditions }: Pick<IContractBattle, 'role' | 'conditions'>,
  date: Date,
  random: RandomFn,
): readonly IBattleAlly[] {
  if (campaign.campaignType !== CampaignType.MERCENARY) return [];
  const sent = contract.terms ? SENT[contract.commandRights] : 0;
  if (sent === 0) return [];
  const airless = isAirless(conditions.atmosphere);
  const weight =
    role === CombatRole.PATROL || role === CombatRole.TRAINING
      ? WeightClass.LIGHT
      : WeightClass.MEDIUM;
  const entries = fieldedUnitTable(
    contract.employerId,
    date.getUTCFullYear(),
  ).entries.filter(
    ({ tonnage, needsAir }) =>
      getWeightClass(tonnage) === weight && !(airless && needsAir),
  );
  if (entries.length === 0) return [];
  return Array.from({ length: sent }, () => {
    const drawn = selectUnitFromRAT({ entries }, undefined, random);
    return { unitRef: drawn.sourceUnitId, name: drawn.designation };
  });
}
