/**
 * Equipment Validation Rules
 *
 * The rule for missing ammunition.
 */

import type { IUnitValidationRuleDefinition } from '@/types/validation/UnitValidationInterfaces';

import { MissingAmmunitionRule } from './MissingAmmunitionRule';

export const EQUIPMENT_UNIT_TYPE_RULES: readonly IUnitValidationRuleDefinition[] =
  [MissingAmmunitionRule];
