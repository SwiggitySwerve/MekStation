export {
  applyDamageToLocation,
  applyDamageWithTransfer,
  applyInternalDamageWithTransfer,
} from './location';
export { takeOffLocation } from './finalize';
export { criticalRollTargetOf } from './helpers';
export {
  applyPilotDamage,
  consciousnessOptions,
  consciousnessTargetForHits,
  resolvePilotConsciousnessCheck,
  resolvePilotWakeUpCheck,
} from './pilot';
export { checkUnitDestruction } from './destruction';
export { resolveDamage, resolveInternalDamage } from './resolve';
export {
  armorNegatedHit,
  hardenedCriticalModifier,
  explosionPhaseDamage,
  explosionPhaseDamageField,
  phaseDamageField,
  phaseDamageOf,
} from './specialArmor';
export { createDamageState } from './utilities';
export { PILOT_DEATH_WOUND_THRESHOLD } from './constants';
export {
  clusterHitStats,
  expectedClusterHits,
  TWO_D6_PROBABILITY_MASS,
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
