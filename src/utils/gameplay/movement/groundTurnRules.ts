import type { IUnitGameState } from '@/types/gameplay';

import { UnitType } from '@/types/unit/BattleMechInterfaces';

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
 * - Infantry: every represented field gun is a gun, not artillery (the field
 *   gun catalog `construction/infantry/fieldGuns.ts` has no artillery, the
 *   unit import keeps only "field gun" items, and `IInfantryCombatState`
 *   carries no gun type), so `hasActiveFieldArtillery()` is never true here.
 * - Tripod bad leg: MegaMek `Mek.atLeastOneBadLeg` (`Mek.java:1397-1403`) is a
 *   destroyed leg location; a breached leg counts only under an underwater
 *   option MekStation does not represent. Same test as the tripod PSR bonus
 *   (`pilotingSkillRolls/modifierResolution.ts` `appendTripodBonus`).
 */
export function groundTurnRulesForUnit(
  unit: Pick<IUnitGameState, 'unitType' | 'isTripod' | 'destroyedLocations'>,
): IGroundTurnRules {
  return {
    turnsAreFree:
      unit.unitType === UnitType.BATTLE_ARMOR ||
      unit.unitType === UnitType.INFANTRY,
    onlyFirstOfConsecutiveTurnsCosts:
      unit.isTripod === true && !unit.destroyedLocations.some(isLegLocation),
  };
}
