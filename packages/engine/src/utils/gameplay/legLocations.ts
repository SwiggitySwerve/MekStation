import type { CombatLocation } from '@/types/gameplay';

/** The chassis facts that decide which locations are legs. */
export interface ILegged {
  readonly isQuad?: boolean;
  readonly isTripod?: boolean;
}

const TWO_LEGS = ['left_leg', 'right_leg'] as const;
const THREE_LEGS = [...TWO_LEGS, 'center_leg'] as const;
/** A four-legged 'Mech or QuadVee keeps its front legs in the arm locations. */
const FOUR_LEGS = [...TWO_LEGS, 'left_arm', 'right_arm'] as const;

/**
 * The legs of a 'Mech, in the order damage to all of them is applied (MegaMek
 * 48fcb2f64 `locationIsLeg`: BipedMek.java, QuadMek.java:265-268 and
 * TripodMek.java:101-103).
 */
export function legLocations(unit: ILegged): readonly CombatLocation[] {
  if (unit.isQuad) return FOUR_LEGS;
  return unit.isTripod ? THREE_LEGS : TWO_LEGS;
}

/**
 * Whether a location is a leg of this unit. A centre leg is one whatever the
 * unit says, because only a tripod has the location.
 */
export function isLegLocation(location: string, unit: ILegged): boolean {
  return legLocations({ isQuad: unit.isQuad, isTripod: true }).some(
    (leg) => leg === location,
  );
}
