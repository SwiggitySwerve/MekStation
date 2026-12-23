export {
  initializeAmmoState,
  consumeAmmo,
  hasAmmoForWeapon,
  getTotalAmmo,
  getAmmoBinsAtLocation,
  findAvailableAmmoBin,
  selectRandomAmmoBin,
  normalizeAmmoWeaponType,
} from './state';
export {
  resolveAmmoExplosion,
  getCASEProtection,
  getHeatAmmoExplosionTN,
  checkHeatAmmoExplosion,
} from './explosions';
export {
  caseProtectionForLocation,
  resolveExplosionDamage,
  startingArmorForCaseII,
} from './caseProtection';
export {
  BATTLEMECH_AMMO_EXPLOSION_PILOT_DAMAGE,
  resolveBattleMechAmmoExplosionPilotDamage,
} from './pilotDamage';
export { getFireableWeapons, isEnergyWeapon } from './weapons';
export type {
  CASEProtectionLevel,
  UnitCASEConfig,
  IAmmoConstructionData,
  IAmmoConsumeResult,
  IAmmoExplosionResult,
} from './types';
