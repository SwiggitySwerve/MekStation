/**
 * Infantry Construction — Barrel Export
 *
 * @spec openspec/changes/add-infantry-construction/specs/infantry-unit-system/spec.md
 */

export {
  getInfantryWeaponTable,
  findWeaponById,
  getPrimaryWeaponOptions,
} from './weaponTable';

export {
  resolveInfantryWeapon,
  UnresolvedInfantryWeaponError,
} from './infantryWeaponResolver';
export type {
  InfantryWeaponReference,
  IResolvedInfantryWeapon,
} from './infantryWeaponResolver';

export {
  getDefaultComposition,
  totalTroopers,
  getMotiveMP,
  getMotiveProfile,
  squadMotionTypeForMotive,
  effectiveFiringTroopers,
  secondaryWeaponCount,
  FIELD_GUN_ALLOWED_MOTIVES,
  HEAVY_WEAPON_MOTIVES,
} from './platoonComposition';

export {
  FIELD_GUN_CATALOG,
  findFieldGunById,
  buildFieldGun,
  deriveFieldGunCrewCount,
  getDeployedFieldGunTonnage,
  getFieldGunConstructionTonnage,
  normalizeInfantryFieldGun,
  totalFieldGunCrew,
} from './fieldGuns';

export {
  INFANTRY_ARMOR_KIT_PROFILES,
  getInfantryArmorKitProfile,
  mapPersonnelArmorKitToConstructionKit,
  canArmorKitDeployInVacuumOrUnderwater,
  calculateArmorKitMassTons,
  calculatePersonnelArmorKitMassTons,
} from './armorKits';

export type { IInfantryArmorKitProfile } from './armorKits';

export {
  validatePlatoonSize,
  validatePlatoonDefaultWarning,
  validateMotiveCompatibility,
  validateArmorKit,
  validatePrimaryWeapon,
  validateFieldGuns,
  validateAntiMechTraining,
  validateInfantryConstruction,
  INF_VALIDATION_RULE_IDS,
} from './validation';

export type {
  InfantryValidationInput,
  InfantryValidationResult,
  InfValidationRuleId,
} from './validation';

export {
  calculateInfantryBV,
  calculateInfantryPerTrooperBV,
  calculateInfantryPrimaryBV,
  calculateInfantrySecondaryBV,
  calculateInfantryFieldGunBV,
  getInfantryMotiveMultiplier,
  getInfantryPilotMultiplier,
} from './infantryBV';

export type {
  InfantryBVInput,
  InfantryWeaponRef,
  InfantryFieldGunMount,
  IInfantryBVBreakdown,
} from './infantryBV';

export {
  computeInfantryBVFromState,
  calculateInfantryBVFromUnit,
} from './infantryBVAdapter';
export type { InfantryStateLike } from './infantryBVAdapter';

export { computeInfantrySourceConstruction } from './sourceWeight';
export type {
  IInfantrySourceConstructionAvailable,
  IInfantrySourceConstructionUnavailable,
  InfantryBlkWeightSource,
  InfantrySourceConstructionResult,
} from './sourceWeight';

export {
  computeInfantryCarryingWeightFromState,
  computeInfantryCarryingWeightFromContract,
  computeInfantryCarryingWeightFromUnit,
} from './carryingWeight';
export type {
  InfantryCarryingWeightStateInput,
  InfantryCarryingWeightContractInput,
  InfantryCarryingWeightUnitInput,
} from './carryingWeight';
