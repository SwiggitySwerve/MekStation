/**
 * Firing Arc Calculation — attack-path entry point.
 *
 * This module is the CANONICAL entry point for the attack-resolution path.
 * Callers that are resolving an attack (to-hit, hit location, arc on event
 * payloads) SHALL import `calculateFiringArc` from here and SHALL NOT call
 * `determineArc` from `./firingArcs` directly.
 *
 * Layering (do not merge these two files — they are layered, not duplicates):
 *   - `firingArc.ts`  (this file, singular): attack-path API.
 *     Handles same-hex + torso-twist shortcuts, returns a `FiringArc`.
 *   - `firingArcs.ts` (plural): low-level geometry + arc utilities
 *     (`determineArc`, `canFireFromArc`, `getArcHitModifier`,
 *     `targetsRearArmor`, `getArcHexes`, `getFront/RearArcDirections`, ...).
 *
 * Arc-boundary convention (decided + documented in `determineArc` — repeated
 * here for callers): front arc wins at the front/side boundary (±60°); rear
 * arc wins at the rear/side boundary (±120°). This is deterministic — the
 * same `(attackerPos, targetPos, targetFacing)` triple always returns the
 * same `FiringArc`. See `firingArcs.ts: determineArc` for the boundary math.
 *
 * @spec openspec/changes/wire-firing-arc-resolution/specs/firing-arc-calculation/spec.md
 * @spec openspec/changes/archive/2026-02-12-full-combat-parity/specs/firing-arc-calculation/spec.md
 */

import { IHexCoordinate, Facing, FiringArc } from '@/types/gameplay';

import { determineArc } from './firingArcs';

export type TorsoTwistDirection = 'left' | 'right';

// =============================================================================
// Core Firing Arc Calculation
// =============================================================================

/**
 * Which arc the attacker is in relative to the target's facing.
 * Selects the correct hit location table column (front/left/right/rear).
 */
export function calculateFiringArc(
  attackerPos: IHexCoordinate,
  targetPos: IHexCoordinate,
  targetFacing: Facing,
): FiringArc {
  const targetAsUnit = {
    unitId: '_target',
    coord: targetPos,
    facing: targetFacing,
    prone: false,
  };

  return determineArc(targetAsUnit, attackerPos).arc;
}

// =============================================================================
// Torso Twist Support
// =============================================================================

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
