/**
 * VAL-UNIV-013: Per-Location Armor Validation
 * WARNING: Locations with armor below 20% of maximum (critical)
 * WARNING: Locations with armor between 20-40% of maximum (low)
 *
 * The two thresholds are the LOW and MODERATE minimums of ARMOR_STATUS
 * (constants/armorStatus.ts), which also holds the armor status colors.
 */

import { ARMOR_STATUS } from '@/constants/armorStatus';
import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  type IUnitValidationRuleDefinition,
  type IUnitValidationContext,
  type IUnitValidationRuleResult,
  type IUnitValidationError,
  UnitValidationSeverity,
} from '@/types/validation/UnitValidationInterfaces';

import { addRuleDiagnostic, createRuleResult } from '../ruleResults';

// TestMek.java:682-713 checks maxima, with no minimum armor requirement.
export const ArmorAllocationValidation: IUnitValidationRuleDefinition = {
  id: 'VAL-UNIV-013',
  name: 'Armor Allocation Validation',
  description: 'Validate armor is allocated to all locations',
  category: ValidationCategory.ARMOR,
  applicableUnitTypes: 'ALL',
  priority: 13,

  canValidate(context: IUnitValidationContext): boolean {
    return context.unit.armorByLocation !== undefined;
  },

  validate(context: IUnitValidationContext): IUnitValidationRuleResult {
    const { unit } = context;
    const warnings: IUnitValidationError[] = [];

    if (!unit.armorByLocation) {
      return createRuleResult(this);
    }

    const armor = unit.armorByLocation;
    const CRITICAL_THRESHOLD = ARMOR_STATUS.LOW.min; // below = critical
    const LOW_THRESHOLD = ARMOR_STATUS.MODERATE.min; // below = low

    // Check each location - uses displayName from the armor entry
    // This supports all mech configurations (Biped, Quad, Tripod, LAM, QuadVee)
    for (const [locationKey, locationArmor] of Object.entries(armor)) {
      const displayName = locationArmor.displayName || locationKey;

      if (locationArmor.max <= 0) continue;

      const ratio = locationArmor.current / locationArmor.max;

      if (ratio < CRITICAL_THRESHOLD) {
        addRuleDiagnostic(
          warnings,
          this,
          UnitValidationSeverity.WARNING,
          locationArmor.current === 0
            ? `${displayName} has no armor - will be destroyed on first hit`
            : `${displayName} has critical armor (${locationArmor.current}/${locationArmor.max}, ${Math.round(ratio * 100)}%)`,
          {
            field: `armorAllocation.${locationKey}`,
            expected: `>= ${Math.ceil(locationArmor.max * CRITICAL_THRESHOLD)} (${CRITICAL_THRESHOLD * 100}%)`,
            actual: String(locationArmor.current),
            suggestion: `Allocate more armor to ${displayName} in the Armor tab`,
          },
        );
      } else if (ratio < LOW_THRESHOLD) {
        addRuleDiagnostic(
          warnings,
          this,
          UnitValidationSeverity.WARNING,
          `${displayName} has low armor (${locationArmor.current}/${locationArmor.max}, ${Math.round(ratio * 100)}%)`,
          {
            field: `armorAllocation.${locationKey}`,
            expected: `>= ${Math.ceil(locationArmor.max * LOW_THRESHOLD)} (${LOW_THRESHOLD * 100}%)`,
            actual: String(locationArmor.current),
            suggestion: `Consider adding more armor to ${displayName}`,
          },
        );
      }
    }

    return createRuleResult(this, { warnings });
  },
};
