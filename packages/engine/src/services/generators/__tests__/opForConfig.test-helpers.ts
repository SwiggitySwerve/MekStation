/** Shared OpFor request used by the generator tests. */

import { Faction } from '@/constants/scenario/rats';
import {
  type IOpForGeneratorConfig,
  OpForSkillLevel,
  UnitTypeCategory,
} from '@/types/scenario';
import { Era } from '@/types/temporal/Era';

/**
 * A BattleMech-only Regular request for `playerBV`, with a 4 to 12 unit force
 * and a 0.85 to 1.15 BV window. Faction and era default to Pirates and the
 * Clan Invasion.
 */
export function createOpForConfig(
  playerBV: number,
  faction?: string,
  era?: string,
): IOpForGeneratorConfig {
  return {
    playerBV,
    difficultyMultiplier: 1.0,
    faction: faction || Faction.PIRATES,
    era: era || Era.CLAN_INVASION,
    unitTypeMix: {
      [UnitTypeCategory.BattleMech]: 100,
    },
    skillLevel: OpForSkillLevel.Regular,
    skillVariance: {
      gunneryVariance: 1,
      pilotingVariance: 1,
      eliteChance: 0.1,
      greenChance: 0.1,
    },
    minLanceSize: 4,
    maxLanceSize: 12,
    bvFloor: 0.85,
    bvCeiling: 1.15,
    allowCombinedArms: false,
  };
}
