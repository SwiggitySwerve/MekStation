/**
 * Aerospace weapon arcs / structural locations shared by unit interfaces,
 * construction calculators, and BV breakdown types.
 */
export enum AerospaceArc {
  NOSE = 'Nose',
  LEFT_WING = 'LeftWing',
  RIGHT_WING = 'RightWing',
  LEFT_SIDE = 'LeftSide',
  RIGHT_SIDE = 'RightSide',
  AFT = 'Aft',
  FUSELAGE = 'Fuselage',
}

const AEROSPACE_ARCS: ReadonlySet<string> = new Set(
  Object.values(AerospaceArc),
);

export function isAerospaceArc(location: string): location is AerospaceArc {
  return AEROSPACE_ARCS.has(location);
}

/** The place of damage that takes structural integrity and strikes no arc. */
export const STRUCTURE_ALONE = 'StructuralIntegrity';

/** Fuselage is a firing arc. It has no armor pool of its own. */
export function isAerospaceHitArc(
  location: string,
): location is Exclude<AerospaceArc, AerospaceArc.FUSELAGE> {
  return isAerospaceArc(location) && location !== AerospaceArc.FUSELAGE;
}
