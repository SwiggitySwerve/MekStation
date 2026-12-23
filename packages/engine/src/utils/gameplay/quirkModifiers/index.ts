export {
  UNIT_QUIRK_IDS,
  WEAPON_QUIRK_IDS,
  NO_BATTLE_EFFECT,
  QUIRK_CATALOG,
  findQuirk,
  nativeQuirkId,
  getQuirkCatalogSize,
  getQuirksForPipeline,
  getQuirksByCategory,
} from './catalog';
export { QUIRKS_OFF, withBattleQuirks } from './battleQuirks';
export {
  campaignOptionalRules,
  campaignUnitQuirks,
  maintenanceCycleMultiplier,
  maintenanceQuirkModifiers,
  maintenanceQuirksOf,
  saleQuirkModifiers,
} from './campaignQuirks';
export { combatComputerCooling, lifeSupportHeat } from './heatQuirks';
export type { QuirkCategory, QuirkPipeline, IQuirkCatalogEntry } from './types';
export {
  calculateAntiAirQuirkModifier,
  calculateTargetingQuirkModifier,
  hasLowProfile,
  isLowProfileGlancingBlow,
  isLowProfileGlancingRoll,
  applyLowProfileGlancingDamage,
  getLowProfileGlancingCriticalHitModifier,
  resolveLowProfileGlancingHit,
} from './targetingQuirks';
export { calculatePilotingQuirkPSRModifier } from './pilotingQuirks';
export {
  calculateAccurateWeaponModifier,
  calculateInaccurateWeaponModifier,
  calculateStableWeaponModifier,
  getWeaponCoolingHeatModifier,
  getWeaponQuirks,
  parseWeaponQuirksFromMTF,
  parseWeaponQuirksFromBLK,
} from './weaponQuirks';
export {
  getBattleFistPunchToHitModifier,
  hasBarrelFist,
  hasOverheadArms,
  hasReinforcedLegs,
  getPrototypeCriticalHitModifier,
  getWeakLegsCriticalLocations,
  hasNoArms,
  isLowArmsRestricted,
  calculateInitiativeQuirkModifier,
  calculateSensorGhostsModifier,
  calculateMultiTracModifier,
  getRuggedMaintenanceMultiplier,
  getAntiMekActuatorTargetModifier,
} from './defensiveQuirks';
export type { IWeakLegsCriticalContext } from './defensiveQuirks';
export { calculateAttackerQuirkModifiers, hasQuirk } from './aggregation';
