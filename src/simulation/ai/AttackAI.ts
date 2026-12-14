/** Public compatibility facade; implementations are split by responsibility. */
export type {
  IAITargetEstimateOptions,
  IAITargetToHitEstimate,
  IAITargetToHitEstimateOptions,
} from './AITargetToHitEstimate';
export { estimateAIAttackToHit } from './AITargetToHitEstimate';
export { scoreTarget, structuralExposure } from './AttackAITargetScoring';
export type { IAttackPlanningOptions } from './AttackAIWeaponSelection';
export {
  orderWeaponsByEfficiency,
  applyHeatBudget,
} from './AttackAIWeaponSelection';
export type { IFireListEntry } from './AttackAIPlanner';
export { AttackAI, __testing__ } from './AttackAIPlanner';
