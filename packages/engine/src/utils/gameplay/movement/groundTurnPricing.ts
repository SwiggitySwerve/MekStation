import type { Facing, IHexCoordinate } from '@/types/gameplay';

import { AXIAL_DIRECTION_DELTAS, FACINGS } from '@/types/gameplay';

import type { IGroundTurnRules } from './groundTurnRules';

/**
 * Facing direction required to step from `from` to an adjacent hex `to`, or
 * `null` when the coordinates are not adjacent.
 */
export function facingForHexTransition(
  from: IHexCoordinate,
  to: IHexCoordinate,
): Facing | null {
  const dq = to.q - from.q;
  const dr = to.r - from.r;
  for (const facing of FACINGS) {
    const delta = AXIAL_DIRECTION_DELTAS[facing];
    if (delta.q === dq && delta.r === dr) {
      return facing;
    }
  }
  return null;
}

/** Signed shortest hexside rotation from `from` to `to` in `[-2, 3]`. */
export function shortestRotation(from: Facing, to: Facing): number {
  const diff = ((to - from) % 6) + 6;
  const cw = diff % 6;
  if (cw === 0) return 0;
  if (cw <= 3) return cw;
  return cw - 6;
}

/**
 * MP for one run of consecutive turns (`rotation` hexsides, signed).
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - Free turns (BA / ConvInfantry without field artillery):
 *   `megamek/src/megamek/common/moves/TurnStep.java:76-79`
 * - Intact TripodMek consecutive turns (only first turn costs 1 MP):
 *   `megamek/src/megamek/common/moves/TurnStep.java:90-96`
 * - One hexside for a ProtoMech without legs: `MoveStep.java:2288-2296`
 */
export function turnRunMpCost(
  rotation: number,
  turnRules: IGroundTurnRules | undefined,
): number {
  const hexsides = Math.abs(rotation);
  if (turnRules?.turnsAreFree === true) return 0;
  if (turnRules?.onlyFirstOfConsecutiveTurnsCosts === true) {
    return Math.min(hexsides, 1);
  }
  if (turnRules?.firstTurnIsFree === true) return Math.max(0, hexsides - 1);
  return hexsides;
}

/**
 * MP to turn in place from `fromFacing` to `toFacing` before one step: the
 * turn price `calculateGroundPathTurningMpCost` and `decomposeMovementSteps`
 * charge at each direction change.
 */
export function groundTurnMpCost(
  fromFacing: Facing,
  toFacing: Facing,
  turnRules?: IGroundTurnRules,
): number {
  return turnRunMpCost(shortestRotation(fromFacing, toFacing), turnRules);
}

/** Whether this turn on the way into a move of one hex costs no MP. */
export function turnsFreeIntoOnlyHex(
  fromFacing: Facing,
  toFacing: Facing,
  turnRules: IGroundTurnRules | undefined,
): boolean {
  const hexsides = Math.abs(shortestRotation(fromFacing, toFacing));
  return hexsides <= (turnRules?.freeHexsidesBeforeOnlyHex ?? 0);
}
