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
  getAmmoBinsAtLocation,
  findAvailableAmmoBin,
  selectRandomAmmoBin,
  normalizeAmmoWeaponType,
} from './ammoTracking/state';
export {
  resolveAmmoExplosion,
  getCASEProtection,
  getHeatAmmoExplosionTN,
  checkHeatAmmoExplosion,
} from './ammoTracking/explosions';
export {
  caseProtectionForLocation,
  resolveExplosionDamage,
  startingArmorForCaseII,
} from './ammoTracking/caseProtection';
export {
  BATTLEMECH_AMMO_EXPLOSION_PILOT_DAMAGE,
  resolveBattleMechAmmoExplosionPilotDamage,
} from './ammoTracking/pilotDamage';
export { getFireableWeapons, isEnergyWeapon } from './ammoTracking/weapons';
export type {
  CASEProtectionLevel,
  UnitCASEConfig,
  IAmmoConstructionData,
  IAmmoConsumeResult,
  IAmmoExplosionResult,
} from './ammoTracking/types';
