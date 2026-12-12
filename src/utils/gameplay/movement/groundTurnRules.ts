import type { IMovementCapability, IUnitGameState } from '@/types/gameplay';

import { isLegLocation } from '../hitLocation';

/**
 * Unit-type turn rules for `calculateGroundPathTurningMpCost`. Callers opt in;
 * without them every hexside turned costs 1 MP.
 */
export interface IGroundTurnRules {
  /**
   * BattleArmor and conventional infantry without active field artillery turn
   * for free (MegaMek `TurnStep.java:76-79`).
   */
  readonly turnsAreFree: boolean;
  /**
   * A TripodMek with no bad leg pays only the first turn of each run of
   * consecutive turns (MegaMek `TurnStep.java:90-96`).
   */
  readonly onlyFirstOfConsecutiveTurnsCosts: boolean;
}

/**
 * The turn rules for a unit's represented state.
 *
 * - Free turns: the movement capability's `turnsAreFree`, which the compendium
 *   adapter derives from the unit data (`CompendiumAdapter.turnRules.ts`:
 *   BattleArmor, and conventional infantry without field artillery). Session
 *   unit state carries no infantry/BA `unitType`, so the capability is the
 *   identity real units carry.
 * - Tripod bad leg: MegaMek `Mek.atLeastOneBadLeg` (`Mek.java:1397-1403`) is a
 *   destroyed leg location; a breached leg counts only under an underwater
 *   option MekStation does not represent. Same test as the tripod PSR bonus
 *   (`pilotingSkillRolls/modifierResolution.ts` `appendTripodBonus`).
 */
export function groundTurnRulesForUnit(
  unit: Pick<IUnitGameState, 'isTripod' | 'destroyedLocations'>,
  capability: Pick<IMovementCapability, 'turnsAreFree'> | null | undefined,
): IGroundTurnRules {
  return {
    turnsAreFree: capability?.turnsAreFree === true,
    onlyFirstOfConsecutiveTurnsCosts:
      unit.isTripod === true && !unit.destroyedLocations.some(isLegLocation),
  };
}
