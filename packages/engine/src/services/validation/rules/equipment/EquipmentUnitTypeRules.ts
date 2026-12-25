/**
 * Equipment Validation Rules
 *
 * Rules for equipment combinations, required equipment and missing ammunition.
 * Part of Phase 0.6 of the multi-unit-type-support change.
 */

import type { IUnitValidationRuleDefinition } from '@/types/validation/UnitValidationInterfaces';

import {
  IncompatibleEquipmentCheck,
  RequiredEquipmentCheck,
} from './EquipmentUnitTypeRuleConstraintChecks';
import { MissingAmmunitionRule } from './MissingAmmunitionRule';

export type { IValidatableEquipmentItem } from './EquipmentUnitTypeRuleTypes';
export { IncompatibleEquipmentCheck, RequiredEquipmentCheck };

export const EQUIPMENT_UNIT_TYPE_RULES: readonly IUnitValidationRuleDefinition[] =
  [IncompatibleEquipmentCheck, RequiredEquipmentCheck, MissingAmmunitionRule];
