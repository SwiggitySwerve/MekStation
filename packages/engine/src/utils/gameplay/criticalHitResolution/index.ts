export { rollCriticalHits, selectCriticalSlot } from './selection';
export {
  buildDefaultCriticalSlotManifest,
  buildCriticalSlotManifest,
} from './manifest';
export { applyCriticalHitEffect, getActuatorToHitModifier } from './effects';
export { resolveCriticalHits, checkTACTrigger, processTAC } from './resolver';

export type {
  CriticalSlotComponentType,
  ICriticalSlotEntry,
  CriticalSlotManifest,
  ICriticalHitDeterminationResult,
  ICriticalHitApplicationResult,
  ICriticalResolutionResult,
  CriticalHitEvent,
} from './types';
