/** @spec openspec/specs/vehicle-unit-system/spec.md */
import { createContext, useContext } from 'react';

import type { CustomizerTabId } from '@/hooks/useCustomizerRouter';
import type {
  VehicleValidationError,
  VehicleValidationResult,
} from '@/utils/construction/vehicle/vehicleValidation';
import type { IUnitWeightAssessment } from '@/utils/validation/unitWeight';

import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import { UnitValidationSeverity } from '@/types/validation/UnitValidationInterfaces';
import { VehicleSourceField } from '@/utils/construction/vehicle/sourceRules';
import { getPrimaryFixTab } from '@/utils/validation/validationNavigation';

import { overweightHeading } from '../shared/validationMessageFormatting';
import {
  OVERWEIGHT_FIX,
  type ValidationIssue,
} from '../shared/ValidationSummaryRows';
import { formatVehicleWeight } from './VehicleStatusBar.utils';

export function vehicleArmorExcessHeading(excess: number): string {
  return `Armor over by ${excess} ${excess === 1 ? 'point' : 'points'}`;
}

/** Read the same assessment as the open editor, without rerunning construction in a field. */
export const VehicleChecksContext = createContext<readonly ValidationIssue[]>(
  [],
);

export function useVehicleWeightHeading(
  destination: 'structure' | 'equipment',
): string | undefined {
  return useContext(VehicleChecksContext).find(
    (issue) =>
      issue.fixTab === destination &&
      issue.error.category === ValidationCategory.WEIGHT,
  )?.description?.heading;
}

interface IVehicleCorrection {
  readonly category: ValidationCategory;
  readonly suggestion?: string;
  readonly tab?: CustomizerTabId;
}

/** Route the rule owner's result. Never infer the field from localized text. */
function correctionFor(error: VehicleValidationError): IVehicleCorrection {
  switch (error.sourceField ?? error.ruleId) {
    case VehicleSourceField.ARMOR:
      return {
        category: ValidationCategory.ARMOR,
        suggestion: 'Adjust armor type or allocation.',
      };
    case 'VAL-VEHICLE-ARMOR-LOC':
      return {
        category: ValidationCategory.ARMOR,
        suggestion: 'Reduce the allocation or restore the previous hull.',
      };
    case VehicleSourceField.EQUIPMENT:
      return {
        category: ValidationCategory.EQUIPMENT,
        suggestion: 'Move or remove this item.',
      };
    case VehicleSourceField.FUEL:
      return {
        category: ValidationCategory.CONSTRUCTION,
        suggestion: 'Enter a fuel mass above zero.',
      };
    case VehicleSourceField.YEAR:
      return {
        category: ValidationCategory.ERA,
        suggestion: 'Change the year or choose earlier technology.',
        tab: 'overview',
      };
    case VehicleSourceField.MOVEMENT:
    case 'VAL-VEHICLE-ENGINE':
      return {
        category: ValidationCategory.MOVEMENT,
        suggestion: 'Review the engine and cruise MP.',
      };
    case 'VAL-VEHICLE-TURRET':
      return {
        category: ValidationCategory.CONSTRUCTION,
        suggestion: 'Review turret type and mounted equipment.',
      };
    case 'VAL-VEHICLE-FIRE-CONTROL':
    case 'VAL-VEHICLE-POWER-AMP':
      return {
        category: ValidationCategory.EQUIPMENT,
        suggestion: 'Reduce the installed mass.',
      };
    case 'VAL-VEHICLE-WEIGHT':
      return {
        category: ValidationCategory.WEIGHT,
        suggestion: OVERWEIGHT_FIX,
      };
    case VehicleSourceField.TONNAGE:
    default:
      return {
        category: ValidationCategory.CONSTRUCTION,
        suggestion: 'Adjust tonnage or motion type.',
      };
  }
}

/** Format measurements emitted by the owners, preserving their rounding and units. */
function vehicleIssue(
  error: VehicleValidationError,
  assessment: IUnitWeightAssessment | null,
  kilogramStandard: boolean,
  armorOverLimit: boolean,
): ValidationIssue {
  const { category, suggestion, tab } = correctionFor(error);
  const armor = error.armorExcess;
  const mass = (value: number) =>
    formatVehicleWeight(value, false, false, kilogramStandard);
  const description = armor
    ? {
        heading: vehicleArmorExcessHeading(armor.excess),
        explanation: `${armor.allocated} allocated, limit ${armor.limit}`,
      }
    : category === ValidationCategory.WEIGHT &&
        assessment &&
        Number.isFinite(assessment.excess)
      ? {
          heading: overweightHeading(mass(assessment.excess)),
          explanation: `${mass(assessment.allocated)} of ${mass(assessment.design)} used`,
        }
      : undefined;
  return {
    severity: 'error',
    description,
    // When the chassis is too small for both installed mass and armor, offer
    // its tonnage control alongside the separate Armor correction.
    fixTab:
      category === ValidationCategory.WEIGHT && armorOverLimit
        ? 'structure'
        : (tab ?? getPrimaryFixTab(category)),
    error: {
      ruleId: error.ruleId,
      ruleName: category,
      category,
      message: error.message,
      severity: UnitValidationSeverity.ERROR,
      suggestion: description ? undefined : suggestion,
    },
  };
}

/** The dialog and destination consume the same live issue, including its fix tab. */
export function vehicleCheckIssues(
  result: VehicleValidationResult,
  assessment: IUnitWeightAssessment | null,
  kilogramStandard: boolean,
): ValidationIssue[] {
  const armorOverLimit = result.errors.some(
    (error) => error.armorExcess !== undefined,
  );
  const issues: ValidationIssue[] = result.errors.map((error) =>
    vehicleIssue(error, assessment, kilogramStandard, armorOverLimit),
  );
  for (const message of result.warnings) {
    issues.push({
      severity: 'warning',
      error: {
        ruleId: 'vehicle-warning',
        ruleName: 'Vehicle check',
        category: ValidationCategory.CONSTRUCTION,
        message,
        severity: UnitValidationSeverity.WARNING,
      },
    });
  }
  return issues;
}
