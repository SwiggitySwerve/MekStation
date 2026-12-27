import {
  type Facing,
  type IHexCoordinate,
  type IUnitPosition,
  FiringArc,
  type IArcResult,
} from '@/types/gameplay';

import { facingToAngle, hexAngle, hexEquals } from './hexMath';

const FRONT_ARC_HALF_WIDTH = 60;

/** Degrees from the facing to `target`, clockwise, from -180 to 180. */
export function angleOffFacing(
  { coord, facing }: Pick<IUnitPosition, 'coord' | 'facing'>,
  target: IHexCoordinate,
): number {
  // Shared MegaMek-aligned hex geometry (hexMath.hexAngle): neighbor
  // directions land on exact 60-degree increments, which the boundary
  // comparisons below depend on.
  return offFacing(hexAngle(coord, target), facing);
}

/** An absolute bearing as degrees off a facing, from -180 to 180. */
function offFacing(bearing: number, facing: Facing): number {
  let angle = bearing - facingToAngle(facing);
  while (angle > 180) angle -= 360;
  while (angle < -180) angle += 360;
  return angle;
}

/**
 * Determine which arc a target is in relative to the attacker.
 *
 * Arc-boundary convention:
 *
 * - Front arc: |relativeAngle| <= 60 degrees
 * - Right arc: relativeAngle > 60 and <= 120 degrees
 * - Left arc: relativeAngle < -60 and >= -120 degrees
 * - Rear arc: remaining strict rear interior, |relativeAngle| > 120
 *
 * This mirrors MegaMek `FacingArc`: front owns the front/side boundary
 * (60/300 degrees), side arcs own the rear/side boundaries (120/240
 * degrees), and rear is the strict interior between those boundaries.
 *
 * The function is pure and deterministic. A shared hex resolves to `Front`
 * with `angle: 0`; whether that shot is legal is checked separately.
 */
export function determineArc(
  attacker: Pick<IUnitPosition, 'coord' | 'facing'> & Partial<IUnitPosition>,
  target: IHexCoordinate,
): IArcResult {
  if (hexEquals(attacker.coord, target)) {
    return {
      arc: FiringArc.Front,
      angle: 0,
    };
  }

  const absoluteAngle = hexAngle(attacker.coord, target);
  const relativeAngle = offFacing(absoluteAngle, attacker.facing);
  const absRelative = Math.abs(relativeAngle);

  let arc: FiringArc;
  if (absRelative <= FRONT_ARC_HALF_WIDTH) {
    arc = FiringArc.Front;
  } else if (relativeAngle > 0 && relativeAngle <= 120) {
    arc = FiringArc.Right;
  } else if (relativeAngle < 0 && relativeAngle >= -120) {
    arc = FiringArc.Left;
  } else {
    arc = FiringArc.Rear;
  }

  return {
    arc,
    angle: absoluteAngle,
  };
}

export function firingArcProjectionLabel(
  arc: FiringArc,
): 'front' | 'left-side' | 'right-side' | 'rear' {
  switch (arc) {
    case FiringArc.Left:
      return 'left-side';
    case FiringArc.Right:
      return 'right-side';
    case FiringArc.Rear:
      return 'rear';
    case FiringArc.Front:
    default:
      return 'front';
  }
}

export function canFireFromArc(
  weaponArc: FiringArc,
  targetArc: FiringArc,
): boolean {
  return weaponArc === targetArc;
}
