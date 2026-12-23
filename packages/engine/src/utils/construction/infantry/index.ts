/**
 * Infantry Construction — Barrel Export
 */

export { UnresolvedInfantryWeaponError } from './infantryWeaponResolver';

export { squadMotionTypeForMotive } from './platoonComposition';

export { normalizeInfantryFieldGun } from './fieldGuns';

export { calculateInfantryBVFromUnit } from './infantryBVAdapter';

export type { InfantrySourceConstructionResult } from './sourceWeight';

export {
  computeInfantryCarryingWeightFromState,
  computeInfantryCarryingWeightFromUnit,
} from './carryingWeight';
