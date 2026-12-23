/** @spec openspec/specs/to-hit-resolution/spec.md */
export {
  ATTACKER_MOVEMENT_MODIFIERS,
  HEAT_THRESHOLDS,
  PROBABILITY_TABLE,
  RANGE_MODIFIERS,
} from './constants';
export {
  aggregateModifiers,
  formatToHitBreakdown,
  getProbability,
  simpleToHit,
} from './aggregation';
export { createBaseModifier } from './baseModifier';
export {
  calculateRangeModifier,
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
  calculateInterveningTerrainModifier,
  calculateTargetTerrainModifier,
  calculateTargetTerrainModifierFromHex,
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
export { calculateToHit, calculateToHitFromContext } from './calculate';
export type { ICalculateToHitInput } from './calculate';
export {
  calculateSemiGuidedTagIndirectFireModifier,
  calculateSemiGuidedTagTargetMovementModifier,
  type ISemiGuidedTagToHitContext,
} from './semiGuidedTagModifiers';
export {
  buildWeaponAttackActuatorDamage,
  combineAttackModifiers,
  buildWeaponAttackAttackerToHitState,
  buildWeaponAttackTargetToHitState,
} from './stateHydration';
export { calculateToHitWithC3 } from './c3';
export type { ICalculateToHitWithC3Input, IC3ToHitInput } from './c3';

export {
  buildToHitForecast,
  expectedHitsTotal,
  getTwoD6HitProbability,
  TWO_D6_HIT_PROBABILITY,
  type IWeaponForecastRow,
  type IForecastInput,
} from './forecast';

export {
  critProbability,
  previewAttackOutcome,
  ZERO_PREVIEW,
  type IAttackPreview,
  type IAttackPreviewInput,
  type ICritProbabilityOptions,
} from './preview';
