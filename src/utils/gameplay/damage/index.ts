export {
  applyDamageToLocation,
  applyDamageWithTransfer,
  applyInternalDamageToLocation,
  applyInternalDamageWithTransfer,
} from './location';
export { checkCriticalHitTrigger, getCriticalHitCount } from './critical';
export {
  applyPilotDamage,
  resolvePilotConsciousnessCheck,
  resolvePilotWakeUpCheck,
} from './pilot';
export { checkUnitDestruction } from './destruction';
export { resolveDamage, resolveInternalDamage } from './resolve';
export { applyDamageWithTerrainEffects } from './terrain';
export {
  buildCombatDamageStructureForTonnage,
  buildMechStructureForTonnage,
  type IMechStructureOptions,
} from './structure';
export {
  createDamageState,
  getLocationDamageCapacity,
  getLocationHealthPercent,
} from './utilities';
export {
  FATAL_LOCATION_DESTRUCTION,
  PILOT_DEATH_WOUND_THRESHOLD,
  STANDARD_STRUCTURE_TABLE,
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
