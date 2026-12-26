/**
 * The fighters that help an enemy on the ground, after MekHQ e7adc2c's
 * `EnemyAirSupport` modifier: a force of their own, aerospace fighters only
 * (AtBDynamicScenarioFactory.java:3524).
 *
 * Differences: how often they come is one number of the Options page, where
 * MekHQ draws them among its other modifiers; they count toward the enemy's
 * Battle Value, where MekHQ adds them on top; and they start over the map, where
 * MekHQ's come about turn 2. When they leave is `airSupport.ts` in the engine.
 *
 * Needs the star map (loadStarMap).
 */
import type { IRATEntry } from '@/constants/scenario/rats/ratTypes';
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { IContractBattle } from '@/types/campaign/ContractBattle';

import { selectUnitFromRAT } from '@/constants/scenario/rats';
import { enemyTraits } from '@/lib/campaign/contracts/enemySkill';
import {
  lowestBattleValue,
  type IUnitTable,
} from '@/lib/campaign/factionUnitTables';
import { factionCodesOf } from '@/lib/starmap/factionNames';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { ENEMY_AIR_SUPPORT } from '@/utils/gameplay/aerospace/airSupportId';
import { campaignOptionalRules } from '@/utils/gameplay/quirkModifiers';

import { stableStringHash } from './materializeCampaignMissionEncounter.forceUnits';

/** The most of the enemy's Battle Value that flies, when it pays for any. */
const LARGEST_PART = 0.4;

/**
 * Whether fighters come to this contract battle: the same answer on the page
 * that shows it and at the launch. A Solo contract is one battle, with its id. Other missions have no page that could warn the
 * player, so none come there. The dice are not those of the ground force, so a
 * battle without fighters meets the enemy it always met.
 */
export function bringsAirSupport(
  battle: Pick<IContractBattle, 'id'> | undefined,
  { enemyAirSupport: percent = 0 }: Partial<ICampaignOptions> = {},
): boolean {
  if (!battle || percent <= 0) return false;
  const random = new SeededRandom(stableStringHash(`${battle.id}:air`));
  return random.next() * 100 < percent;
}

/** The rules of a mission's battle: the campaign's, and its enemy's air support. */
export const missionOptionalRules = (
  battle: Pick<IContractBattle, 'id'> | undefined,
  options: ICampaignOptions | undefined,
): readonly string[] => [
  ...campaignOptionalRules(options),
  ...(bringsAirSupport(battle, options) ? [ENEMY_AIR_SUPPORT] : []),
];

/** How many fly together (`getAeroLanceSize`, :5561). */
function formationSize(faction: string, random: () => number): number {
  if (enemyTraits(faction || 'Pirates').isClan) return 10;
  const codes = factionCodesOf(faction);
  if (codes.some((code) => ['CS', 'WOB'].includes(code))) return 6;
  return codes.includes('CC') && random() < 0.5 ? 3 : 2;
}

/**
 * The fighters, as many of a formation as their part of `target` pays for. An
 * enemy too weak for any sends the lightest one alone: the offer has told the
 * player of fighters, and MekHQ never cuts a force of one unit (:1115).
 */
export function drawAirSupport({
  table,
  faction,
  target,
  mostUnits,
  random,
}: {
  readonly table: IUnitTable;
  readonly faction: string;
  /** The Battle Value of the whole enemy. */
  readonly target: number;
  readonly mostUnits: number;
  readonly random: () => number;
}): readonly IRATEntry[] {
  const size = Math.min(formationSize(faction, random), mostUnits);
  const fighters: IRATEntry[] = [];
  let left = target * LARGEST_PART;
  while (fighters.length < size) {
    const entries = table.entries.filter(({ bv }) => bv <= left);
    if (entries.length === 0) break;
    const fighter = selectUnitFromRAT({ entries }, undefined, random);
    fighters.push(fighter);
    left -= fighter.bv;
  }
  if (fighters.length === 0 && size > 0 && table.entries.length > 0)
    return [lowestBattleValue(table.entries)];
  return fighters;
}
