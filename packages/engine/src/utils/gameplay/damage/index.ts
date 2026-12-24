export {
  applyDamageToLocation,
  applyDamageWithTransfer,
  applyInternalDamageWithTransfer,
} from './location';
export { checkCriticalHitTrigger, getCriticalHitCount } from './critical';
export {
  applyPilotDamage,
  consciousnessTargetForHits,
  resolvePilotConsciousnessCheck,
  resolvePilotWakeUpCheck,
} from './pilot';
export { checkUnitDestruction } from './destruction';
export { resolveDamage, resolveInternalDamage } from './resolve';
export {
  armorNegatedHit,
  hardenedCriticalModifier,
  explosionPhaseDamageField,
  phaseDamageField,
  phaseDamageOf,
} from './specialArmor';
export {
  createDamageState,
  getLocationDamageCapacity,
  getLocationHealthPercent,
} from './utilities';
export { PILOT_DEATH_WOUND_THRESHOLD } from './constants';
export {
  clusterHitStats,
  clusterHitsVariance,
  damageVariance,
  expectedClusterHits,
  expectedDamage,
  TWO_D6_PROBABILITY_MASS,
  type IExpectedDamageOptions,
} from './expectedDamage';
export type {
  IDamageWithTransferResult,
  IDestructionCheckResult,
  ILocationDamageResult,
  IPilotDamageResultWithState,
  IResolveDamageResult,
  IUnitDamageState,
  PilotDamageSource,
  RearArmorLocation,
} from './types';
