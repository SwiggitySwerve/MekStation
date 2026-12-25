/**
 * Ammo Tracking Module (Facade)
 * Re-exports from focused subdirectory modules.
 */

export {
  initializeAmmoState,
  consumeAmmo,
  consumeShotAmmo,
  hasAmmoForWeapon,
  getTotalAmmo,
  findAvailableAmmoBin,
  normalizeAmmoWeaponType,
} from './ammoTracking/state';
export {
  resolveAmmoExplosion,
  selectHeatExplosionBin,
} from './ammoTracking/explosions';
export {
  caseProtectionForLocation,
  resolveExplosionDamage,
  startingArmorForCaseII,
} from './ammoTracking/caseProtection';
export {
  CAPPED_AMMO_EXPLOSIONS,
  cappedExplosionField,
} from './ammoTracking/cappedExplosions';
export { resolveBattleMechAmmoExplosionPilotDamage } from './ammoTracking/pilotDamage';
export { firesWithoutAmmo, isEnergyWeapon } from './ammoTracking/weapons';
export type {
  CASEProtectionLevel,
  IAmmoConstructionData,
  IAmmoConsumeResult,
  IAmmoExplosionResult,
} from './ammoTracking/types';
