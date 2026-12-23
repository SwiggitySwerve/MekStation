/**
 * Infantry build guidance: the editor's live VAL-INF-* results, each with the
 * control that corrects it. Every check is an existing rule owner; the
 * armor-kit check is the one the Specialization tab already shows.
 *
 * @spec openspec/specs/infantry-unit-system/spec.md
 * @spec openspec/specs/multi-unit-tabs/spec.md
 */

import type { InfantryState } from '@/stores/infantryState';

import { calculatePlatoonStrength } from '@/stores/infantryState';
import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  validateAntiMechTraining,
  validateFieldGuns,
  validateMotiveCompatibility,
  validatePlatoonDefaultWarning,
  validatePlatoonSize,
  validatePrimaryWeapon,
} from '@/utils/construction/infantry/validation';
import { findWeaponById } from '@/utils/construction/infantry/weaponTable';

import type {
  IFamilyBuildField,
  IFamilyBuildIssue,
} from '../shared/familyBuildGuidance';

import {
  SNEAK_SUIT_MOTIVE_ERROR,
  isInfantryArmorKitAvailable,
} from './InfantryBuildTab.logic';

export interface IInfantryGuidanceContext {
  /** The Field Guns tab is shown only for motives that may crew guns. */
  readonly fieldGunsTabVisible: boolean;
}

const field = (
  tabId: string,
  tabLabel: string,
  fieldLabel: string,
  key: string,
): IFamilyBuildField => ({
  tabId,
  tabLabel,
  fieldLabel,
  selector: `[data-build-field="${key}"]`,
});

/** Controls in the infantry tabs (`INFANTRY_TABS`). */
export const INFANTRY_FIELDS = {
  motive: field('platoon', 'Platoon', 'Motive Type', 'inf-motive'),
  squads: field('platoon', 'Platoon', 'Squads', 'inf-squads'),
  troopersPerSquad: field(
    'platoon',
    'Platoon',
    'Troopers / Squad',
    'inf-troopers-per-squad',
  ),
  primaryWeapon: field(
    'primaryWeapon',
    'Primary Weapon',
    'Primary Weapon',
    'inf-primary-weapon',
  ),
  armorKit: field(
    'specialization',
    'Specialization',
    'Armor Kit',
    'inf-armor-kit',
  ),
  antiMech: field(
    'specialization',
    'Specialization',
    'Anti-Mech Training',
    'inf-anti-mech',
  ),
  fieldGuns: {
    tabId: 'fieldGuns',
    tabLabel: 'Field Guns',
    fieldLabel: 'Field guns',
    selector: '[data-testid="infantry-field-guns-tab"] input',
  },
} as const satisfies Record<string, IFamilyBuildField>;

function issues(
  messages: readonly string[],
  severity: IFamilyBuildIssue['severity'],
  ruleId: string,
  category: ValidationCategory,
  target: IFamilyBuildField,
  suggestion: string,
): IFamilyBuildIssue[] {
  return messages.map((message) => ({
    ruleId,
    severity,
    category,
    message,
    suggestion,
    field: target,
  }));
}

export function getInfantryBuildGuidance(
  state: InfantryState,
  context: IInfantryGuidanceContext,
): IFamilyBuildIssue[] {
  const motive = state.infantryMotive;
  const troopers = calculatePlatoonStrength(state);
  const primaryHeavy =
    findWeaponById(state.primaryWeaponId ?? '')?.isHeavy ?? false;
  return [
    ...issues(
      validatePlatoonSize(troopers),
      'error',
      'VAL-INF-PLATOON',
      ValidationCategory.CONSTRUCTION,
      INFANTRY_FIELDS.troopersPerSquad,
      'Change squads or troopers per squad.',
    ),
    ...issues(
      validatePlatoonDefaultWarning(motive, troopers),
      'warning',
      'VAL-INF-PLATOON',
      ValidationCategory.CONSTRUCTION,
      INFANTRY_FIELDS.squads,
      'Keep the size if the design calls for it.',
    ),
    ...issues(
      validateMotiveCompatibility(motive, troopers),
      'error',
      'VAL-INF-MOTIVE',
      ValidationCategory.MOVEMENT,
      INFANTRY_FIELDS.motive,
      'Choose another motive or fewer troopers.',
    ),
    ...issues(
      isInfantryArmorKitAvailable(motive, state.armorKit)
        ? []
        : [SNEAK_SUIT_MOTIVE_ERROR],
      'error',
      'VAL-INF-ARMOR-KIT',
      ValidationCategory.ARMOR,
      INFANTRY_FIELDS.armorKit,
      'Choose another armor kit.',
    ),
    ...issues(
      validatePrimaryWeapon(motive, primaryHeavy),
      'error',
      'VAL-INF-WEAPON',
      ValidationCategory.EQUIPMENT,
      INFANTRY_FIELDS.primaryWeapon,
      'Choose a weapon this motive can carry.',
    ),
    ...issues(
      validateFieldGuns(motive, troopers, state.fieldGuns),
      'error',
      'VAL-INF-FIELD-GUN',
      ValidationCategory.EQUIPMENT,
      // A hidden tab cannot take the user anywhere; the motive can.
      context.fieldGunsTabVisible
        ? INFANTRY_FIELDS.fieldGuns
        : INFANTRY_FIELDS.motive,
      'Adjust the field guns or the motive.',
    ),
    ...issues(
      validateAntiMechTraining(motive, state.hasAntiMechTraining),
      'error',
      'VAL-INF-ANTI-MECH',
      ValidationCategory.CONSTRUCTION,
      INFANTRY_FIELDS.antiMech,
      'Clear the training or choose another motive.',
    ),
  ];
}
