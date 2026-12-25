/**
 * Aerospace build guidance: the VAL-AERO-* results the Structure tab shows,
 * plus the status bar's weight assessment, each routed by rule id (never by
 * wording) to the control that corrects it. The editor does not run the
 * wing-mount and bomb-bay rules, so they have no route; an unrouted result is
 * still listed, without a correction button.
 */

import type { AerospaceValidationError } from '@/utils/construction/aerospace/validationRules.types';

import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';

import type {
  IFamilyBuildField,
  IFamilyBuildIssue,
} from '../shared/familyBuildGuidance';

/** Of several ids, the design's subtype renders one. */
const structure = (
  fieldLabel: string,
  ...testIds: string[]
): IFamilyBuildField => ({
  tabId: 'structure',
  tabLabel: 'Structure',
  fieldLabel,
  selector: testIds.map((testId) => `[data-testid="${testId}"]`).join(', '),
});

/** Controls in the aerospace tabs (`AEROSPACE_TABS`). */
const AERO_FIELDS = {
  tonnage: structure(
    'Tonnage',
    'aerospace-tonnage-select',
    'aerospace-support-tonnage-input',
  ),
  thrust: {
    tabId: 'velocity',
    tabLabel: 'Velocity',
    fieldLabel: 'Safe Thrust',
    selector: '[data-testid="aerospace-safe-thrust-input"]',
  },
  si: structure('Structural Integrity', 'aerospace-si-input'),
  fuel: structure(
    'Fuel',
    'aerospace-fuel-tons-input',
    'aerospace-support-fuel-points-input',
  ),
  crew: structure('Crew', 'aerospace-crew-input'),
  arcArmor: {
    tabId: 'armor',
    tabLabel: 'Armor',
    fieldLabel: 'Arc armor',
    selector: '[data-testid^="aerospace-arc-input-"]',
  },
  armorTonnage: {
    tabId: 'armor',
    tabLabel: 'Armor',
    fieldLabel: 'Armor Tonnage',
    selector: '[data-testid="aerospace-armor-tonnage-input"]',
  },
  equipment: {
    tabId: 'equipment',
    tabLabel: 'Equipment',
    fieldLabel: 'Mounted equipment',
    selector: '[data-testid^="aerospace-equipment-remove-"]',
  },
} as const satisfies Record<string, IFamilyBuildField>;

const ROUTES: Readonly<
  Record<
    string,
    {
      readonly field: IFamilyBuildField;
      readonly category: ValidationCategory;
      readonly suggestion: string;
    }
  >
> = {
  'VAL-AERO-TONNAGE': {
    field: AERO_FIELDS.tonnage,
    category: ValidationCategory.CONSTRUCTION,
    suggestion: 'Choose a tonnage the subtype allows.',
  },
  'VAL-AERO-THRUST': {
    field: AERO_FIELDS.thrust,
    category: ValidationCategory.MOVEMENT,
    suggestion: 'Adjust safe thrust.',
  },
  'VAL-AERO-SI': {
    field: AERO_FIELDS.si,
    category: ValidationCategory.CONSTRUCTION,
    suggestion: 'Lower structural integrity.',
  },
  'VAL-AERO-FUEL': {
    field: AERO_FIELDS.fuel,
    category: ValidationCategory.CONSTRUCTION,
    suggestion: 'Adjust fuel.',
  },
  'VAL-AERO-ARC-MAX': {
    field: AERO_FIELDS.arcArmor,
    category: ValidationCategory.ARMOR,
    suggestion: 'Lower the arc allocation.',
  },
  'VAL-AERO-ARMOR-TOTAL': {
    field: AERO_FIELDS.armorTonnage,
    category: ValidationCategory.ARMOR,
    suggestion: 'Raise armor tonnage or lower the allocation.',
  },
  'VAL-AERO-CREW': {
    field: AERO_FIELDS.crew,
    category: ValidationCategory.CONSTRUCTION,
    suggestion: 'Adjust crew or quarters.',
  },
  'VAL-AERO-NETWORK': {
    field: AERO_FIELDS.equipment,
    category: ValidationCategory.EQUIPMENT,
    suggestion: 'Remove one of the C3 systems.',
  },
};

/**
 * @param errors the live `validateAerospaceUnit` result
 * @param overweight the status bar's overweight heading, when the weight
 *   assessment is over its limit
 */
export function getAerospaceBuildGuidance(
  errors: readonly AerospaceValidationError[],
  overweight: string | undefined,
): IFamilyBuildIssue[] {
  const issues: IFamilyBuildIssue[] = errors.map((error) => {
    const route = ROUTES[error.ruleId];
    return {
      ruleId: error.ruleId,
      severity: 'error',
      category: route?.category ?? ValidationCategory.CONSTRUCTION,
      message: error.message,
      suggestion: route?.suggestion,
      field: route?.field,
    };
  });
  if (overweight)
    issues.push({
      ruleId: 'VAL-AERO-WEIGHT',
      severity: 'error',
      category: ValidationCategory.WEIGHT,
      message: overweight,
      suggestion: 'Raise the tonnage, or remove armor or equipment.',
      field: AERO_FIELDS.tonnage,
    });
  return issues;
}
