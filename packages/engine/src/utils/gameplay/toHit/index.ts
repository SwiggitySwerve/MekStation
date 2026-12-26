export {
  ATTACKER_MOVEMENT_MODIFIERS,
  HEAT_THRESHOLDS,
  PROBABILITY_TABLE,
  RANGE_MODIFIERS,
} from './constants';
export { aggregateModifiers, getProbability } from './aggregation';
export { createBaseModifier } from './baseModifier';
export {
  calculateMinimumRangeModifier,
  getRangeModifierForBracket,
  getRangeBracket,
} from './rangeModifiers';
export {
  calculateAttackerMovementModifier,
  calculateTMM,
  calculateTargetEvasionModifier,
  calculateTargetSprintedModifier,
} from './movementModifiers';
export {
  calculateHeatModifier,
  calculatePartialCoverModifier,
  calculateHullDownModifier,
  calculateEnhancedImagingTerrainModifier,
  calculateInterveningTerrainModifier,
  calculateStrafingTerrainModifier,
  calculateTargetTerrainModifier,
  calculateTargetTerrainModifierFromHex,
  targetHeights,
  targetTopHeight,
  getTerrainToHitModifier,
} from './environmentModifiers';
export { calculateTargetingComputerModifier } from './equipmentModifiers';
export {
  calculateProneModifier,
  calculateImmobileModifier,
  calculatePilotWoundModifier,
  calculateSecondaryTargetModifier,
  calculateSensorDamageModifier,
  calculateActuatorDamageModifier,
  calculateAttackerProneModifier,
  calculateSpottingAttackerModifier,
  calculateIndirectFireModifier,
  calculateCalledShotModifier,
} from './damageModifiers';
export { calculateToHit } from './calculate';
export type { ICalculateToHitInput } from './calculate';
export {
  calculateSemiGuidedTagIndirectFireModifier,
  calculateSemiGuidedTagTargetMovementModifier,
  type ISemiGuidedTagToHitContext,
} from './semiGuidedTagModifiers';
export {
  combineAttackModifiers,
  buildWeaponAttackAttackerToHitState,
  buildWeaponAttackTargetToHitState,
} from './stateHydration';
export { calculateToHitWithC3 } from './c3';

export { getTwoD6HitProbability } from './forecast';
