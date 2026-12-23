export {
  applyDamageToLocation,
  applyDamageWithTransfer,
  applyInternalDamageToLocation,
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
  phaseDamageField,
  phaseDamageOf,
} from './specialArmor';
export { applyDamageWithTerrainEffects } from './terrain';
export {
  createDamageState,
  getLocationDamageCapacity,
  getLocationHealthPercent,
} from './utilities';
export {
  FATAL_LOCATION_DESTRUCTION,
  PILOT_DEATH_WOUND_THRESHOLD,
} from './constants';
export {
  clusterHitStats,
  clusterHitsVariance,
  damageVariance,
  expectedClusterHits,
  expectedDamage,
  TWO_D6_PROBABILITY_MASS,
  type IClusterHitStats,
  type IExpectedDamageOptions,
} from './expectedDamage';
export type {
  IDamageWithTransferResult,
  IDestructionCheckResult,
  ILocationDamageResult,
  IPilotDamageResultWithState,
  IResolveDamageResult,
  ITerrainDamageResult,
  IUnitDamageState,
  PilotDamageSource,
  RearArmorLocation,
} from './types';
