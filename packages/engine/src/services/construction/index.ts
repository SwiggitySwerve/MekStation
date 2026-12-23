/**
 * Construction Services Exports
 *
 * @spec openspec/specs/construction-services/spec.md
 */

export type {
  IEditableMech,
  IArmorAllocation,
  IEquipmentSlot,
} from './editableMech.types';

export {
  ValidationService,
  getValidationService,
  _resetValidationService,
} from './ValidationService';
export type { IValidationService } from './ValidationService';

export {
  CalculationService,
  getCalculationService,
  _resetCalculationService,
} from './CalculationService';
export type {
  ICalculationService,
  IMechTotals,
  IHeatProfile,
  IMovementProfile,
} from './CalculationService';
