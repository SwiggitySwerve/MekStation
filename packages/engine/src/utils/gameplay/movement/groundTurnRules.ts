import type { IMovementCapability, IUnitGameState } from '@/types/gameplay';

import { ProtoLocation } from '@/types/unit/ProtoMechInterfaces';

import { legLocations } from '../legLocations';
import { infantryWalkMP } from './costContext';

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
  /**
   * A ProtoMech without legs has no MP, yet may turn one hexside as its whole
   * move (MegaMek `MoveStep.java:2288-2296`).
   */
  readonly firstTurnIsFree?: boolean;
  /**
   * Hexsides that cost no MP on the way into a move of one hex, for an
   * infantry unit that otherwise pays for turns.
   */
  readonly freeHexsidesBeforeOnlyHex?: number;
}

/**
 * An artillery platoon with 1 MP may turn one hexside and still enter a hex:
 * that first hex is a walk whatever it costs, but the turn before it is a step
 * of its own, legal only within the walking MP (MegaMek 48fcb2f64
 * MoveStep.java:2489-2494). The hex then takes the 1 MP, so the turn adds
 * none. A platoon with 0 MP may turn any way (MoveStep.java:2580).
 */
function freeHexsides(
  capability: IMovementCapability | null | undefined,
): Pick<IGroundTurnRules, 'freeHexsidesBeforeOnlyHex'> {
  if (!capability || capability.turnsAreFree === true) return {};
  const walkMP = infantryWalkMP(capability);
  if (walkMP === undefined || walkMP > 1) return {};
  return { freeHexsidesBeforeOnlyHex: walkMP === 1 ? 1 : 3 };
}

/**
 * Shared ground turning options across search, cache, projection, validation
 * and leg routing.
 */
export interface IGroundTurnOptions {
  readonly turnRules?: IGroundTurnRules;
  /**
   * The unit stood up (GET_UP / CAREFUL_STAND) at the start of this movement,
   * so turns before the first hex are free (MegaMek 48fcb2f64
   * `GetUpStep.java:63`, `CarefulStandStep.java:67`, `TurnStep.java:78`,
   * cleared on moving step by `MoveStep.java:575`).
   */
  readonly startsAfterStanding?: boolean;
}

/**
 * Resolve effective unit-type turn rules from explicit rules or a capability's
 * `turnsAreFree` flag. Returns `undefined` for unchanged defaults.
 */
export function resolveGroundTurnRules(
  capability: IMovementCapability | null | undefined,
  turnRules?: IGroundTurnRules,
): IGroundTurnRules | undefined {
  if (turnRules !== undefined) return turnRules;
  const turnsAreFree = capability?.turnsAreFree === true;
  const free = freeHexsides(capability);
  if (!turnsAreFree && free.freeHexsidesBeforeOnlyHex === undefined) {
    return undefined;
  }
  return { turnsAreFree, onlyFirstOfConsecutiveTurnsCosts: false, ...free };
}

/** Canonical cache-key suffix for `IGroundTurnOptions`. */
export function groundTurnOptionsKey(options?: IGroundTurnOptions): string {
  return [
    options?.turnRules?.turnsAreFree === true ? '1' : '0',
    options?.turnRules?.onlyFirstOfConsecutiveTurnsCosts === true ? '1' : '0',
    options?.startsAfterStanding === true ? '1' : '0',
    options?.turnRules?.firstTurnIsFree === true ? '1' : '0',
    options?.turnRules?.freeHexsidesBeforeOnlyHex ?? 0,
  ].join(':');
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
  capability: IMovementCapability | null | undefined,
): IGroundTurnRules {
  return {
    ...freeHexsides(capability),
    turnsAreFree: capability?.turnsAreFree === true,
    onlyFirstOfConsecutiveTurnsCosts:
      unit.isTripod === true &&
      !legLocations(unit).some((leg) => unit.destroyedLocations.includes(leg)),
    // Only a ProtoMech has its legs in one location.
    ...(unit.destroyedLocations.includes(ProtoLocation.LEGS) && {
      firstTurnIsFree: true,
    }),
  };
}
