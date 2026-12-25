/**
 * Aerospace Battle Value Calculator
 *
 * Computes BV 2.0 for aerospace units (Aerospace Fighters, Conventional Fighters,
 * and Small Craft) per TechManual pp. 302-304.
 *
 * Defensive BV uses Structural Integrity (SI) in place of the mech gyro term.
 * Offensive BV combines forward and rear weapon groups; the weaker group
 * contributes at 50%, with Fuselage mounts included in the forward group.
 * Speed factor uses Max Thrust rather than ground MP.
 */

/** Public compatibility facade; implementations are split by responsibility. Rules: RULES.md here. */
export { resolveLargeAerospaceMountBV } from './dropShipMountBV';

export {
  normalizeArcLocation,
  calculateAerospaceArcContributions,
} from './aerospaceBVArcs';
export {
  calculateAerospaceDefensiveBV,
  calculateAerospaceSpeedFactor,
  calculateAerospaceOffensiveBV,
  getAerospaceSubTypeMultiplier,
  calculateAerospaceBV,
} from './aerospaceBVCalculator';
export { getAerospacePilotMultiplier } from './aerospaceBVCalculations';
export type { AerospaceBVDispatchInput } from './aerospaceBVUnitAdapter';
export {
  buildAerospaceBVInputFromUnit,
  calculateAerospaceBVFromUnit,
  isAerospaceUnitType,
} from './aerospaceBVUnitAdapter';
export type {
  IAerospaceArcContribution,
  IAerospaceBVAmmo,
  IAerospaceBVBreakdown,
  IAerospaceBVEquipment,
  IAerospaceBVInput,
} from './aerospaceBVTypes';
