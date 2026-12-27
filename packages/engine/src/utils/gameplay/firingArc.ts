/**
 * Arcs for the attack path: `calculateFiringArc` is a layer over the geometry
 * in `firingArcs.ts`, where `determineArc` sets the arc boundaries.
 */

import type { IHexCoordinate, Facing, FiringArc } from '@/types/gameplay';

import { determineArc } from './firingArcs';

export type TorsoTwistDirection = 'left' | 'right';

// Core Firing Arc Calculation

/**
 * Which arc the attacker is in relative to the target's facing.
 * Selects the correct hit location table column (front/left/right/rear).
 */
export function calculateFiringArc(
  attackerPos: IHexCoordinate,
  targetPos: IHexCoordinate,
  targetFacing: Facing,
): FiringArc {
  return determineArc({ coord: targetPos, facing: targetFacing }, attackerPos)
    .arc;
}

// Torso Twist Support

/**
 * Torso facing one hexside to the unit's own left (counter-clockwise on the
 * map) or right.
 * MegaMek 48fcb2f64 MovePath.java:1317-1325 turns left by +5 and right by +1.
 */
export function getTwistedFacing(
  facing: Facing,
  twist: TorsoTwistDirection,
): Facing {
  return ((facing + (twist === 'left' ? 5 : 1)) % 6) as Facing;
}

/** Which way the torso points from the legs; undefined when straight. */
export function getTorsoTwistFromSecondaryFacing(
  facing: Facing,
  secondaryFacing: Facing | undefined,
): TorsoTwistDirection | undefined {
  if (secondaryFacing === undefined) return undefined;
  // An extended twist reaches two hexsides.
  const clockwise = (secondaryFacing - facing + 6) % 6;
  if (clockwise === 1 || clockwise === 2) return 'right';
  if (clockwise === 4 || clockwise === 5) return 'left';
  return undefined;
}

/**
 * Torso facing of a recorded `torsoTwist` label. Battles saved before
 * 2026-12-22 wrote "left" for a clockwise twist, the opposite of
 * `getTwistedFacing`; newer events record `twist` instead.
 */
export function recordedTorsoTwistFacing(
  facing: Facing,
  torsoTwist: TorsoTwistDirection,
): Facing {
  return getTwistedFacing(facing, torsoTwist === 'left' ? 'right' : 'left');
}

export function firingArcToString(arc: FiringArc): `${FiringArc}` {
  return arc;
}
