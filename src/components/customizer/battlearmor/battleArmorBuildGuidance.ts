/**
 * Battle Armor build guidance: the editor's live rule results, each with the
 * control that corrects it. Every check is the existing VAL-BA-* owner the
 * construction validator runs; none is restated here.
 *
 * @spec openspec/specs/battle-armor-unit-system/spec.md
 * @spec openspec/specs/multi-unit-tabs/spec.md
 */

import type { BattleArmorState } from '@/stores/battleArmorState';

import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import { validateArmor } from '@/utils/construction/battlearmor/armor';
import { validateTrooperMass } from '@/utils/construction/battlearmor/mass';
import {
  validateGroundMP,
  validateJumpMP,
  validateUmuMP,
} from '@/utils/construction/battlearmor/movement';
import { validateSquadSize } from '@/utils/construction/battlearmor/squad';
import { toBAWeightClass } from '@/utils/construction/battlearmor/weightClass';

import type {
  IFamilyBuildField,
  IFamilyBuildIssue,
} from '../shared/familyBuildGuidance';

export type BattleArmorGuidanceInput = Pick<
  BattleArmorState,
  | 'squadSize'
  | 'techBase'
  | 'weightClass'
  | 'baArmorType'
  | 'armorPerTrooper'
  | 'groundMP'
  | 'jumpMP'
  | 'umuMP'
  | 'weightPerTrooper'
>;

/** Controls in the Battle Armor tabs (`BATTLE_ARMOR_TABS`). */
export const BA_FIELDS = {
  squadSize: {
    tabId: 'squad',
    tabLabel: 'Squad',
    fieldLabel: 'Squad Size',
    selector: '[data-build-field="ba-squad-size"]',
  },
  armor: {
    tabId: 'squad',
    tabLabel: 'Squad',
    fieldLabel: 'Armor/Trooper',
    selector: '#ba-armor-per-trooper',
  },
  trooperMass: {
    tabId: 'chassis',
    tabLabel: 'Chassis',
    fieldLabel: 'Weight/Trooper',
    selector: '#ba-weight-per-trooper',
  },
  groundMP: {
    tabId: 'jumpUMU',
    tabLabel: 'Jump/UMU',
    fieldLabel: 'Ground MP',
    selector: '#ba-ground-mp',
  },
  jumpMP: {
    tabId: 'jumpUMU',
    tabLabel: 'Jump/UMU',
    fieldLabel: 'Jump MP',
    selector: '#ba-jump-mp',
  },
  umuMP: {
    tabId: 'jumpUMU',
    tabLabel: 'Jump/UMU',
    fieldLabel: 'UMU MP',
    selector: '#ba-umu-mp',
  },
} as const satisfies Record<string, IFamilyBuildField>;

function issues(
  messages: readonly string[],
  severity: IFamilyBuildIssue['severity'],
  ruleId: string,
  category: ValidationCategory,
  field: IFamilyBuildField,
  suggestion: string,
): IFamilyBuildIssue[] {
  return messages.map((message) => ({
    ruleId,
    severity,
    category,
    message,
    suggestion,
    field,
  }));
}

export function getBattleArmorBuildGuidance(
  state: BattleArmorGuidanceInput,
): IFamilyBuildIssue[] {
  const squad = validateSquadSize(state.squadSize, state.techBase);
  const result = [
    ...issues(
      squad.errors,
      'error',
      'VAL-BA-SQUAD',
      ValidationCategory.CONSTRUCTION,
      BA_FIELDS.squadSize,
      'Choose a squad of 1 to 6 troopers.',
    ),
    ...issues(
      squad.warnings,
      'warning',
      'VAL-BA-SQUAD',
      ValidationCategory.CONSTRUCTION,
      BA_FIELDS.squadSize,
      'Keep the size if the design calls for it.',
    ),
    ...issues(
      validateTrooperMass(state.weightPerTrooper, state.weightClass).errors,
      'error',
      'VAL-BA-CLASS',
      ValidationCategory.WEIGHT,
      BA_FIELDS.trooperMass,
      'Lower the trooper mass or choose a heavier weight class.',
    ),
  ];
  const weightClass = toBAWeightClass(state.weightClass);
  if (weightClass === undefined) return result;
  const movement = [
    [validateGroundMP(state.groundMP, weightClass), BA_FIELDS.groundMP],
    [validateJumpMP(state.jumpMP, weightClass), BA_FIELDS.jumpMP],
    [validateUmuMP(state.umuMP, weightClass), BA_FIELDS.umuMP],
  ] as const;
  return [
    ...result,
    ...issues(
      validateArmor(state.armorPerTrooper, state.baArmorType, weightClass)
        .errors,
      'error',
      'VAL-BA-ARMOR',
      ValidationCategory.ARMOR,
      BA_FIELDS.armor,
      'Lower the armor per trooper.',
    ),
    ...movement.flatMap(([check, field]) =>
      issues(
        check.errors,
        'error',
        'VAL-BA-MP',
        ValidationCategory.MOVEMENT,
        field,
        `Lower ${field.fieldLabel}.`,
      ),
    ),
  ];
}
