/**
 * Equipment Validation Rules
 *
 * Rules for required equipment and missing ammunition.
 * Part of Phase 0.6 of the multi-unit-type-support change.
 */

import type { IUnitValidationRuleDefinition } from '@/types/validation/UnitValidationInterfaces';

import { RequiredEquipmentCheck } from './EquipmentUnitTypeRuleConstraintChecks';
import { MissingAmmunitionRule } from './MissingAmmunitionRule';

export { RequiredEquipmentCheck };

export const EQUIPMENT_UNIT_TYPE_RULES: readonly IUnitValidationRuleDefinition[] =
  [RequiredEquipmentCheck, MissingAmmunitionRule];
