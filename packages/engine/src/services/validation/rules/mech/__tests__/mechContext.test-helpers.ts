import {
  type IValidatableUnit,
  type IUnitValidationContext,
  UnitCategory,
} from '@/types/validation/UnitValidationInterfaces';

/** A fresh validation context for a mech unit, with no options. */
export const createContext = (
  unit: IValidatableUnit,
): IUnitValidationContext => ({
  unit,
  unitType: unit.unitType,
  unitCategory: UnitCategory.MECH,
  techBase: unit.techBase,
  options: {},
  cache: new Map(),
});
